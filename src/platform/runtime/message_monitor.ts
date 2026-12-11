/**
 * 消息性能监控器
 * 负责收集和报告消息总线的性能指标
 *
 * 监控指标：
 * - 吞吐量：每秒处理的消息数
 * - 延迟：消息处理时间（P50/P95/P99）
 * - 队列深度：待处理消息数量
 * - 错误率：处理失败的消息比例
 */
import type { Logger } from "../../types/global.js";

export interface MessageMetrics {
  // 吞吐量指标
  throughput: {
    messagesPerSecond: number;
    peakThroughput: number;
    windowSizeMs: number;
  };

  // 延迟指标
  latency: {
    p50: number;
    p95: number;
    p99: number;
    max: number;
    avg: number;
  };

  // 队列指标
  queue: {
    size: number;
    pendingCount: number;
    delayedCount: number;
  };

  // 错误指标
  errors: {
    totalErrors: number;
    errorRate: number;
    lastError?: string;
    lastErrorTime?: Date;
  };
}

export interface MessageMonitorOptions {
  logger?: Logger;
  /**
   * 吞吐量计算窗口大小（毫秒）
   */
  throughputWindowMs?: number;
  /**
   * 延迟样本保留数量
   */
  latencySampleSize?: number;
  /**
   * 是否启用自动重置
   */
  autoReset?: boolean;
  /**
   * 自动重置间隔（毫秒）
   */
  resetIntervalMs?: number;
}

export class MessageMonitor {
  private _logger: Logger | null;
  private _throughputWindowMs: number;
  private _latencySampleSize: number;

  // 消息计数
  private _messageCount: number = 0;
  private _errorCount: number = 0;
  private _peakThroughput: number = 0;

  // 时间窗口
  private _windowStartTime: number = Date.now();
  private _windowMessageCount: number = 0;

  // 延迟样本（环形缓冲区）
  private _latencySamples: number[] = [];

  // 队列指标
  private _queueSize: number = 0;
  private _pendingCount: number = 0;
  private _delayedCount: number = 0;

  // 错误信息
  private _lastError: string | null = null;
  private _lastErrorTime: Date | null = null;

  // 自动重置
  private _resetTimer: NodeJS.Timeout | null = null;

  constructor(options: MessageMonitorOptions = {}) {
    const {
      logger = null,
      throughputWindowMs = 1000,
      latencySampleSize = 1000,
      autoReset = false,
      resetIntervalMs = 60000
    } = options;

    this._logger = logger;
    this._throughputWindowMs = throughputWindowMs;
    this._latencySampleSize = latencySampleSize;

    if (autoReset) {
      this._resetTimer = setInterval(() => {
        this.reset();
      }, resetIntervalMs);
    }
  }

  /**
   * 记录消息发送
   */
  recordMessageSent(): void {
    this._messageCount++;
    this._windowMessageCount++;

    // 检查是否需要更新吞吐量窗口
    const now = Date.now();
    const elapsed = now - this._windowStartTime;

    if (elapsed >= this._throughputWindowMs) {
      // 计算当前吞吐量
      const currentThroughput = Math.round(
        (this._windowMessageCount * 1000) / elapsed
      );

      // 更新峰值吞吐量
      if (currentThroughput > this._peakThroughput) {
        this._peakThroughput = currentThroughput;
      }

      // 重置窗口
      this._windowStartTime = now;
      this._windowMessageCount = 0;
    }
  }

  /**
   * 记录消息处理延迟
   */
  recordLatency(latencyMs: number): void {
    // 添加到样本数组（环形缓冲区）
    if (this._latencySamples.length >= this._latencySampleSize) {
      this._latencySamples.shift();
    }
    this._latencySamples.push(latencyMs);
  }

  /**
   * 记录错误
   */
  recordError(error: string): void {
    this._errorCount++;
    this._lastError = error;
    this._lastErrorTime = new Date();
  }

  /**
   * 更新队列指标
   */
  updateQueueMetrics(size: number, pending: number, delayed: number): void {
    this._queueSize = size;
    this._pendingCount = pending;
    this._delayedCount = delayed;
  }

  /**
   * 获取当前指标
   */
  getMetrics(): MessageMetrics {
    const now = Date.now();
    const elapsed = now - this._windowStartTime;

    // 计算当前吞吐量
    const currentThroughput = elapsed > 0
      ? Math.round((this._windowMessageCount * 1000) / elapsed)
      : 0;

    // 计算延迟百分位数
    const latency = this._calculateLatencyPercentiles();

    // 计算错误率
    const totalProcessed = this._messageCount;
    const errorRate = totalProcessed > 0
      ? this._errorCount / totalProcessed
      : 0;

    return {
      throughput: {
        messagesPerSecond: currentThroughput,
        peakThroughput: this._peakThroughput,
        windowSizeMs: this._throughputWindowMs
      },
      latency,
      queue: {
        size: this._queueSize,
        pendingCount: this._pendingCount,
        delayedCount: this._delayedCount
      },
      errors: {
        totalErrors: this._errorCount,
        errorRate,
        lastError: this._lastError ?? undefined,
        lastErrorTime: this._lastErrorTime ?? undefined
      }
    };
  }

  /**
   * 获取指标摘要（用于日志）
   */
  getMetricsSummary(): string {
    const metrics = this.getMetrics();
    return JSON.stringify({
      throughput: `${metrics.throughput.messagesPerSecond} msg/s (peak: ${metrics.throughput.peakThroughput})`,
      latency: `P50: ${metrics.latency.p50}ms, P95: ${metrics.latency.p95}ms, P99: ${metrics.latency.p99}ms`,
      queue: `size: ${metrics.queue.size}, pending: ${metrics.queue.pendingCount}, delayed: ${metrics.queue.delayedCount}`,
      errors: `${metrics.errors.totalErrors} (${(metrics.errors.errorRate * 100).toFixed(2)}%)`
    });
  }

  /**
   * 重置所有指标
   */
  reset(): void {
    this._messageCount = 0;
    this._errorCount = 0;
    this._peakThroughput = 0;
    this._windowStartTime = Date.now();
    this._windowMessageCount = 0;
    this._latencySamples = [];
    this._lastError = null;
    this._lastErrorTime = null;

    this._logger?.info?.("性能监控指标已重置");
  }

  /**
   * 停止监控
   */
  stop(): void {
    if (this._resetTimer) {
      clearInterval(this._resetTimer);
      this._resetTimer = null;
    }
  }

  /**
   * 计算延迟百分位数
   * @private
   */
  private _calculateLatencyPercentiles() {
    if (this._latencySamples.length === 0) {
      return {
        p50: 0,
        p95: 0,
        p99: 0,
        max: 0,
        avg: 0
      };
    }

    // 排序样本
    const sorted = [...this._latencySamples].sort((a, b) => a - b);

    // 计算百分位数
    const p50 = this._percentile(sorted, 50);
    const p95 = this._percentile(sorted, 95);
    const p99 = this._percentile(sorted, 99);
    const max = sorted[sorted.length - 1];
    const avg = sorted.reduce((sum, val) => sum + val, 0) / sorted.length;

    return {
      p50: Math.round(p50),
      p95: Math.round(p95),
      p99: Math.round(p99),
      max: Math.round(max),
      avg: Math.round(avg)
    };
  }

  /**
   * 计算百分位数
   * @private
   */
  private _percentile(sortedArray: number[], p: number): number {
    const index = (p / 100) * (sortedArray.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const weight = index - lower;

    if (upper >= sortedArray.length) {
      return sortedArray[sortedArray.length - 1];
    }

    return sortedArray[lower] * (1 - weight) + sortedArray[upper] * weight;
  }

  /**
   * 获取原始数据（用于调试）
   */
  getDebugInfo() {
    return {
      messageCount: this._messageCount,
      errorCount: this._errorCount,
      peakThroughput: this._peakThroughput,
      windowMessageCount: this._windowMessageCount,
      windowElapsed: Date.now() - this._windowStartTime,
      latencySampleCount: this._latencySamples.length,
      latencySampleSize: this._latencySampleSize
    };
  }
}
