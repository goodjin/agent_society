/**
 * 死信队列
 * 存储处理失败的消息，支持后续分析和重新处理
 *
 * 特性：
 * - 持久化存储
 * - 元数据记录（失败原因、重试次数等）
 * - 支持重新入队
 */
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { MessageEnvelope } from '../../../types/global.js';
import type { Logger } from '../../../types/global.js';

export interface DeadLetterMessage {
  message: MessageEnvelope;
  originalError: string;
  retryCount: number;
  firstFailedAt: string;
  lastFailedAt: string;
  metadata?: Record<string, unknown>;
}

export interface DeadLetterQueueOptions {
  logger?: Logger;
  dataDir?: string;
  /**
   * 最大死信消息数量
   */
  maxMessages?: number;
}

export class DeadLetterQueue {
  private _logger: Logger | null;
  private _dataDir: string;
  private _deadLetterPath: string;
  private _maxMessages: number;
  private _messages: DeadLetterMessage[] = [];
  private _initialized: boolean = false;

  constructor(options: DeadLetterQueueOptions = {}) {
    const {
      logger = null,
      dataDir = './data',
      maxMessages = 1000
    } = options;

    this._logger = logger;
    this._dataDir = dataDir;
    this._deadLetterPath = path.join(dataDir, 'state', 'dead_letter_queue.json');
    this._maxMessages = maxMessages;
  }

  /**
   * 初始化死信队列
   */
  async initialize(): Promise<void> {
    if (this._initialized) {
      return;
    }

    const stateDir = path.join(this._dataDir, 'state');
    await mkdir(stateDir, { recursive: true });

    await this._load();
    this._initialized = true;

    this._logger?.info?.("死信队列初始化完成", {
      messageCount: this._messages.length
    });
  }

  /**
   * 添加消息到死信队列
   */
  async add(
    message: MessageEnvelope,
    error: string,
    retryCount: number,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    const deadLetterMessage: DeadLetterMessage = {
      message,
      originalError: error,
      retryCount,
      firstFailedAt: new Date().toISOString(),
      lastFailedAt: new Date().toISOString(),
      metadata
    };

    this._messages.push(deadLetterMessage);

    // 如果超过最大数量，移除最旧的消息
    if (this._messages.length > this._maxMessages) {
      this._messages.shift();
    }

    // 持久化
    await this._persist();

    this._logger?.warn?.("消息添加到死信队列", {
      messageId: message.id,
      to: message.to,
      from: message.from,
      error,
      retryCount
    });
  }

  /**
   * 获取所有死信消息
   */
  getAll(): DeadLetterMessage[] {
    return [...this._messages];
  }

  /**
   * 获取指定智能体的死信消息
   */
  getByAgent(agentId: string): DeadLetterMessage[] {
    return this._messages.filter(dlm => dlm.message.to === agentId);
  }

  /**
   * 获取指定 ID 的死信消息
   */
  get(messageId: string): DeadLetterMessage | null {
    return this._messages.find(dlm => dlm.message.id === messageId) || null;
  }

  /**
   * 重新入队（返回原消息用于重新处理）
   */
  requeue(messageId: string): MessageEnvelope | null {
    const index = this._messages.findIndex(dlm => dlm.message.id === messageId);
    if (index === -1) {
      return null;
    }

    const deadLetterMessage = this._messages[index];
    this._messages.splice(index, 1);

    this._logger?.info?.("死信消息重新入队", {
      messageId,
      to: deadLetterMessage.message.to,
      from: deadLetterMessage.message.from
    });

    return deadLetterMessage.message;
  }

  /**
   * 批量重新入队
   */
  requeueBatch(messageIds: string[]): MessageEnvelope[] {
    const requeued: MessageEnvelope[] = [];

    for (const messageId of messageIds) {
      const message = this.requeue(messageId);
      if (message) {
        requeued.push(message);
      }
    }

    this._logger?.info?.("批量死信消息重新入队", {
      count: requeued.length
    });

    return requeued;
  }

  /**
   * 移除死信消息
   */
  remove(messageId: string): boolean {
    const index = this._messages.findIndex(dlm => dlm.message.id === messageId);
    if (index === -1) {
      return false;
    }

    this._messages.splice(index, 1);
    return true;
  }

  /**
   * 清空死信队列
   */
  async clear(): Promise<void> {
    this._messages = [];
    await this._persist();
    this._logger?.info?.("死信队列已清空");
  }

  /**
   * 获取统计信息
   */
  getStats() {
    const errorsByType: Record<string, number> = {};
    const errorsByAgent: Record<string, number> = {};

    for (const dlm of this._messages) {
      // 按错误类型统计
      const errorType = dlm.originalError.split(':')[0] || 'unknown';
      errorsByType[errorType] = (errorsByType[errorType] || 0) + 1;

      // 按智能体统计
      const agentId = dlm.message.to;
      errorsByAgent[agentId] = (errorsByAgent[agentId] || 0) + 1;
    }

    return {
      totalMessages: this._messages.length,
      maxMessages: this._maxMessages,
      utilizationRate: this._messages.length / this._maxMessages,
      errorsByType,
      errorsByAgent
    };
  }

  /**
   * 加载死信队列
   * @private
   */
  private async _load(): Promise<void> {
    try {
      const content = await readFile(this._deadLetterPath, 'utf8');
      const data = JSON.parse(content);

      if (data.version !== 1) {
        this._logger?.warn?.("死信队列版本不匹配", { version: data.version });
      }

      this._messages = data.messages || [];

      this._logger?.info?.("死信队列已加载", {
        messageCount: this._messages.length
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this._logger?.info?.("死信队列文件不存在，将创建新的");
        this._messages = [];
      } else {
        this._logger?.error?.("加载死信队列失败", {
          error: err instanceof Error ? err.message : String(err)
        });
        this._messages = [];
      }
    }
  }

  /**
   * 持久化死信队列
   * @private
   */
  private async _persist(): Promise<void> {
    try {
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        messages: this._messages
      };

      await writeFile(this._deadLetterPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      this._logger?.error?.("持久化死信队列失败", {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }
}

/**
 * 消息 TTL 管理器
 */
export interface MessageTTLOptions {
  logger?: Logger;
  /**
   * 默认 TTL（毫秒）
   */
  defaultTtlMs?: number;
}

export interface TTLMessage {
  message: MessageEnvelope;
  expiresAt: number;
  createdAt: number;
}

export class MessageTTLManager {
  private _ttlMessages: Map<string, TTLMessage> = new Map();
  private _defaultTtlMs: number;
  private _logger: Logger | null;

  constructor(options: MessageTTLOptions = {}) {
    const { logger = null, defaultTtlMs = 3600000 } = options; // 默认 1 小时

    this._logger = logger;
    this._defaultTtlMs = defaultTtlMs;
  }

  /**
   * 设置消息 TTL
   */
  set(message: MessageEnvelope, ttlMs?: number): void {
    const ttl = ttlMs ?? this._defaultTtlMs;
    const now = Date.now();

    this._ttlMessages.set(message.id, {
      message,
      expiresAt: now + ttl,
      createdAt: now
    });
  }

  /**
   * 检查消息是否过期
   */
  isExpired(messageId: string): boolean {
    const ttlMessage = this._ttlMessages.get(messageId);
    if (!ttlMessage) {
      return false;
    }

    return Date.now() > ttlMessage.expiresAt;
  }

  /**
   * 获取过期消息
   */
  getExpiredMessages(): MessageEnvelope[] {
    const now = Date.now();
    const expired: MessageEnvelope[] = [];

    for (const [messageId, ttlMessage] of this._ttlMessages.entries()) {
      if (now > ttlMessage.expiresAt) {
        expired.push(ttlMessage.message);
      }
    }

    return expired;
  }

  /**
   * 移除消息 TTL
   */
  remove(messageId: string): boolean {
    return this._ttlMessages.delete(messageId);
  }

  /**
   * 清理过期消息
   */
  cleanup(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [messageId, ttlMessage] of this._ttlMessages.entries()) {
      if (now > ttlMessage.expiresAt) {
        this._ttlMessages.delete(messageId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this._logger?.info?.("清理过期 TTL 消息", { count: cleaned });
    }

    return cleaned;
  }

  /**
   * 获取剩余 TTL（毫秒）
   */
  getRemainingTTL(messageId: string): number | null {
    const ttlMessage = this._ttlMessages.get(messageId);
    if (!ttlMessage) {
      return null;
    }

    const remaining = ttlMessage.expiresAt - Date.now();
    return Math.max(0, remaining);
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      totalMessages: this._ttlMessages.size,
      defaultTtlMs: this._defaultTtlMs
    };
  }
}
