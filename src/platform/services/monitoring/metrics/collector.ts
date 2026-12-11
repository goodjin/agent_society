/**
 * Metrics Collector
 *
 * Aggregates metrics from multiple sources (system, application, business),
 * performs data aggregation, compression, and storage optimization.
 */

import type { MetricData, MetricType } from '../types.js';
import type { MetricsStorage } from '../types.js';
import type { ModuleLogger } from '../../../utils/logger/logger.js';

/**
 * Aggregation function types
 */
export type AggregationType = 'avg' | 'sum' | 'min' | 'max' | 'count' | 'p50' | 'p90' | 'p95' | 'p99';

/**
 * Aggregation window
 */
export interface AggregationWindow {
  duration: number; // milliseconds
  type: AggregationType;
}

/**
 * Aggregated metric data
 */
export interface AggregatedMetric {
  type: MetricType;
  timestamp: string;
  windowStart: string;
  windowEnd: string;
  aggregation: AggregationType;
  data: Record<string, number>;
}

/**
 * Metrics collector configuration
 */
export interface MetricsCollectorConfig {
  aggregationWindows?: AggregationWindow[];
  compressionThreshold?: number; // number of points before compression
  retentionDays?: number;
  storage?: MetricsStorage;
  logger?: ModuleLogger;
}

/**
 * Metrics aggregator
 */
export class MetricsCollector {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<MetricType, MetricData[]>} */
  private rawMetricsBuffer = new Map<MetricType, MetricData[]>();

  /** @type {Map<MetricType, AggregatedMetric[]>} */
  private aggregatedMetrics = new Map<MetricType, AggregatedMetric[]>();

  /** @type {MetricsStorage | undefined} */
  private storage;

  /** @type {AggregationWindow[]} */
  private aggregationWindows: AggregationWindow[];

  /** @type {number} */
  private compressionThreshold: number;

  /** @type {number} */
  private retentionDays: number;

  /** @type {Map<MetricType, NodeJS.Timeout>} */
  private aggregationTimers = new Map<MetricType, NodeJS.Timeout>();

  /**
   * @param {MetricsCollectorConfig} config
   */
  constructor(config: MetricsCollectorConfig = {}) {
    this.log = config.logger || console;
    this.storage = config.storage;
    this.aggregationWindows = config.aggregationWindows || [
      { duration: 60000, type: 'avg' },    // 1 minute
      { duration: 300000, type: 'avg' },   // 5 minutes
      { duration: 900000, type: 'avg' },   // 15 minutes
      { duration: 3600000, type: 'avg' }   // 1 hour
    ];
    this.compressionThreshold = config.compressionThreshold || 1000;
    this.retentionDays = config.retentionDays || 7;

    void this.log?.info?.('MetricsCollector initialized', {
      aggregationWindows: this.aggregationWindows.length,
      compressionThreshold: this.compressionThreshold,
      retentionDays: this.retentionDays
    });
  }

  /**
   * Collect metrics from a source
   * @param {MetricData[]} metrics
   */
  collect(metrics: MetricData[]): void {
    for (const metric of metrics) {
      if (!this.rawMetricsBuffer.has(metric.type)) {
        this.rawMetricsBuffer.set(metric.type, []);
      }

      this.rawMetricsBuffer.get(metric.type)!.push(metric);

      // Check if we should trigger aggregation
      const buffer = this.rawMetricsBuffer.get(metric.type)!;
      if (buffer.length >= this.compressionThreshold) {
        void this.aggregate(metric.type);
      }
    }
  }

  /**
   * Aggregate metrics for a specific type
   * @param {MetricType} type
   */
  async aggregate(type: MetricType): Promise<void> {
    const buffer = this.rawMetricsBuffer.get(type);
    if (!buffer || buffer.length === 0) {
      return;
    }

    void this.log?.debug?.('Aggregating metrics', { type, count: buffer.length });

    // Sort by timestamp
    buffer.sort((a, b) =>
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    // Aggregate for each window
    for (const window of this.aggregationWindows) {
      const aggregated = this._aggregateWindow(buffer, window);
      if (aggregated) {
        if (!this.aggregatedMetrics.has(type)) {
          this.aggregatedMetrics.set(type, []);
        }
        this.aggregatedMetrics.get(type)!.push(aggregated);

        // Store if storage is available
        if (this.storage) {
          await this.storage.save([aggregated as any]);
        }
      }
    }

    // Clear buffer
    this.rawMetricsBuffer.set(type, []);

    // Compress old aggregated metrics
    void this.compress(type);
  }

  /**
   * Get aggregated metrics
   * @param {MetricType} type
   * @param {AggregationType} aggregation
   * @param {Date} startTime
   * @param {Date} endTime
   * @returns {Promise<AggregatedMetric[]>}
   */
  async getAggregatedMetrics(
    type: MetricType,
    aggregation: AggregationType,
    startTime: Date,
    endTime: Date
  ): Promise<AggregatedMetric[]> {
    let metrics = this.aggregatedMetrics.get(type) || [];

    // Filter by aggregation type and time range
    metrics = metrics.filter(m => {
      if (m.aggregation !== aggregation) {
        return false;
      }

      const timestamp = new Date(m.timestamp).getTime();
      return timestamp >= startTime.getTime() && timestamp <= endTime.getTime();
    });

    return metrics;
  }

  /**
   * Query metrics with downsampling
   * @param {MetricType} type
   * @param {Date} startTime
   * @param {Date} endTime
   * @param {number} targetPoints
   * @returns {Promise<AggregatedMetric[]>}
   */
  async queryWithDownsampling(
    type: MetricType,
    startTime: Date,
    endTime: Date,
    targetPoints: number = 100
  ): Promise<AggregatedMetric[]> {
    const duration = endTime.getTime() - startTime.getTime();
    const windowDuration = Math.floor(duration / targetPoints);

    // Get all metrics in range
    const allMetrics = this.aggregatedMetrics.get(type) || [];
    const filtered = allMetrics.filter(m => {
      const timestamp = new Date(m.timestamp).getTime();
      return timestamp >= startTime.getTime() && timestamp <= endTime.getTime();
    });

    // Group by windows
    const windows = new Map<number, MetricData[]>();
    for (const metric of filtered as any) {
      const timestamp = new Date(metric.timestamp).getTime();
      const windowIndex = Math.floor((timestamp - startTime.getTime()) / windowDuration);

      if (!windows.has(windowIndex)) {
        windows.set(windowIndex, []);
      }
      windows.get(windowIndex)!.push(metric);
    }

    // Aggregate each window
    const result: AggregatedMetric[] = [];
    for (const [windowIndex, windowMetrics] of windows.entries()) {
      if (windowMetrics.length === 0) continue;

      const windowStart = new Date(startTime.getTime() + windowIndex * windowDuration);
      const windowEnd = new Date(windowStart.getTime() + windowDuration);

      const aggregated = this._computeAggregation(windowMetrics, 'avg');
      if (aggregated) {
        result.push({
          type,
          timestamp: windowStart.toISOString(),
          windowStart: windowStart.toISOString(),
          windowEnd: windowEnd.toISOString(),
          aggregation: 'avg',
          data: aggregated
        });
      }
    }

    return result;
  }

  /**
   * Get statistics
   * @returns {{bufferSize: number, aggregatedCount: number, byType: Record<string, {bufferSize: number, aggregatedCount: number}>}}
   */
  getStats(): {
    bufferSize: number;
    aggregatedCount: number;
    byType: Record<string, { bufferSize: number; aggregatedCount: number }>;
  } {
    let totalBufferSize = 0;
    let totalAggregated = 0;
    const byType: Record<string, { bufferSize: number; aggregatedCount: number }> = {};

    for (const [type, buffer] of this.rawMetricsBuffer.entries()) {
      const aggregated = this.aggregatedMetrics.get(type)?.length || 0;
      totalBufferSize += buffer.length;
      totalAggregated += aggregated;
      byType[type] = {
        bufferSize: buffer.length,
        aggregatedCount: aggregated
      };
    }

    return {
      bufferSize: totalBufferSize,
      aggregatedCount: totalAggregated,
      byType
    };
  }

  /**
   * Clear old metrics based on retention policy
   */
  clearOldMetrics(): void {
    const cutoffDate = new Date(Date.now() - this.retentionDays * 24 * 60 * 60 * 1000);

    for (const [type, metrics] of this.aggregatedMetrics.entries()) {
      const filtered = metrics.filter(m => {
        const timestamp = new Date(m.timestamp).getTime();
        return timestamp >= cutoffDate.getTime();
      });

      const removedCount = metrics.length - filtered.length;
      if (removedCount > 0) {
        this.aggregatedMetrics.set(type, filtered);
        void this.log?.info?.('Cleared old metrics', {
          type,
          removedCount,
          remainingCount: filtered.length
        });
      }
    }
  }

  /**
   * Aggregate metrics for a time window
   * @param {MetricData[]} metrics
   * @param {AggregationWindow} window
   * @returns {AggregatedMetric | undefined}
   * @private
   */
  _aggregateWindow(metrics: MetricData[], window: AggregationWindow): AggregatedMetric | undefined {
    if (metrics.length === 0) {
      return undefined;
    }

    const now = Date.now();
    const windowStart = new Date(now - window.duration);
    const windowEnd = new Date(now);

    // Filter metrics within window
    const windowMetrics = metrics.filter(m => {
      const timestamp = new Date(m.timestamp).getTime();
      return timestamp >= windowStart.getTime() && timestamp <= windowEnd.getTime();
    });

    if (windowMetrics.length === 0) {
      return undefined;
    }

    const aggregated = this._computeAggregation(windowMetrics, window.type);
    if (!aggregated) {
      return undefined;
    }

    return {
      type: metrics[0].type,
      timestamp: windowEnd.toISOString(),
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      aggregation: window.type,
      data: aggregated
    };
  }

  /**
   * Compute aggregation for metrics
   * @param {MetricData[]} metrics
   * @param {AggregationType} type
   * @returns {Record<string, number> | undefined}
   * @private
   */
  _computeAggregation(metrics: MetricData[], type: AggregationType): Record<string, number> | undefined {
    if (metrics.length === 0) {
      return undefined;
    }

    // Extract numeric values from metrics
    const values: Record<string, number[]> = {};

    for (const metric of metrics) {
      for (const [key, value] of Object.entries(metric)) {
        if (key === 'type' || key === 'timestamp') continue;

        if (typeof value === 'number') {
          if (!values[key]) {
            values[key] = [];
          }
          values[key].push(value);
        } else if (typeof value === 'object' && value !== null) {
          for (const [subKey, subValue] of Object.entries(value)) {
            if (typeof subValue === 'number') {
              const fullKey = `${key}.${subKey}`;
              if (!values[fullKey]) {
                values[fullKey] = [];
              }
              values[fullKey].push(subValue);
            }
          }
        }
      }
    }

    // Compute aggregation
    const result: Record<string, number> = {};

    for (const [key, nums] of Object.entries(values)) {
      switch (type) {
        case 'avg':
          result[key] = nums.reduce((a, b) => a + b, 0) / nums.length;
          break;
        case 'sum':
          result[key] = nums.reduce((a, b) => a + b, 0);
          break;
        case 'min':
          result[key] = Math.min(...nums);
          break;
        case 'max':
          result[key] = Math.max(...nums);
          break;
        case 'count':
          result[key] = nums.length;
          break;
        case 'p50':
        case 'p90':
        case 'p95':
        case 'p99':
          const sorted = nums.sort((a, b) => a - b);
          const percentile = parseInt(type.substring(1)) / 100;
          const index = Math.floor(sorted.length * percentile);
          result[key] = sorted[Math.min(index, sorted.length - 1)];
          break;
      }
    }

    return Object.keys(result).length > 0 ? result : undefined;
  }

  /**
   * Compress aggregated metrics
   * @param {MetricType} type
   * @private
   */
  compress(type: MetricType): void {
    const metrics = this.aggregatedMetrics.get(type);
    if (!metrics || metrics.length <= this.compressionThreshold) {
      return;
    }

    // Keep only recent metrics
    const compressed = metrics.slice(-this.compressionThreshold);
    this.aggregatedMetrics.set(type, compressed);

    void this.log?.info?.('Compressed metrics', {
      type,
      originalCount: metrics.length,
      compressedCount: compressed.length
    });
  }

  /**
   * Stop aggregation timers
   */
  stop(): void {
    for (const timer of this.aggregationTimers.values()) {
      clearTimeout(timer);
    }
    this.aggregationTimers.clear();
  }

  /**
   * Flush all pending aggregations
   */
  async flush(): Promise<void> {
    for (const type of this.rawMetricsBuffer.keys()) {
      await this.aggregate(type);
    }
  }
}

/**
 * Create a metrics collector
 * @param {MetricsCollectorConfig} config
 * @returns {MetricsCollector}
 */
export function createMetricsCollector(config: MetricsCollectorConfig = {}): MetricsCollector {
  return new MetricsCollector(config);
}

/**
 * Create default aggregation windows
 * @returns {AggregationWindow[]}
 */
export function createDefaultAggregationWindows(): AggregationWindow[] {
  return [
    { duration: 60000, type: 'avg' },      // 1 minute average
    { duration: 300000, type: 'avg' },     // 5 minutes average
    { duration: 900000, type: 'avg' },     // 15 minutes average
    { duration: 3600000, type: 'avg' },    // 1 hour average
    { duration: 86400000, type: 'sum' }    // 1 day sum
  ];
}
