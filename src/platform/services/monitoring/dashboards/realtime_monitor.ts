/**
 * Real-time Monitoring Service
 *
 * Provides real-time metrics streaming and live dashboard updates.
 */

import type { ModuleLogger } from '../../../utils/logger/logger.js';
import type { MetricData } from '../types.js';
import { EventEmitter } from 'events';

/**
 * Real-time metric update
 */
export interface RealtimeMetric {
  type: string;
  timestamp: string;
  data: MetricData;
}

/**
 * Metric subscriber
 */
export interface MetricSubscriber {
  id: string;
  filter?: (metric: MetricData) => boolean;
  callback: (metric: RealtimeMetric) => void | Promise<void>;
}

/**
 * Real-time monitoring configuration
 */
export interface RealtimeMonitorConfig {
  bufferSize?: number;
  logger?: ModuleLogger;
}

/**
 * Real-time monitoring service
 */
export class RealtimeMonitor extends EventEmitter {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, MetricSubscriber>} */
  private subscribers = new Map<string, MetricSubscriber>();

  /** @type {Map<string, RealtimeMetric[]>} */
  private metricBuffers = new Map<string, RealtimeMetric[]>();

  /** @type {number} */
  private bufferSize: number;

  /** @type {boolean} */
  private running = false;

  /**
   * @param {RealtimeMonitorConfig} config
   */
  constructor(config: RealtimeMonitorConfig = {}) {
    super();
    this.log = config.logger || console;
    this.bufferSize = config.bufferSize || 1000;

    void this.log?.info?.('RealtimeMonitor initialized', {
      bufferSize: this.bufferSize
    });
  }

  /**
   * Start real-time monitoring
   */
  start(): void {
    if (this.running) {
      return;
    }

    this.running = true;
    void this.log?.info?.('RealtimeMonitor started');

    this.emit('started');
  }

  /**
   * Stop real-time monitoring
   */
  stop(): void {
    if (!this.running) {
      return;
    }

    this.running = false;
    void this.log?.info?.('RealtimeMonitor stopped');

    this.emit('stopped');
  }

  /**
   * Push a metric to all subscribers
   * @param {MetricData} metric
   */
  async pushMetric(metric: MetricData): Promise<void> {
    if (!this.running) {
      return;
    }

    const realtimeMetric: RealtimeMetric = {
      type: metric.type,
      timestamp: metric.timestamp,
      data: metric
    };

    // Store in buffer
    if (!this.metricBuffers.has(metric.type)) {
      this.metricBuffers.set(metric.type, []);
    }

    const buffer = this.metricBuffers.get(metric.type)!;
    buffer.push(realtimeMetric);

    if (buffer.length > this.bufferSize) {
      buffer.shift();
    }

    // Notify subscribers
    for (const subscriber of this.subscribers.values()) {
      if (subscriber.filter && !subscriber.filter(metric)) {
        continue;
      }

      try {
        await subscriber.callback(realtimeMetric);
      } catch (err) {
        void this.log?.error?.('Subscriber callback failed', {
          subscriberId: subscriber.id,
          error: err
        });
      }
    }

    // Emit event
    this.emit('metric', realtimeMetric);
  }

  /**
   * Subscribe to metrics
   * @param {string} id
   * @param {(metric: RealtimeMetric) => void | Promise<void>} callback
   * @param {(metric: MetricData) => boolean} filter
   * @returns {() => void}
   */
  subscribe(
    id: string,
    callback: (metric: RealtimeMetric) => void | Promise<void>,
    filter?: (metric: MetricData) => boolean
  ): () => void {
    const subscriber: MetricSubscriber = {
      id,
      callback,
      filter
    };

    this.subscribers.set(id, subscriber);
    void this.log?.info?.('Subscriber added', { id, hasFilter: !!filter });

    // Return unsubscribe function
    return () => {
      this.subscribers.delete(id);
      void this.log?.info?.('Subscriber removed', { id });
    };
  }

  /**
   * Unsubscribe from metrics
   * @param {string} id
   */
  unsubscribe(id: string): void {
    this.subscribers.delete(id);
    void this.log?.info?.('Subscriber removed', { id });
  }

  /**
   * Get recent metrics from buffer
   * @param {string} type
   * @param {number} count
   * @returns {RealtimeMetric[]}
   */
  getRecentMetrics(type: string, count: number = 100): RealtimeMetric[] {
    const buffer = this.metricBuffers.get(type);
    if (!buffer) {
      return [];
    }

    return buffer.slice(-count);
  }

  /**
   * Get all recent metrics
   * @param {number} count
   * @returns {Map<string, RealtimeMetric[]>}
   */
  getAllRecentMetrics(count: number = 100): Map<string, RealtimeMetric[]> {
    const result = new Map<string, RealtimeMetric[]>();

    for (const [type, buffer] of this.metricBuffers.entries()) {
      result.set(type, buffer.slice(-count));
    }

    return result;
  }

  /**
   * Get statistics
   * @returns {{running: boolean, subscriberCount: number, bufferedMetrics: number}}
   */
  getStats(): { running: boolean; subscriberCount: number; bufferedMetrics: number } {
    let bufferedMetrics = 0;
    for (const buffer of this.metricBuffers.values()) {
      bufferedMetrics += buffer.length;
    }

    return {
      running: this.running,
      subscriberCount: this.subscribers.size,
      bufferedMetrics
    };
  }

  /**
   * Clear metric buffers
   */
  clearBuffers(): void {
    this.metricBuffers.clear();
    void this.log?.info?.('Metric buffers cleared');
  }

  /**
   * Get subscriber count
   * @returns {number}
   */
  getSubscriberCount(): number {
    return this.subscribers.size;
  }

  /**
   * Check if running
   * @returns {boolean}
   */
  isRunning(): boolean {
    return this.running;
  }
}

/**
 * Create a real-time monitor
 * @param {RealtimeMonitorConfig} config
 * @returns {RealtimeMonitor}
 */
export function createRealtimeMonitor(config: RealtimeMonitorConfig = {}): RealtimeMonitor {
  return new RealtimeMonitor(config);
}

/**
 * Create a WebSocket-compatible metric stream
 * @param {RealtimeMonitor} monitor
 * @returns {AsyncGenerator<RealtimeMetric>}
 */
export async function* createMetricStream(monitor: RealtimeMonitor): AsyncGenerator<RealtimeMetric> {
  const queue: RealtimeMetric[] = [];
  let resolve: (() => void) | null = null;

  const unsubscribe = monitor.subscribe('stream', (metric) => {
    queue.push(metric);
    if (resolve) {
      resolve();
      resolve = null;
    }
  });

  try {
    while (monitor.isRunning()) {
      if (queue.length > 0) {
        yield queue.shift()!;
      } else {
        await new Promise<void>(r => {
          resolve = r;
        });
      }
    }
  } finally {
    unsubscribe();
  }
}
