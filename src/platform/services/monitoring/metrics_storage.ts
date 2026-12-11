// @ts-nocheck
/**
 * Metrics Storage Implementation
 *
 * Provides in-memory storage for metrics with optional persistence.
 */

import type { MetricsStorage, MetricData, MetricType } from './types.js';
import type { ModuleLogger } from '../utils/logger/logger.js';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';

/**
 * InMemoryMetricsStorage - Stores metrics in memory with optional file persistence
 */
export class InMemoryMetricsStorage implements MetricsStorage {
  /** @type {Map<string, MetricData[]>} */
  private storage = new Map<string, MetricData[]>();

  /** @type {Map<MetricType, number>} */
  private maxSizes = new Map<MetricType, number>();

  /** @type {ModuleLogger} */
  private log;

  /** @type {string | null} */
  private dataDir;

  /**
   * @param {{logger?: ModuleLogger, dataDir?: string, maxHistorySize?: number}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.dataDir = options.dataDir || null;
    const maxHistorySize = options.maxHistorySize || 1000;

    // Set default max size for all metric types
    const types: MetricType[] = ['cpu', 'memory', 'disk', 'network'];
    for (const type of types) {
      this.maxSizes.set(type, maxHistorySize);
    }
  }

  /**
   * Save metrics to storage
   * @param {MetricData[]} metrics
   * @returns {Promise<void>}
   */
  async save(metrics: MetricData[]): Promise<void> {
    for (const metric of metrics) {
      const type = metric.type;
      const key = `metrics_${type}`;

      if (!this.storage.has(key)) {
        this.storage.set(key, []);
      }

      const data = this.storage.get(key)!;
      data.push(metric);

      // Enforce max size limit
      const maxSize = this.maxSizes.get(type) || 1000;
      if (data.length > maxSize) {
        data.splice(0, data.length - maxSize);
      }
    }

    // Persist to disk if dataDir is set
    if (this.dataDir) {
      await this._persist();
    }
  }

  /**
   * Query metrics by type and time range
   * @param {MetricType} type
   * @param {Date} startTime
   * @param {Date} endTime
   * @returns {Promise<MetricData[]>}
   */
  async query(type: MetricType, startTime: Date, endTime: Date): Promise<MetricData[]> {
    const key = `metrics_${type}`;
    const data = this.storage.get(key) || [];

    return data.filter(metric => {
      const timestamp = new Date(metric.timestamp);
      return timestamp >= startTime && timestamp <= endTime;
    });
  }

  /**
   * Get latest metrics by type
   * @param {MetricType} type
   * @param {number} count
   * @returns {Promise<MetricData[]>}
   */
  async getLatest(type: MetricType, count = 10): Promise<MetricData[]> {
    const key = `metrics_${type}`;
    const data = this.storage.get(key) || [];

    return data.slice(-count);
  }

  /**
   * Persist metrics to disk
   * @returns {Promise<void>}
   * @private
   */
  async _persist(): Promise<void> {
    if (!this.dataDir) {
      return;
    }

    try {
      await mkdir(this.dataDir, { recursive: true });

      for (const [key, data] of this.storage) {
        const filePath = path.join(this.dataDir, `${key}.json`);
        await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
      }

      void this.log?.debug?.('Metrics persisted to disk', { dataDir: this.dataDir });
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('Failed to persist metrics', { error: message });
    }
  }

  /**
   * Load metrics from disk
   * @returns {Promise<void>}
   */
  async load(): Promise<void> {
    if (!this.dataDir) {
      return;
    }

    try {
      const types: MetricType[] = ['cpu', 'memory', 'disk', 'network'];

      for (const type of types) {
        const key = `metrics_${type}`;
        const filePath = path.join(this.dataDir, `${key}.json`);

        try {
          const content = await readFile(filePath, 'utf8');
          const data = JSON.parse(content);
          this.storage.set(key, data);
        } catch (err) {
          // File doesn't exist or is invalid, skip
          if (err && typeof err === 'object' && 'code' in err && err.code !== 'ENOENT') {
            void this.log?.warn?.('Failed to load metrics file', { filePath });
          }
        }
      }

      void this.log?.info?.('Metrics loaded from disk', { dataDir: this.dataDir });
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('Failed to load metrics', { error: message });
    }
  }

  /**
   * Clear all metrics
   * @returns {Promise<void>}
   */
  async clear(): Promise<void> {
    this.storage.clear();

    if (this.dataDir) {
      try {
        const types: MetricType[] = ['cpu', 'memory', 'disk', 'network'];

        for (const type of types) {
          const key = `metrics_${type}`;
          const filePath = path.join(this.dataDir, `${key}.json`);

          try {
            await unlink(filePath);
          } catch {
            // Ignore errors
          }
        }
      } catch {
        // Ignore errors
      }
    }
  }

  /**
   * Get storage statistics
   * @returns {{totalMetrics: number, metricsByType: Record<MetricType, number>}}
   */
  getStats(): { totalMetrics: number; metricsByType: Record<string, number> } {
    const metricsByType: Record<string, number> = {};
    let totalMetrics = 0;

    const types: MetricType[] = ['cpu', 'memory', 'disk', 'network'];

    for (const type of types) {
      const key = `metrics_${type}`;
      const data = this.storage.get(key) || [];
      metricsByType[type] = data.length;
      totalMetrics += data.length;
    }

    return { totalMetrics, metricsByType };
  }
}
