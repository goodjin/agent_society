/**
 * 混合消息存储
 * 结合内存存储和磁盘存储的优势
 *
 * 策略：
 * - 内存存储：快速访问，热数据
 * - 磁盘存储：持久化，冷数据
 * - 异步同步：内存 -> 磁盘
 */
import type { MessageEnvelope, DelayedMessageEnvelope } from "../../../types/global.js";
import type { Logger } from "../../../types/global.js";
import { InMemoryStore } from "./in_memory_store";
import { MessageStore } from "./message_store";

export interface HybridMessageStoreOptions {
  logger?: Logger;
  dataDir?: string;
  maxMemoryMessages?: number;
  /**
   * 是否启用异步持久化
   */
  asyncPersist?: boolean;
}

export class HybridMessageStore {
  private _memoryStore: InMemoryStore;
  private _diskStore: MessageStore;
  private _logger: Logger | null;
  private _asyncPersist: boolean;
  private _initialized: boolean = false;

  constructor(options: HybridMessageStoreOptions = {}) {
    const {
      logger = null,
      dataDir = "./data",
      maxMemoryMessages = 10000,
      asyncPersist = true
    } = options;

    this._memoryStore = new InMemoryStore({ maxMessages: maxMemoryMessages });
    this._diskStore = new MessageStore(dataDir, logger);
    this._logger = logger;
    this._asyncPersist = asyncPersist;
  }

  /**
   * 初始化存储
   */
  async initialize(): Promise<void> {
    if (this._initialized) {
      return;
    }

    await this._diskStore.initialize();
    this._initialized = true;
    this._logger?.info?.("混合消息存储初始化完成");
  }

  /**
   * 保存消息
   */
  async save(message: MessageEnvelope): Promise<void> {
    // 先保存到内存
    this._memoryStore.save(message);

    // 异步持久化到磁盘
    if (this._asyncPersist) {
      // 使用内存中的队列和延迟消息
      const queues = this._memoryStore.getAllQueues();
      const delayedMessages = this._memoryStore.getDelayedMessages();
      this._diskStore.save(queues, delayedMessages).catch(err => {
        this._logger?.error?.("异步持久化失败", { error: err.message });
      });
    } else {
      // 同步持久化
      const queues = this._memoryStore.getAllQueues();
      const delayedMessages = this._memoryStore.getDelayedMessages();
      await this._diskStore.saveNow(queues, delayedMessages);
    }
  }

  /**
   * 批量保存消息
   */
  async saveBatch(messages: MessageEnvelope[]): Promise<void> {
    // 先保存到内存
    this._memoryStore.saveBatch(messages);

    // 异步持久化到磁盘
    if (this._asyncPersist) {
      const queues = this._memoryStore.getAllQueues();
      const delayedMessages = this._memoryStore.getDelayedMessages();
      this._diskStore.save(queues, delayedMessages).catch(err => {
        this._logger?.error?.("批量异步持久化失败", { error: err.message });
      });
    } else {
      const queues = this._memoryStore.getAllQueues();
      const delayedMessages = this._memoryStore.getDelayedMessages();
      await this._diskStore.saveNow(queues, delayedMessages);
    }
  }

  /**
   * 恢复消息
   */
  recover(messageId: string): MessageEnvelope | null {
    // 首先从内存查找
    const memoryMessage = this._memoryStore.recover(messageId);
    if (memoryMessage) {
      return memoryMessage;
    }

    // 内存中没有，返回 null（磁盘数据在启动时已加载）
    return null;
  }

  /**
   * 检查消息是否存在
   */
  exists(messageId: string): boolean {
    return this._memoryStore.exists(messageId);
  }

  /**
   * 从磁盘加载所有消息
   */
  async loadFromDisk(): Promise<{
    queues: Record<string, MessageEnvelope[]>;
    delayedMessages: DelayedMessageEnvelope[];
  }> {
    const data = await this._diskStore.load();

    // 加载到内存
    for (const [agentId, messages] of Object.entries(data.queues)) {
      const messageArray = messages as MessageEnvelope[];
      for (const message of messageArray) {
        this._memoryStore.save(message);
      }
    }

    // 加载延迟消息
    this._memoryStore.getDelayedMessages().push(...data.delayedMessages);

    this._logger?.info?.("从磁盘加载消息", {
      queueCount: Object.keys(data.queues).length,
      delayedCount: data.delayedMessages.length
    });

    return {
      queues: data.queues as Record<string, MessageEnvelope[]>,
      delayedMessages: data.delayedMessages as DelayedMessageEnvelope[]
    };
  }

  /**
   * 清空持久化存储
   */
  async clearPersisted(): Promise<{ ok: boolean; error?: string }> {
    return await this._diskStore.clear();
  }

  /**
   * 等待持久化完成
   */
  async flush(): Promise<void> {
    await this._diskStore.flush();
  }

  /**
   * 获取内存存储
   */
  getMemoryStore(): InMemoryStore {
    return this._memoryStore;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    const memoryStats = this._memoryStore.getStats();
    return {
      memory: memoryStats,
      initialized: this._initialized,
      asyncPersist: this._asyncPersist
    };
  }
}
