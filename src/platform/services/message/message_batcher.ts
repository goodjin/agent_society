/**
 * 消息批处理器
 * 将多个消息批量处理以提高吞吐量
 *
 * 策略：
 * - 基于大小：达到批次大小后触发处理
 * - 基于时间：超时后触发处理（即使未满）
 * - 立即触发：可以手动触发立即处理
 */
import type { MessageEnvelope } from "../../../types/global.js";
import type { Logger } from "../../../types/global.js";

export interface MessageBatcherOptions {
  logger?: Logger;
  /**
   * 批次大小
   */
  batchSize?: number;
  /**
   * 批次超时时间（毫秒）
   */
  batchTimeoutMs?: number;
  /**
   * 批次处理函数
   */
  processor: (batch: MessageEnvelope[]) => Promise<void> | void;
}

export class MessageBatcher {
  private _batch: MessageEnvelope[] = [];
  private _timer: NodeJS.Timeout | null = null;
  private _batchSize: number;
  private _batchTimeoutMs: number;
  private _processor: (batch: MessageEnvelope[]) => Promise<void> | void;
  private _logger: Logger | null;

  private _totalBatches: number = 0;
  private _totalMessages: number = 0;
  private _totalFlushes: number = 0;

  constructor(options: MessageBatcherOptions) {
    const {
      logger = null,
      batchSize = 100,
      batchTimeoutMs = 100,
      processor
    } = options;

    if (!processor) {
      throw new Error("MessageBatcher: processor is required");
    }

    this._batchSize = batchSize;
    this._batchTimeoutMs = batchTimeoutMs;
    this._processor = processor;
    this._logger = logger;
  }

  /**
   * 添加消息到批次
   */
  add(message: MessageEnvelope): void {
    this._batch.push(message);

    // 如果达到批次大小，立即处理
    if (this._batch.length >= this._batchSize) {
      this.flush();
    } else {
      // 否则，启动定时器
      this._scheduleFlush();
    }
  }

  /**
   * 批量添加消息
   */
  addBatch(messages: MessageEnvelope[]): void {
    for (const message of messages) {
      this.add(message);
    }
  }

  /**
   * 立即处理当前批次
   */
  async flush(): Promise<void> {
    // 取消定时器
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }

    // 如果批次为空，直接返回
    if (this._batch.length === 0) {
      return;
    }

    // 获取当前批次
    const batch = this._batch;
    this._batch = [];

    // 更新统计
    this._totalBatches++;
    this._totalMessages += batch.length;
    this._totalFlushes++;

    this._logger?.debug?.("处理消息批次", {
      batchSize: batch.length,
      totalBatches: this._totalBatches,
      totalMessages: this._totalMessages
    });

    // 处理批次
    try {
      await this._processor(batch);
    } catch (err) {
      this._logger?.error?.("批次处理失败", {
        batchSize: batch.length,
        error: err instanceof Error ? err.message : String(err)
      });
      throw err;
    }
  }

  /**
   * 获取当前批次大小
   */
  getBatchSize(): number {
    return this._batch.length;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      currentBatchSize: this._batch.length,
      totalBatches: this._totalBatches,
      totalMessages: this._totalMessages,
      totalFlushes: this._totalFlushes,
      avgBatchSize: this._totalBatches > 0
        ? this._totalMessages / this._totalBatches
        : 0
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this._totalBatches = 0;
    this._totalMessages = 0;
    this._totalFlushes = 0;
  }

  /**
   * 清空当前批次（不处理）
   */
  clear(): void {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this._batch = [];
  }

  /**
   * 调度定时刷新
   * @private
   */
  private _scheduleFlush(): void {
    // 如果已经有定时器，不重复调度
    if (this._timer) {
      return;
    }

    this._timer = setTimeout(() => {
      this.flush().catch(err => {
        this._logger?.error?.("定时刷新失败", {
          error: err instanceof Error ? err.message : String(err)
        });
      });
    }, this._batchTimeoutMs);

    // 不引用定时器以避免阻止进程退出
    if (this._timer.unref) {
      this._timer.unref();
    }
  }
}

/**
 * 消息批处理器工厂
 */
export class MessageBatcherFactory {
  private _options: Omit<MessageBatcherOptions, 'processor'>;

  constructor(options: Omit<MessageBatcherOptions, 'processor'> = {}) {
    this._options = options;
  }

  /**
   * 创建批处理器
   */
  createBatcher(
    processor: (batch: MessageEnvelope[]) => Promise<void> | void
  ): MessageBatcher {
    return new MessageBatcher({
      ...this._options,
      processor
    });
  }
}
