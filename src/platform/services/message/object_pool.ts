/**
 * 对象池
 * 复用对象以减少 GC 压力和内存分配
 *
 * 特性：
 * - 预分配：提前创建对象
 * - 复用：从池中获取对象，使用后归还
 * - 自动扩展：池不足时自动创建新对象
 */
import type { Logger } from "../../../types/global.js";

export interface ObjectPoolOptions<T> {
  logger?: Logger;
  /**
   * 初始池大小
   */
  initialSize?: number;
  /**
   * 最大池大小
   */
  maxSize?: number;
  /**
   * 对象工厂函数
   */
  factory: () => T;
  /**
   * 对象重置函数
   */
  reset?: (obj: T) => void;
}

export class ObjectPool<T> {
  private _pool: T[] = [];
  private _factory: () => T;
  private _reset: ((obj: T) => void) | null;
  private _maxSize: number;
  private _logger: Logger | null;

  // 统计信息
  private _totalAcquired: number = 0;
  private _totalReleased: number = 0;
  private _totalCreated: number = 0;
  private _currentSize: number = 0;
  private _hitCount: number = 0;
  private _missCount: number = 0;

  constructor(options: ObjectPoolOptions<T>) {
    const {
      logger = null,
      initialSize = 10,
      maxSize = 100,
      factory,
      reset = null
    } = options;

    this._factory = factory;
    this._reset = reset;
    this._maxSize = maxSize;
    this._logger = logger;

    // 预分配对象
    for (let i = 0; i < initialSize; i++) {
      this._pool.push(factory());
      this._totalCreated++;
      this._currentSize++;
    }

    this._logger?.debug?.("对象池初始化", {
      initialSize,
      maxSize,
      currentSize: this._currentSize
    });
  }

  /**
   * 从池中获取对象
   */
  acquire(): T {
    this._totalAcquired++;

    if (this._pool.length > 0) {
      // 从池中获取
      const obj = this._pool.pop()!;
      this._currentSize--;
      this._hitCount++;
      return obj;
    }

    // 池为空，创建新对象
    this._missCount++;
    this._totalCreated++;
    return this._factory();
  }

  /**
   * 归还对象到池中
   */
  release(obj: T): void {
    this._totalReleased++;

    // 重置对象
    if (this._reset) {
      this._reset(obj);
    }

    // 如果池未满，归还到池中
    if (this._currentSize < this._maxSize) {
      this._pool.push(obj);
      this._currentSize++;
    }
    // 否则，丢弃对象（会被 GC 回收）
  }

  /**
   * 批量获取对象
   */
  acquireBatch(count: number): T[] {
    const objects: T[] = [];
    for (let i = 0; i < count; i++) {
      objects.push(this.acquire());
    }
    return objects;
  }

  /**
   * 批量归还对象
   */
  releaseBatch(objects: T[]): void {
    for (const obj of objects) {
      this.release(obj);
    }
  }

  /**
   * 清空池
   */
  clear(): void {
    this._pool = [];
    this._currentSize = 0;
    this._logger?.debug?.("对象池已清空");
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      currentSize: this._currentSize,
      maxSize: this._maxSize,
      totalAcquired: this._totalAcquired,
      totalReleased: this._totalReleased,
      totalCreated: this._totalCreated,
      hitCount: this._hitCount,
      missCount: this._missCount,
      hitRate: this._totalAcquired > 0
        ? this._hitCount / this._totalAcquired
        : 0,
      poolUtilization: this._maxSize > 0
        ? this._currentSize / this._maxSize
        : 0
    };
  }

  /**
   * 预热池（确保池中有指定数量的对象）
   */
  warmup(targetSize: number): void {
    const currentSize = this._pool.length;
    const toAdd = Math.min(targetSize - currentSize, this._maxSize - this._currentSize);

    for (let i = 0; i < toAdd; i++) {
      this._pool.push(this._factory());
      this._totalCreated++;
      this._currentSize++;
    }

    this._logger?.debug?.("对象池预热", {
      targetSize,
      added: toAdd,
      currentSize: this._currentSize
    });
  }
}

/**
 * 消息对象池
 * 专门用于消息对象的对象池
 */
import type { MessageEnvelope, DelayedMessageEnvelope } from "../../../types/global.js";

export class MessageObjectPool {
  private _messagePool: ObjectPool<MessageEnvelope>;
  private _delayedMessagePool: ObjectPool<DelayedMessageEnvelope>;

  constructor(options: { logger?: Logger; initialSize?: number; maxSize?: number } = {}) {
    const { logger = null, initialSize = 100, maxSize = 1000 } = options;

    this._messagePool = new ObjectPool<MessageEnvelope>({
      logger,
      initialSize,
      maxSize,
      factory: () => ({
        id: '',
        createdAt: '',
        to: '',
        from: '',
        payload: null,
        taskId: null,
        enqueuedAt: ''
      }),
      reset: (msg) => {
        msg.id = '';
        msg.createdAt = '';
        msg.to = '';
        msg.from = '';
        msg.payload = null;
        msg.taskId = null;
        msg.enqueuedAt = '';
      }
    });

    this._delayedMessagePool = new ObjectPool<DelayedMessageEnvelope>({
      logger,
      initialSize: Math.floor(initialSize / 10),
      maxSize: Math.floor(maxSize / 10),
      factory: () => ({
        id: '',
        createdAt: '',
        to: '',
        from: '',
        payload: null,
        taskId: null,
        deliverAt: 0
      }),
      reset: (msg) => {
        msg.id = '';
        msg.createdAt = '';
        msg.to = '';
        msg.from = '';
        msg.payload = null;
        msg.taskId = null;
        msg.deliverAt = 0;
      }
    });
  }

  /**
   * 获取消息对象
   */
  acquireMessage(): MessageEnvelope {
    return this._messagePool.acquire();
  }

  /**
   * 归还消息对象
   */
  releaseMessage(msg: MessageEnvelope): void {
    this._messagePool.release(msg);
  }

  /**
   * 获取延迟消息对象
   */
  acquireDelayedMessage(): DelayedMessageEnvelope {
    return this._delayedMessagePool.acquire();
  }

  /**
   * 归还延迟消息对象
   */
  releaseDelayedMessage(msg: DelayedMessageEnvelope): void {
    this._delayedMessagePool.release(msg);
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      messages: this._messagePool.getStats(),
      delayedMessages: this._delayedMessagePool.getStats()
    };
  }

  /**
   * 清空所有池
   */
  clear(): void {
    this._messagePool.clear();
    this._delayedMessagePool.clear();
  }

  /**
   * 预热池
   */
  warmup(messageSize: number, delayedMessageSize: number): void {
    this._messagePool.warmup(messageSize);
    this._delayedMessagePool.warmup(delayedMessageSize);
  }
}
