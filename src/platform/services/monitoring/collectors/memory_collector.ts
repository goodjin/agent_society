// @ts-nocheck
/**
 * Memory Metrics Collector
 *
 * Collects memory usage metrics including system memory, heap memory,
 * and swap memory usage information.
 */

import type { MetricsCollector, MemoryMetricData, MetricData } from '../types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';
import { totalmem, freemem } from 'node:os';

/**
 * MemoryCollector - Collects memory usage metrics
 */
export class MemoryCollector implements MetricsCollector {
  readonly name = 'memory';
  readonly interval = 5000; // 5 seconds

  /** @type {ModuleLogger} */
  private log;

  /** @type {Array<{timestamp: string, used: number}>} */
  private history = [];

  /** @type {number} */
  private maxHistorySize = 100;

  /**
   * @param {{logger?: ModuleLogger}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
  }

  /**
   * Collect memory metrics
   * @returns {Promise<MetricData[]>}
   */
  async collect(): Promise<MetricData[]> {
    try {
      const now = new Date().toISOString();
      const memoryData = await this._collectMemoryMetrics(now);
      this._addToHistory(memoryData);
      return [memoryData];
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('Memory metrics collection failed', { error: message });
      return [];
    }
  }

  /**
   * Collect memory metrics data
   * @param {string} timestamp
   * @returns {Promise<MemoryMetricData>}
   * @private
   */
  async _collectMemoryMetrics(timestamp: string): Promise<MemoryMetricData> {
    const total = totalmem();
    const free = freemem();
    const used = total - free;
    const usage = (used / total) * 100;

    const heap = this._getHeapMemory();
    const swap = await this._getSwapMemory();

    return {
      type: 'memory',
      timestamp,
      total,
      used,
      free,
      usage,
      heap,
      swap
    };
  }

  /**
   * Get heap memory information
   * @returns {{total: number, used: number, limit: number}}
   * @private
   */
  _getHeapMemory(): { total: number; used: number; limit: number } {
    const usage = process.memoryUsage();
    return {
      total: usage.heapTotal,
      used: usage.heapUsed,
      limit: usage.heapTotal * 2 // Approximate limit
    };
  }

  /**
   * Get swap memory information
   * @returns {Promise<{total: number, used: number, free: number}>}
   * @private
   */
  async _getSwapMemory(): Promise<{ total: number; used: number; free: number }> {
    try {
      // On most systems, swap info is not directly available via Node.js
      // We'll return zeros for now, but this could be enhanced with platform-specific code
      return {
        total: 0,
        used: 0,
        free: 0
      };
    } catch {
      return {
        total: 0,
        used: 0,
        free: 0
      };
    }
  }

  /**
   * Add metrics to history
   * @param {MemoryMetricData} data
   * @private
   */
  _addToHistory(data: MemoryMetricData): void {
    this.history.push({
      timestamp: data.timestamp,
      used: data.used
    });

    // Keep only the last N entries
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }
  }

  /**
   * Detect potential memory leak
   * @returns {boolean}
   */
  detectMemoryLeak(): boolean {
    if (this.history.length < 10) {
      return false;
    }

    // Check if memory usage has been consistently increasing
    const recent = this.history.slice(-10);
    let increasingCount = 0;

    for (let i = 1; i < recent.length; i++) {
      if (recent[i].used > recent[i - 1].used) {
        increasingCount++;
      }
    }

    // If memory increased in more than 70% of samples, potential leak
    return increasingCount > 7;
  }

  /**
   * Generate memory analysis report
   * @returns {{averageUsage: number, peakUsage: number, trend: 'stable' | 'increasing' | 'decreasing', potentialLeak: boolean}}
   */
  generateAnalysisReport(): {
    averageUsage: number;
    peakUsage: number;
    trend: 'stable' | 'increasing' | 'decreasing';
    potentialLeak: boolean;
  } {
    if (this.history.length === 0) {
      return {
        averageUsage: 0,
        peakUsage: 0,
        trend: 'stable',
        potentialLeak: false
      };
    }

    const total = this.history.reduce((sum, entry) => sum + entry.used, 0);
    const averageUsage = total / this.history.length;
    const peakUsage = Math.max(...this.history.map(entry => entry.used));

    // Determine trend
    const recent = this.history.slice(-5);
    const older = this.history.slice(0, Math.min(5, this.history.length - 5));

    let trend: 'stable' | 'increasing' | 'decreasing' = 'stable';

    if (recent.length > 0 && older.length > 0) {
      const recentAvg = recent.reduce((sum, entry) => sum + entry.used, 0) / recent.length;
      const olderAvg = older.reduce((sum, entry) => sum + entry.used, 0) / older.length;

      if (recentAvg > olderAvg * 1.1) {
        trend = 'increasing';
      } else if (recentAvg < olderAvg * 0.9) {
        trend = 'decreasing';
      }
    }

    return {
      averageUsage,
      peakUsage,
      trend,
      potentialLeak: this.detectMemoryLeak()
    };
  }
}
