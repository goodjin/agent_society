/**
 * 内存消息存储
 * 用于快速访问和临时缓存
 *
 * 特性：
 * - 快速读写：O(1) 时间复杂度
 * - 内存占用：受内存限制
 * - 易失性：进程重启后数据丢失
 */
import type { MessageEnvelope, DelayedMessageEnvelope } from "../../../types/global.js";

export interface InMemoryStoreOptions {
  /**
   * 最大内存中的消息数量
   */
  maxMessages?: number;
}

export class InMemoryStore {
  private _queues: Map<string, MessageEnvelope[]>;
  private _delayedMessages: DelayedMessageEnvelope[];
  private _messageIndex: Map<string, MessageEnvelope>;
  private _maxMessages: number;
  private _totalMessages: number = 0;

  constructor(options: InMemoryStoreOptions = {}) {
    this._queues = new Map();
    this._delayedMessages = [];
    this._messageIndex = new Map();
    this._maxMessages = options.maxMessages ?? 10000;
  }

  /**
   * 保存消息到内存
   */
  save(message: MessageEnvelope): void {
    // 如果消息已存在，不重复添加
    if (this._messageIndex.has(message.id)) {
      return;
    }

    // 添加到队列
    const queue = this._queues.get(message.to) || [];
    queue.push(message);
    this._queues.set(message.to, queue);

    // 添加到索引
    this._messageIndex.set(message.id, message);
    this._totalMessages++;

    // 如果超过最大数量，移除最旧的消息
    this._maybeEvict();
  }

  /**
   * 批量保存消息
   */
  saveBatch(messages: MessageEnvelope[]): void {
    for (const message of messages) {
      this.save(message);
    }
  }

  /**
   * 恢复消息
   */
  recover(messageId: string): MessageEnvelope | null {
    return this._messageIndex.get(messageId) || null;
  }

  /**
   * 检查消息是否存在
   */
  exists(messageId: string): boolean {
    return this._messageIndex.has(messageId);
  }

  /**
   * 获取队列
   */
  getQueue(agentId: string): MessageEnvelope[] {
    return this._queues.get(agentId) || [];
  }

  /**
   * 获取所有队列
   */
  getAllQueues(): Map<string, MessageEnvelope[]> {
    return this._queues;
  }

  /**
   * 获取延迟消息
   */
  getDelayedMessages(): DelayedMessageEnvelope[] {
    return this._delayedMessages;
  }

  /**
   * 添加延迟消息
   */
  addDelayedMessage(message: DelayedMessageEnvelope): void {
    this._delayedMessages.push(message);
    // 按投递时间排序
    this._delayedMessages.sort((a, b) => a.deliverAt - b.deliverAt);
  }

  /**
   * 移除消息
   */
  remove(messageId: string): boolean {
    const message = this._messageIndex.get(messageId);
    if (!message) return false;

    // 从队列中移除
    const queue = this._queues.get(message.to);
    if (queue) {
      const index = queue.findIndex(m => m.id === messageId);
      if (index !== -1) {
        queue.splice(index, 1);
      }
    }

    // 从索引中移除
    this._messageIndex.delete(messageId);
    this._totalMessages--;

    return true;
  }

  /**
   * 清空所有消息
   */
  clear(): void {
    this._queues.clear();
    this._delayedMessages = [];
    this._messageIndex.clear();
    this._totalMessages = 0;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    let totalQueuedMessages = 0;
    for (const queue of this._queues.values()) {
      totalQueuedMessages += queue.length;
    }

    return {
      totalMessages: this._totalMessages,
      totalQueuedMessages,
      totalDelayedMessages: this._delayedMessages.length,
      queueCount: this._queues.size,
      indexedMessages: this._messageIndex.size,
      maxMessages: this._maxMessages,
      memoryUsageRatio: this._totalMessages / this._maxMessages
    };
  }

  /**
   * 如果超过最大数量，移除最旧的消息
   * @private
   */
  private _maybeEvict(): void {
    if (this._totalMessages <= this._maxMessages) {
      return;
    }

    // 移除最旧的消息（从队列头部）
    for (const [agentId, queue] of this._queues.entries()) {
      if (queue.length > 0 && this._totalMessages > this._maxMessages) {
        const removed = queue.shift();
        if (removed) {
          this._messageIndex.delete(removed.id);
          this._totalMessages--;
        }
      }
    }

    // 清理空队列
    for (const [agentId, queue] of this._queues.entries()) {
      if (queue.length === 0) {
        this._queues.delete(agentId);
      }
    }
  }
}
