// @ts-nocheck
/**
 * CPU Metrics Collector
 *
 * Collects CPU usage metrics including overall usage, load average,
 * and per-core usage information.
 */

import type { MetricsCollector, CPUMetricData, MetricData } from '../types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';
import { cpus, freemem, totalmem } from 'node:os';

/**
 * CPUCollector - Collects CPU usage metrics
 */
export class CPUCollector implements MetricsCollector {
  readonly name = 'cpu';
  readonly interval = 5000; // 5 seconds

  /** @type {ModuleLogger} */
  private log;

  /** @type {Array<{user: number, nice: number, sys: number, idle: number, irq: number}>} */
  private previousCpuTimes = [];

  /** @type {number} */
  private previousCpuTotal = 0;

  /**
   * @param {{logger?: ModuleLogger}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    // Initialize previous CPU times
    this.previousCpuTimes = cpus().map(cpu => cpu.times);
    this.previousCpuTotal = this._calculateTotalCpuTime(this.previousCpuTimes);
  }

  /**
   * Collect CPU metrics
   * @returns {Promise<MetricData[]>}
   */
  async collect(): Promise<MetricData[]> {
    try {
      const now = new Date().toISOString();
      const cpuData = await this._collectCPUMetrics(now);
      return [cpuData];
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('CPU metrics collection failed', { error: message });
      return [];
    }
  }

  /**
   * Collect CPU metrics data
   * @param {string} timestamp
   * @returns {Promise<CPUMetricData>}
   * @private
   */
  async _collectCPUMetrics(timestamp: string): Promise<CPUMetricData> {
    const osCpus = cpus();
    const coreCount = osCpus.length;

    // Calculate CPU usage
    const usage = this._calculateCPUUsage(osCpus);
    const loadAverage = this._getLoadAverage();
    const processUsage = this._calculateProcessCPUUsage();
    const cores = this._getPerCoreUsage(osCpus);

    return {
      type: 'cpu',
      timestamp,
      usage,
      loadAverage,
      processUsage,
      coreCount,
      cores
    };
  }

  /**
   * Calculate overall CPU usage
   * @param {import('node:os').CpuInfo[]} osCpus
   * @returns {number}
   * @private
   */
  _calculateCPUUsage(osCpus: import('node:os').CpuInfo[]): number {
    const currentCpuTimes = osCpus.map(cpu => cpu.times);
    const currentCpuTotal = this._calculateTotalCpuTime(currentCpuTimes);

    const totalDiff = currentCpuTotal - this.previousCpuTotal;
    const idleDiff = this._calculateIdleTime(currentCpuTimes) - this._calculateIdleTime(this.previousCpuTimes);

    // Update previous values
    this.previousCpuTimes = currentCpuTimes;
    this.previousCpuTotal = currentCpuTotal;

    if (totalDiff === 0) {
      return 0;
    }

    const usage = ((totalDiff - idleDiff) / totalDiff) * 100;
    return Math.min(100, Math.max(0, usage));
  }

  /**
   * Calculate total CPU time across all cores
   * @param {Array<{user: number, nice: number, sys: number, idle: number, irq: number}>} cpuTimes
   * @returns {number}
   * @private
   */
  _calculateTotalCpuTime(cpuTimes: Array<{ user: number; nice: number; sys: number; idle: number; irq: number }>): number {
    return cpuTimes.reduce((total, cpu) => {
      return total + cpu.user + cpu.nice + cpu.sys + cpu.idle + cpu.irq;
    }, 0);
  }

  /**
   * Calculate idle time across all cores
   * @param {Array<{user: number, nice: number, sys: number, idle: number, irq: number}>} cpuTimes
   * @returns {number}
   * @private
   */
  _calculateIdleTime(cpuTimes: Array<{ user: number; nice: number; sys: number; idle: number; irq: number }>): number {
    return cpuTimes.reduce((total, cpu) => total + cpu.idle, 0);
  }

  /**
   * Get load average
   * @returns {{'1min': number, '5min': number, '15min': number}}
   * @private
   */
  _getLoadAverage(): { '1min': number; '5min': number; '15min': number } {
    const loadAvg = require('node:os').loadavg();
    return {
      '1min': loadAvg[0],
      '5min': loadAvg[1],
      '15min': loadAvg[2]
    };
  }

  /**
   * Calculate current process CPU usage
   * @returns {number}
   * @private
   */
  _calculateProcessCPUUsage(): number {
    const usage = process.cpuUsage();
    const total = usage.user + usage.system;
    // Convert to percentage (microseconds to seconds, then scale)
    return Math.min(100, (total / 1000000) * 100);
  }

  /**
   * Get per-core CPU usage
   * @param {import('node:os').CpuInfo[]} osCpus
   * @returns {Array<{core: number, usage: number}>}
   * @private
   */
  _getPerCoreUsage(osCpus: import('node:os').CpuInfo[]): Array<{ core: number; usage: number }> {
    return osCpus.map((cpu, index) => {
      const total = cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
      const idle = cpu.times.idle;
      const usage = total > 0 ? ((total - idle) / total) * 100 : 0;
      return {
        core: index,
        usage: Math.min(100, Math.max(0, usage))
      };
    });
  }
}
