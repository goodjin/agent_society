// @ts-nocheck
/**
 * Performance Metrics Collector
 *
 * Collects and aggregates application performance metrics including:
 * - QPS (Queries Per Second)
 * - Latency percentiles (P50, P90, P95, P99)
 * - Error rates
 * - Request counts
 */

import type { PerformanceMetricsData } from './types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';

/**
 * Request record for latency calculation
 */
interface RequestRecord {
  timestamp: number;
  duration: number;
  success: boolean;
  endpoint: string;
  method: string;
}

/**
 * Metrics bucket for time-windowed aggregation
 */
interface MetricsBucket {
  startTime: number;
  requests: RequestRecord[];
  qps: number;
  errorRate: number;
}

/**
 * Performance Metrics Collector
 */
export class PerformanceMetricsCollector {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, RequestRecord[]>} */
  private requestHistory = new Map<string, RequestRecord[]>();

  /** @type {Map<string, MetricsBucket>} */
  private buckets = new Map<string, MetricsBucket>();

  /** @type {number} */
  private maxHistorySize;

  /** @type {number} */
  private bucketSize;

  /** @type {NodeJS.Timeout | null} */
  private aggregationInterval: NodeJS.Timeout | null = null;

  /**
   * @param {{logger?: ModuleLogger, maxHistorySize?: number, bucketSize?: number, aggregationInterval?: number}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.maxHistorySize = options.maxHistorySize || 10000;
    this.bucketSize = options.bucketSize || 60000; // 1 minute buckets
  }

  /**
   * Start the metrics collector
   * @param {number} aggregationInterval - Interval in ms for aggregating metrics
   */
  start(aggregationInterval = 5000): void {
    if (this.aggregationInterval) {
      void this.log?.warn?.('Performance metrics collector already started');
      return;
    }

    this.aggregationInterval = setInterval(() => {
      this._aggregateMetrics();
    }, aggregationInterval);

    void this.log?.info?.('Performance metrics collector started');
  }

  /**
   * Stop the metrics collector
   */
  stop(): void {
    if (this.aggregationInterval) {
      clearInterval(this.aggregationInterval);
      this.aggregationInterval = null;
      void this.log?.info?.('Performance metrics collector stopped');
    }
  }

  /**
   * Record a request
   * @param {string} endpoint
   * @param {string} method
   * @param {number} duration
   * @param {boolean} success
   */
  recordRequest(endpoint: string, method: string, duration: number, success: boolean): void {
    const key = `${method}:${endpoint}`;
    const record: RequestRecord = {
      timestamp: Date.now(),
      duration,
      success,
      endpoint,
      method
    };

    if (!this.requestHistory.has(key)) {
      this.requestHistory.set(key, []);
    }

    const history = this.requestHistory.get(key)!;
    history.push(record);

    // Trim history if needed
    if (history.length > this.maxHistorySize) {
      history.shift();
    }

    // Add to current bucket
    this._addToBucket(key, record);
  }

  /**
   * Get current metrics for an endpoint
   * @param {string} endpoint
   * @param {string} method
   * @returns {PerformanceMetricsData | null}
   */
  getMetrics(endpoint: string, method: string): PerformanceMetricsData | null {
    const key = `${method}:${endpoint}`;
    const bucket = this.buckets.get(key);

    if (!bucket || bucket.requests.length === 0) {
      return null;
    }

    return this._calculateMetrics(key, bucket);
  }

  /**
   * Get all current metrics
   * @returns {PerformanceMetricsData[]}
   */
  getAllMetrics(): PerformanceMetricsData[] {
    const metrics: PerformanceMetricsData[] = [];

    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.requests.length > 0) {
        const data = this._calculateMetrics(key, bucket);
        if (data) {
          metrics.push(data);
        }
      }
    }

    return metrics;
  }

  /**
   * Get performance baseline for an endpoint
   * @param {string} endpoint
   * @param {string} method
   * @param {number} duration - Duration in ms to calculate baseline
   * @returns {{avgLatency: number, p95Latency: number, p99Latency: number, errorRate: number} | null}
   */
  getBaseline(endpoint: string, method: string, duration = 3600000): {
    avgLatency: number;
    p95Latency: number;
    p99Latency: number;
    errorRate: number;
  } | null {
    const key = `${method}:${endpoint}`;
    const history = this.requestHistory.get(key);

    if (!history || history.length === 0) {
      return null;
    }

    const cutoff = Date.now() - duration;
    const relevantRequests = history.filter(r => r.timestamp >= cutoff);

    if (relevantRequests.length === 0) {
      return null;
    }

    const durations = relevantRequests.map(r => r.duration).sort((a, b) => a - b);
    const errors = relevantRequests.filter(r => !r.success).length;

    const avgLatency = durations.reduce((sum, d) => sum + d, 0) / durations.length;
    const p95Index = Math.floor(durations.length * 0.95);
    const p99Index = Math.floor(durations.length * 0.99);
    const p95Latency = durations[p95Index] || durations[durations.length - 1];
    const p99Latency = durations[p99Index] || durations[durations.length - 1];
    const errorRate = (errors / relevantRequests.length) * 100;

    return {
      avgLatency,
      p95Latency,
      p99Latency,
      errorRate
    };
  }

  /**
   * Add request to current bucket
   * @param {string} key
   * @param {RequestRecord} record
   * @private
   */
  _addToBucket(key: string, record: RequestRecord): void {
    const now = Date.now();
    let bucket = this.buckets.get(key);

    // Create new bucket if needed
    if (!bucket || now - bucket.startTime > this.bucketSize) {
      bucket = {
        startTime: now,
        requests: [],
        qps: 0,
        errorRate: 0
      };
      this.buckets.set(key, bucket);
    }

    bucket.requests.push(record);
  }

  /**
   * Aggregate metrics for all buckets
   * @private
   */
  _aggregateMetrics(): void {
    const now = Date.now();

    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.requests.length === 0) {
        continue;
      }

      // Calculate QPS
      const timeWindow = Math.min(now - bucket.startTime, this.bucketSize) / 1000;
      bucket.qps = bucket.requests.length / timeWindow;

      // Calculate error rate
      const errors = bucket.requests.filter(r => !r.success).length;
      bucket.errorRate = (errors / bucket.requests.length) * 100;

      // Clean up old buckets
      if (now - bucket.startTime > this.bucketSize * 2) {
        this.buckets.delete(key);
      }
    }
  }

  /**
   * Calculate metrics from bucket
   * @param {string} key
   * @param {MetricsBucket} bucket
   * @returns {PerformanceMetricsData}
   * @private
   */
  _calculateMetrics(key: string, bucket: MetricsBucket): PerformanceMetricsData {
    const [method, endpoint] = key.split(':');
    const durations = bucket.requests.map(r => r.duration).sort((a, b) => a - b);

    const p50Index = Math.floor(durations.length * 0.50);
    const p90Index = Math.floor(durations.length * 0.90);
    const p95Index = Math.floor(durations.length * 0.95);
    const p99Index = Math.floor(durations.length * 0.99);

    const errors = bucket.requests.filter(r => !r.success).length;

    return {
      type: 'performance',
      timestamp: new Date().toISOString(),
      endpoint,
      method,
      qps: bucket.qps,
      latency: {
        p50: durations[p50Index] || 0,
        p90: durations[p90Index] || 0,
        p95: durations[p95Index] || 0,
        p99: durations[p99Index] || 0,
        avg: durations.reduce((sum, d) => sum + d, 0) / durations.length
      },
      errorRate: bucket.errorRate,
      requestCount: bucket.requests.length,
      errorCount: errors
    };
  }

  /**
   * Get statistics
   * @returns {{endpoints: number, totalRequests: number, avgQps: number}}
   */
  getStats(): { endpoints: number; totalRequests: number; avgQps: number } {
    let totalRequests = 0;
    let totalQps = 0;

    for (const bucket of this.buckets.values()) {
      totalRequests += bucket.requests.length;
      totalQps += bucket.qps;
    }

    return {
      endpoints: this.buckets.size,
      totalRequests,
      avgQps: this.buckets.size > 0 ? totalQps / this.buckets.size : 0
    };
  }

  /**
   * Clear all metrics
   */
  clear(): void {
    this.requestHistory.clear();
    this.buckets.clear();
    void this.log?.info?.('Performance metrics cleared');
  }
}

/**
 * Create a performance metrics collector
 * @param {{logger?: ModuleLogger, maxHistorySize?: number, bucketSize?: number}} options
 * @returns {PerformanceMetricsCollector}
 */
export function createPerformanceMetricsCollector(options = {}): PerformanceMetricsCollector {
  return new PerformanceMetricsCollector(options);
}

/**
 * Middleware for recording HTTP requests
 * @param {PerformanceMetricsCollector} collector
 * @returns {Function}
 */
export function createRequestRecordingMiddleware(collector: PerformanceMetricsCollector) {
  return (req: any, res: any, next: any) => {
    const startTime = Date.now();

    // Record response
    res.on('finish', () => {
      const duration = Date.now() - startTime;
      const success = res.statusCode < 400;

      collector.recordRequest(
        req.path || req.url,
        req.method,
        duration,
        success
      );
    });

    next();
  };
}
