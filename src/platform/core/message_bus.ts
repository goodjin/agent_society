// @ts-nocheck
/**
 * 最小异步消息总线：按收件人队列缓存消息，运行时循环拉取并投递。
 */
import { randomUUID } from "node:crypto";
import { createNoopModuleLogger, formatLocalTime } from "../utils/logger/logger.js";
import type {
  MessageEnvelope,
  DelayedMessageEnvelope,
  SendMessageResult,
  MessageStore,
  ProcessedMessageTracker
} from "../../types/message.js";
import type { Logger } from "../../types/global.js";

/**
 * Message bus options
 */
export interface MessageBusOptions {
  logger?: Logger;
  getAgentStatus?: (agentId: string) => string | null;
  isAgentActivelyProcessing?: (agentId: string) => boolean;
  onInterruptionNeeded?: (agentId: string, message: unknown) => void;
  onAgentRecover?: (agentId: string) => void;
  messageStore?: MessageStore;
  processedTracker?: ProcessedMessageTracker;
}

/**
 * Message send input
 */
export interface MessageSendInput {
  to: string;
  from: string;
  payload: unknown;
  taskId?: string;
  delayMs?: number | string;
}

/**
 * Message restoration result
 */
export interface MessageRestorationResult {
  restored: number;
  skippedProcessed: number;
  errors: string[];
}

/**
 * Message clear result
 */
export interface MessageClearResult {
  ok: boolean;
  error?: string;
}

/**
 * Message queue storage type
 */
type MessageQueues = Record<string, MessageEnvelope[]>;

/**
 * Waiter function type
 */
type WaiterFunction = () => void;

/**
 * Delayed delivery listener type
 */
type DelayedDeliveryListener = (message: MessageEnvelope) => void;

export class MessageBus {
  private _queues: MessageQueues;
  private _delayedMessages: DelayedMessageEnvelope[];
  private _waiters: Set<WaiterFunction>;
  private _deliveryListeners: Set<DelayedDeliveryListener>;
  public log: Logger;
  private _getAgentStatus: ((agentId: string) => string | null) | null;
  private _isAgentActivelyProcessing: ((agentId: string) => boolean) | null;
  private _onInterruptionNeeded: ((agentId: string, message: unknown) => void) | null;
  private _onAgentRecover: ((agentId: string) => void) | null;
  private _messageStore: MessageStore | null;
  private _processedTracker: ProcessedMessageTracker | null;
  private _isRestoring: boolean;
  private _pendingMessagesCount: number;
  private _agentsWithPendingMessages: Set<string>;

  constructor(options: MessageBusOptions = {}) {
    this._queues = {};
    this._delayedMessages = [];
    this._waiters = new Set<WaiterFunction>();
    this._deliveryListeners = new Set<DelayedDeliveryListener>();
    this.log = options.logger ?? createNoopModuleLogger();
    this._getAgentStatus = options.getAgentStatus ?? null;
    this._isAgentActivelyProcessing = options.isAgentActivelyProcessing ?? null;
    this._onInterruptionNeeded = options.onInterruptionNeeded ?? null;
    this._onAgentRecover = options.onAgentRecover ?? null;

    // 消息持久化支持
    this._messageStore = options.messageStore ?? null;
    this._processedTracker = options.processedTracker ?? null;
    this._isRestoring = false;

    // 性能优化 1：使用计数器代替遍历所有队列（O(1) vs O(n)）
    this._pendingMessagesCount = 0;

    // 性能优化 2：追踪有待处理消息的智能体集合，避免遍历所有智能体
    this._agentsWithPendingMessages = new Set<string>();
  }

  /**
   * 注册延迟消息投递监听器。
   */
  onDelayedDelivery(listener: DelayedDeliveryListener): void {
    if (typeof listener === "function") {
      this._deliveryListeners.add(listener);
    }
  }

  /**
   * 触发延迟消息投递事件。
   */
  private _emitDelayedDelivery(message: MessageEnvelope): void {
    for (const listener of this._deliveryListeners) {
      try {
        listener(message);
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        void this.log.warn("延迟消息投递监听器执行失败", { error: errMsg });
      }
    }
  }

  /**
   * 发送异步消息（支持延迟投递）。
   */
  send(message: MessageSendInput): SendMessageResult {
    // 检查目标智能体状态
    if (this._getAgentStatus) {
      const status = this._getAgentStatus(message.to);
      // 如果智能体处于 stopped 状态，自动恢复到 idle 状态
      if (status === 'stopped') {
        void this.log.info("智能体处于 stopped 状态，自动恢复到 idle", {
          to: message.to,
          from: message.from,
          taskId: message.taskId ?? null
        });
        // 自动恢复：如果提供了恢复回调，调用它
        if (this._onAgentRecover) {
          try {
            this._onAgentRecover(message.to);
          } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : String(err);
            void this.log.warn("智能体恢复回调执行失败", {
              error: errMsg,
              agentId: message.to
            });
          }
        }
      }
    }

    // 检查目标智能体是否正在活跃处理消息（Requirements 1.1, 1.4, 5.1）
    const rawDelayMs = message.delayMs;
    const parsedDelayMs = typeof rawDelayMs === "number" ? rawDelayMs :
                          typeof rawDelayMs === "string" ? Number(rawDelayMs) : 0;
    const delayMs = Math.max(0, Number.isFinite(parsedDelayMs) ? parsedDelayMs : 0);

    let interruptionTriggered = false;
    if (delayMs === 0 && this._isAgentActivelyProcessing && this._isAgentActivelyProcessing(message.to)) {
      interruptionTriggered = true;
      // 智能体正在活跃处理，需要触发中断流程
      void this.log.info("检测到活跃处理智能体，触发中断流程", {
        to: message.to,
        from: message.from,
        taskId: message.taskId ?? null
      });

      // 触发中断回调（如果提供）
      if (this._onInterruptionNeeded) {
        try {
          this._onInterruptionNeeded(message.to, message);
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          void this.log.warn("中断回调执行失败", {
            error: errMsg,
            agentId: message.to
          });
        }
      }

      // 继续正常的消息队列流程（消息仍然会被加入队列）
      // 中断处理将由 Runtime 异步执行
    }

    const id = randomUUID();
    const now = Date.now();

    const envelope: MessageEnvelope = {
      id,
      createdAt: formatLocalTime(new Date(now)),
      to: message.to,
      from: message.from,
      payload: message.payload,
      taskId: message.taskId ?? null
    };

    // 延迟投递
    if (delayMs > 0) {
      const deliverAt = now + delayMs;
      this._delayedMessages.push({ ...envelope, deliverAt });
      // 按投递时间排序，保持稳定排序以维持发送顺序
      this._delayedMessages.sort((a, b) => a.deliverAt - b.deliverAt);

      void this.log.info("发送延迟消息", {
        agentId: envelope.from,
        id,
        to: envelope.to,
        from: envelope.from,
        taskId: envelope.taskId ?? null,
        payload: envelope.payload ?? null,
        delayMs,
        deliverAt: formatLocalTime(new Date(deliverAt))
      });

      return {
        messageId: id,
        scheduledDeliveryTime: formatLocalTime(new Date(deliverAt))
      };
    }

    // 立即投递（原有逻辑）
    const q = this._queues[envelope.to] ?? [];
    const queueSizeBefore = q.length;
    const enqueuedEnvelope = { ...envelope, enqueuedAt: envelope.createdAt };
    q.push(enqueuedEnvelope);
    this._queues[envelope.to] = q;

    // 性能优化 1：增加待处理消息计数器
    this._pendingMessagesCount++;

    // 性能优化 2：将目标智能体添加到有待处理消息的集合中
    this._agentsWithPendingMessages.add(envelope.to);

    // 持久化（用户发送的消息立即保存）
    if (this._messageStore && !this._isRestoring) {
      void this._messageStore.saveNow(this._queues, this._delayedMessages);
    }

    void this.log.info("发送消息", {
      agentId: envelope.from,
      id,
      to: envelope.to,
      from: envelope.from,
      taskId: envelope.taskId ?? null,
      payload: envelope.payload ?? null,
      queueSizeBefore,
      queueSizeAfter: q.length
    });
    for (const w of this._waiters) w();
    this._waiters.clear();

    // 返回结果，包含是否触发了中断
    const result: SendMessageResult = { messageId: id };
    if (interruptionTriggered) {
      result.interruptionTriggered = true;
    }
    return result;
  }

  /**
   * 取出某个收件人的下一条消息（FIFO）。
   */
  receiveNext(agentId: string): MessageEnvelope | null {
    const q = this._queues[agentId];
    if (!q || q.length === 0) {
      // 队列为空时，从集合中移除该智能体
      this._agentsWithPendingMessages?.delete(agentId);
      void this.log.debug("receiveNext: 队列为空", {
        agentId,
        hasQueue: !!q,
        queueLength: q?.length ?? 0
      });
      return null;
    }

    const queueSizeBefore = q.length;
    const msg = q.shift();

    // 性能优化：减少待处理消息计数器
    this._pendingMessagesCount--;

    // 如果队列变空了，从集合中移除该智能体
    if (q.length === 0) {
      this._agentsWithPendingMessages?.delete(agentId);
    }

    // 持久化（消息被消费后）
    if (this._messageStore && !this._isRestoring) {
      void this._messageStore.save(this._queues, this._delayedMessages);
    }

    void this.log.info("接收消息", {
      agentId,
      to: agentId,
      id: msg?.id ?? null,
      from: msg?.from ?? null,
      taskId: msg?.taskId ?? null,
      payloadType: typeof msg?.payload,
      queueSizeBefore,
      queueSizeAfter: q.length,
      pendingMessagesCount: this._pendingMessagesCount
    });
    return msg ?? null;
  }

  /**
   * 是否存在待投递消息。
   * 性能优化：直接返回计数器状态，O(1) 复杂度。
   */
  hasPending(): boolean {
    return this._pendingMessagesCount > 0;
  }

  /**
   * 获取指定智能体的队列深度。
   */
  getQueueDepth(agentId: string): number {
    const q = this._queues[agentId];
    return q ? q.length : 0;
  }

  /**
   * 清空指定智能体的消息队列。
   */
  clearQueue(agentId: string): MessageEnvelope[] {
    const q = this._queues[agentId];
    if (!q || q.length === 0) return [];
    const messages = [...q];
    const clearedCount = messages.length;
    q.length = 0;
    // 性能优化：清空队列时减少待处理消息计数
    this._pendingMessagesCount -= clearedCount;
    void this.log.info("清空消息队列", { agentId, clearedCount });
    return messages;
  }

  /**
   * 等待直到有新消息入队（或超时）。
   */
  async waitForMessage(options: { timeoutMs?: number } = {}): Promise<boolean> {
    if (this.hasPending()) return true;
    const timeoutMs = typeof options.timeoutMs === "number" ? options.timeoutMs : 0;
    return await new Promise((resolve) => {
      let done = false;
      const wake: WaiterFunction = () => {
        if (done) return;
        done = true;
        this._waiters.delete(wake);
        resolve(true);
      };
      this._waiters.add(wake);

      if (timeoutMs > 0) {
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          this._waiters.delete(wake);
          resolve(false);
        }, timeoutMs);
        if (timer && typeof timer.unref === "function") timer.unref();
      }
    });
  }

  /**
   * 获取所有待处理消息的总数。
   */
  getPendingCount(): number {
    return this._pendingMessagesCount;
  }

  /**
   * 检查并投递到期的延迟消息。
   */
  deliverDueMessages(): number {
    const now = Date.now();
    let deliveredCount = 0;

    while (this._delayedMessages.length > 0) {
      const msg = this._delayedMessages[0];
      if (!msg) break;
      if (msg.deliverAt > now) break;

      // 移除延迟队列
      this._delayedMessages.shift();

      // 投递到立即队列
      const { deliverAt, ...envelope } = msg;
      const q = this._queues[envelope.to] ?? [];
      q.push(envelope);
      this._queues[envelope.to] = q;

      // 性能优化 1：延迟消息投递到立即队列时，增加待处理消息计数
      this._pendingMessagesCount++;

      // 性能优化 2：将目标智能体添加到有待处理消息的集合中
      this._agentsWithPendingMessages.add(envelope.to);

      deliveredCount++;

      // 触发延迟消息投递事件（通知前端）
      this._emitDelayedDelivery(envelope);

      void this.log.info("延迟消息已投递", {
        id: envelope.id,
        to: envelope.to,
        from: envelope.from,
        scheduledAt: formatLocalTime(new Date(deliverAt)),
        actualDeliveryAt: formatLocalTime(new Date(now)),
        delayDrift: now - deliverAt
      });
    }

    if (deliveredCount > 0) {
      for (const w of this._waiters) w();
      this._waiters.clear();
    }

    return deliveredCount;
  }

  /**
   * 获取延迟消息数量。
   */
  getDelayedCount(recipientId?: string): number {
    if (recipientId) {
      return this._delayedMessages.filter(m => m.to === recipientId).length;
    }
    return this._delayedMessages.length;
  }

  /**
   * 强制投递所有延迟消息（用于关闭时）。
   */
  forceDeliverAllDelayed(): number {
    const count = this._delayedMessages.length;

    for (const msg of this._delayedMessages) {
      const { deliverAt, ...envelope } = msg;
      const q = this._queues[envelope.to] ?? [];
      q.push(envelope);
      this._queues[envelope.to] = q;
      // 性能优化 1：延迟消息投递到立即队列时，增加待处理消息计数
      this._pendingMessagesCount++;
      // 性能优化 2：将目标智能体添加到有待处理消息的集合中
      this._agentsWithPendingMessages.add(envelope.to);
    }

    this._delayedMessages.length = 0;

    if (count > 0) {
      void this.log.info("强制投递所有延迟消息", { count });
      for (const w of this._waiters) w();
      this._waiters.clear();
    }

    return count;
  }

  /**
   * 从持久化存储恢复消息队列。
   */
  async restore(): Promise<MessageRestorationResult> {
    if (!this._messageStore) {
      void this.log.warn("未设置 messageStore，跳过恢复");
      return { restored: 0, skippedProcessed: 0, errors: [] };
    }

    this._isRestoring = true;

    try {
      const data = await this._messageStore.load();

      const seenMessageIds = new Set<string>();
      let skippedProcessed = 0;
      let restored = 0;

      // 恢复普通消息队列
      for (const [agentId, messages] of Object.entries(data.queues as Record<string, MessageEnvelope[]>)) {
        const uniqueMessages = messages.filter((msg: MessageEnvelope) => {
          // 1. 检查是否已处理
          if (this._processedTracker?.isProcessed(msg.id)) {
            skippedProcessed++;
            void this.log.debug("消息已处理，跳过恢复", {
              messageId: msg.id
            });
            return false;
          }

          // 2. 检查是否重复
          if (seenMessageIds.has(msg.id)) {
            void this.log.warn("发现重复消息，已跳过", {
              messageId: msg.id,
              agentId
            });
            return false;
          }

          // 3. 检查是否已在内存队列中（防止重复恢复）
          const existingQueue = this._queues[msg.to] || [];
          const alreadyInMemory = existingQueue.some((m: MessageEnvelope) => m.id === msg.id);
          if (alreadyInMemory) {
            void this.log.warn("消息已在内存队列中，跳过", {
              messageId: msg.id,
              agentId: msg.to
            });
            return false;
          }

          seenMessageIds.add(msg.id);
          return true;
        });

        const typedMessages: MessageEnvelope[] = uniqueMessages as MessageEnvelope[];

        if (typedMessages.length > 0) {
          this._queues[agentId] = typedMessages;
          restored += typedMessages.length;
          // 性能优化 1：更新待处理消息计数器
          this._pendingMessagesCount += typedMessages.length;
          // 性能优化 2：将该智能体添加到有待处理消息的集合中
          this._agentsWithPendingMessages.add(agentId);
        }
      }

      // 恢复延迟消息
      const now = Date.now();
      const delayedMessages = data.delayedMessages as DelayedMessageEnvelope[];
      this._delayedMessages = delayedMessages
        .filter((msg: DelayedMessageEnvelope) => {
          // 过滤掉已到期的延迟消息
          if (msg.deliverAt <= now) {
            // 将已到期的延迟消息转为立即消息
            const { deliverAt, ...envelope } = msg;
            const q = this._queues[envelope.to] || [];
            q.push(envelope);
            this._queues[envelope.to] = q;
            restored++;
            return false;
          }
          return true;
        })
        .sort((a: DelayedMessageEnvelope, b: DelayedMessageEnvelope) => a.deliverAt - b.deliverAt);

      void this.log.info("消息队列恢复完成", {
        queuesRestored: Object.keys(data.queues).length,
        messagesRestored: restored,
        skippedProcessed,
        delayedMessages: this._delayedMessages.length
      });

      return { restored, skippedProcessed, errors: [] };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      void this.log.error("恢复消息队列失败", { error: errMsg });
      return { restored: 0, skippedProcessed: 0, errors: [errMsg] };
    } finally {
      this._isRestoring = false;
    }
  }

  /**
   * 清空持久化的消息队列（正常关闭时调用）。
   */
  async clearPersisted(): Promise<MessageClearResult> {
    if (this._messageStore) {
      return await this._messageStore.clear();
    }
    return { ok: true };
  }

  /**
   * 等待待保存的操作完成。
   */
  async flushPersisted(): Promise<void> {
    if (this._messageStore) {
      await this._messageStore.flush();
    }
  }
}
