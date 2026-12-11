// @ts-nocheck
/**
 * Resource Monitor Service
 *
 * Main service for monitoring system resources including CPU, memory,
 * disk, and network usage. Collects metrics, stores history, and
 * generates alerts.
 */

import type { MetricsCollector, MetricData, MetricType, Alert, AlertCallback } from './types.js';
import type { MetricsStorage } from './metrics_storage.js';
import type { ModuleLogger } from '../utils/logger/logger.js';
import { CPUCollector } from './collectors/cpu_collector.js';
import { MemoryCollector } from './collectors/memory_collector.js';
import { DiskCollector } from './collectors/disk_collector.js';
import { NetworkCollector } from './collectors/network_collector.js';
import { InMemoryMetricsStorage } from './metrics_storage.js';

/**
 * ResourceMonitor - Main monitoring service
 */
export class ResourceMonitor {
  /** @type {ModuleLogger} */
  private log;

  /** @type {MetricsStorage} */
  private storage;

  /** @type {MetricsCollector[]} */
  private collectors: MetricsCollector[] = [];

  /** @type {Map<string, NodeJS.Timeout>} */
  private intervals = new Map<string, NodeJS.Timeout>();

  /** @type {boolean} */
  private started = false;

  /** @type {Map<MetricType, AlertCallback[]>} */
  private alertCallbacks = new Map<MetricType, AlertCallback[]>();

  /** @type {Map<MetricType, {warning: number, critical: number}>} */
  private thresholds = new Map<MetricType, { warning: number; critical: number }>();

  /**
   * @param {{logger?: ModuleLogger, storage?: MetricsStorage, dataDir?: string, collectors?: MetricsCollector[]}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.storage = options.storage || new InMemoryMetricsStorage({ logger: this.log, dataDir: options.dataDir });

    // Initialize collectors
    if (options.collectors && options.collectors.length > 0) {
      this.collectors = options.collectors;
    } else {
      this.collectors = [
        new CPUCollector({ logger: this.log }),
        new MemoryCollector({ logger: this.log }),
        new DiskCollector({ logger: this.log }),
        new NetworkCollector({ logger: this.log })
      ];
    }

    // Set default thresholds
    this._setDefaultThresholds();
  }

  /**
   * Initialize the monitor
   * @returns {Promise<void>}
   */
  async initialize(): Promise<void> {
    if (this.started) {
      return;
    }

    // Load existing metrics from storage
    if (this.storage && typeof this.storage.load === 'function') {
      await this.storage.load();
    }

    void this.log?.info?.('Resource Monitor initialized', {
      collectors: this.collectors.map(c => c.name).join(', ')
    });
  }

  /**
   * Start monitoring
   * @returns {Promise<void>}
   */
  async start(): Promise<void> {
    if (this.started) {
      void this.log?.warn?.('Resource Monitor already started');
      return;
    }

    await this.initialize();

    // Start each collector
    for (const collector of this.collectors) {
      const intervalId = setInterval(
        async () => {
          try {
            const metrics = await collector.collect();
            await this._handleMetrics(metrics);
          } catch (err) {
            const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
            void this.log?.error?.('Metric collection failed', {
              collector: collector.name,
              error: message
            });
          }
        },
        collector.interval
      );

      this.intervals.set(collector.name, intervalId);
    }

    this.started = true;
    void this.log?.info?.('Resource Monitor started', {
      collectors: this.collectors.length
    });
  }

  /**
   * Stop monitoring
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    if (!this.started) {
      return;
    }

    // Clear all intervals
    for (const [name, intervalId] of this.intervals) {
      clearInterval(intervalId);
      void this.log?.debug?.('Stopped collector', { collector: name });
    }

    this.intervals.clear();
    this.started = false;

    void this.log?.info?.('Resource Monitor stopped');
  }

  /**
   * Handle collected metrics
   * @param {MetricData[]} metrics
   * @returns {Promise<void>}
   * @private
   */
  async _handleMetrics(metrics: MetricData[]): Promise<void> {
    if (metrics.length === 0) {
      return;
    }

    // Store metrics
    if (this.storage) {
      await this.storage.save(metrics);
    }

    // Check thresholds and generate alerts
    for (const metric of metrics) {
      await this._checkThresholds(metric);
    }
  }

  /**
   * Check if metric exceeds thresholds and generate alerts
   * @param {MetricData} metric
   * @returns {Promise<void>}
   * @private
   */
  async _checkThresholds(metric: MetricData): Promise<void> {
    const threshold = this.thresholds.get(metric.type);
    if (!threshold) {
      return;
    }

    let currentValue = 0;
    let usageValue = 0;

    // Extract usage value based on metric type
    switch (metric.type) {
      case 'cpu':
        currentValue = (metric as any).usage || 0;
        break;
      case 'memory':
        currentValue = (metric as any).usage || 0;
        break;
      case 'disk':
        currentValue = (metric as any).usage || 0;
        break;
      case 'network':
        // Network metrics don't have a simple usage percentage
        return;
    }

    usageValue = currentValue;

    // Check if threshold exceeded
    if (usageValue >= threshold.critical) {
      await this._triggerAlert({
        id: `alert-${metric.type}-${Date.now()}`,
        type: metric.type,
        severity: 'critical',
        message: `${metric.type.toUpperCase()} usage critical: ${usageValue.toFixed(1)}%`,
        timestamp: new Date().toISOString(),
        data: metric,
        threshold: threshold.critical,
        currentValue: usageValue
      });
    } else if (usageValue >= threshold.warning) {
      await this._triggerAlert({
        id: `alert-${metric.type}-${Date.now()}`,
        type: metric.type,
        severity: 'warning',
        message: `${metric.type.toUpperCase()} usage high: ${usageValue.toFixed(1)}%`,
        timestamp: new Date().toISOString(),
        data: metric,
        threshold: threshold.warning,
        currentValue: usageValue
      });
    }
  }

  /**
   * Trigger alert
   * @param {Alert} alert
   * @returns {Promise<void>}
   * @private
   */
  async _triggerAlert(alert: Alert): Promise<void> {
    void this.log?.warn?.('Alert triggered', {
      type: alert.type,
      severity: alert.severity,
      message: alert.message,
      currentValue: alert.currentValue,
      threshold: alert.threshold
    });

    // Call registered callbacks
    const callbacks = this.alertCallbacks.get(alert.type) || [];
    for (const callback of callbacks) {
      try {
        await callback(alert);
      } catch (err) {
        const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log?.error?.('Alert callback failed', { error: message });
      }
    }
  }

  /**
   * Register alert callback
   * @param {MetricType} type
   * @param {AlertCallback} callback
   */
  onAlert(type: MetricType, callback: AlertCallback): void {
    if (!this.alertCallbacks.has(type)) {
      this.alertCallbacks.set(type, []);
    }
    this.alertCallbacks.get(type)!.push(callback);
  }

  /**
   * Set threshold for a metric type
   * @param {MetricType} type
   * @param {number} warning
   * @param {number} critical
   */
  setThreshold(type: MetricType, warning: number, critical: number): void {
    this.thresholds.set(type, { warning, critical });
    void this.log?.info?.('Threshold updated', { type, warning, critical });
  }

  /**
   * Get latest metrics for a type
   * @param {MetricType} type
   * @param {number} count
   * @returns {Promise<MetricData[]>}
   */
  async getLatestMetrics(type: MetricType, count = 10): Promise<MetricData[]> {
    if (!this.storage) {
      return [];
    }
    return this.storage.getLatest(type, count);
  }

  /**
   * Query metrics by time range
   * @param {MetricType} type
   * @param {Date} startTime
   * @param {Date} endTime
   * @returns {Promise<MetricData[]>}
   */
  async queryMetrics(type: MetricType, startTime: Date, endTime: Date): Promise<MetricData[]> {
    if (!this.storage) {
      return [];
    }
    return this.storage.query(type, startTime, endTime);
  }

  /**
   * Get monitoring statistics
   * @returns {{started: boolean, collectors: string[], stats: any}}
   */
  getStats(): { started: boolean; collectors: string[]; stats: any } {
    return {
      started: this.started,
      collectors: this.collectors.map(c => c.name),
      stats: this.storage ? this.storage.getStats() : null
    };
  }

  /**
   * Set default thresholds
   * @private
   */
  _setDefaultThresholds(): void {
    this.thresholds.set('cpu', { warning: 70, critical: 90 });
    this.thresholds.set('memory', { warning: 80, critical: 90 });
    this.thresholds.set('disk', { warning: 80, critical: 90 });
    this.thresholds.set('network', { warning: 1000000, critical: 5000000 }); // Bytes/sec
  }

  /**
   * Close the monitor and cleanup resources
   * @returns {Promise<void>}
   */
  async close(): Promise<void> {
    await this.stop();

    // Clear callbacks
    this.alertCallbacks.clear();

    void this.log?.info?.('Resource Monitor closed');
  }
}
