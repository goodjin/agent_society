// @ts-nocheck
/**
 * Disk Metrics Collector
 *
 * Collects disk usage metrics including disk space, I/O statistics,
 * and provides prediction capabilities.
 */

import type { MetricsCollector, DiskMetricData, MetricData } from '../types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';
import { promisify } from 'node:util';
import { exec } from 'node:child_process';
import path from 'node:path';

const execAsync = promisify(exec);

/**
 * DiskCollector - Collects disk usage metrics
 */
export class DiskCollector implements MetricsCollector {
  readonly name = 'disk';
  readonly interval = 10000; // 10 seconds

  /** @type {ModuleLogger} */
  private log;

  /** @type {string} */
  private watchPath;

  /** @type {Array<{timestamp: string, usage: number}>} */
  private history = [];

  /** @type {number} */
  private maxHistorySize = 100;

  /** @type {{readBytes: number, writeBytes: number, timestamp: string} | null} */
  private previousIOStats = null;

  /**
   * @param {{logger?: ModuleLogger, watchPath?: string}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.watchPath = options.watchPath || process.cwd();
  }

  /**
   * Collect disk metrics
   * @returns {Promise<MetricData[]>}
   */
  async collect(): Promise<MetricData[]> {
    try {
      const now = new Date().toISOString();
      const diskData = await this._collectDiskMetrics(now);
      this._addToHistory(diskData);
      return [diskData];
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('Disk metrics collection failed', { error: message });
      return [];
    }
  }

  /**
   * Collect disk metrics data
   * @param {string} timestamp
   * @returns {Promise<DiskMetricData>}
   * @private
   */
  async _collectDiskMetrics(timestamp: string): Promise<DiskMetricData> {
    const spaceInfo = await this._getDiskSpace();
    const io = await this._getDiskIOStats();

    return {
      type: 'disk',
      timestamp,
      path: this.watchPath,
      ...spaceInfo,
      io
    };
  }

  /**
   * Get disk space information
   * @returns {Promise<{total: number, used: number, free: number, usage: number}>}
   * @private
   */
  async _getDiskSpace(): Promise<{ total: number; used: number; free: number; usage: number }> {
    try {
      // Use df command to get disk space information with timeout
      const platform = process.platform;

      if (platform === 'win32') {
        // Windows: use wmic or PowerShell with timeout
        const { stdout } = await execAsync(
          `powershell -Command "Get-PSDrive ${this.watchPath.charAt(0)} | Select-Object Used,Free | ConvertTo-Json"`,
          { timeout: 2000 }
        );
        const info = JSON.parse(stdout);
        const used = parseInt(info.Used) || 0;
        const free = parseInt(info.Free) || 0;
        const total = used + free;
        return {
          total,
          used,
          free,
          usage: total > 0 ? (used / total) * 100 : 0
        };
      } else {
        // Unix-like systems: use df command with timeout
        const { stdout } = await execAsync(`df -k "${this.watchPath}"`, { timeout: 2000 });
        const lines = stdout.trim().split('\n');

        if (lines.length < 2) {
          throw new Error('Invalid df output');
        }

        // Skip header, parse data line
        const parts = lines[1].split(/\s+/);
        const total = parseInt(parts[1]) * 1024; // KB to bytes
        const used = parseInt(parts[2]) * 1024;
        const free = parseInt(parts[3]) * 1024;

        return {
          total,
          used,
          free,
          usage: (used / total) * 100
        };
      }
    } catch (err) {
      void this.log?.warn?.('Failed to get disk space, using fallback', {
        error: err && typeof err === 'object' && 'message' in err ? err.message : String(err)
      });
      // Fallback: return zeros
      return {
        total: 0,
        used: 0,
        free: 0,
        usage: 0
      };
    }
  }

  /**
   * Get disk I/O statistics
   * @returns {Promise<{readBytes: number, writeBytes: number, readCount: number, writeCount: number}>}
   * @private
   */
  async _getDiskIOStats(): Promise<{
    readBytes: number;
    writeBytes: number;
    readCount: number;
    writeCount: number;
  }> {
    try {
      const platform = process.platform;

      if (platform === 'linux') {
        // Linux: read from /proc/diskstats with timeout
        const { stdout } = await execAsync('cat /proc/diskstats | head -1', { timeout: 1000 });
        const parts = stdout.trim().split(/\s+/);

        const readSectors = parseInt(parts[5]) || 0;
        const writeSectors = parseInt(parts[9]) || 0;
        const readCount = parseInt(parts[3]) || 0;
        const writeCount = parseInt(parts[7]) || 0;

        // Convert sectors to bytes (assuming 512-byte sectors)
        return {
          readBytes: readSectors * 512,
          writeBytes: writeSectors * 512,
          readCount,
          writeCount
        };
      } else if (platform === 'darwin') {
        // macOS: use iostat with timeout
        const { stdout } = await execAsync('iostat -d -c 2 disk0 | tail -1', { timeout: 2000 });
        const parts = stdout.trim().split(/\s+/);

        return {
          readBytes: parseInt(parts[0]) || 0,
          writeBytes: parseInt(parts[1]) || 0,
          readCount: 0,
          writeCount: 0
        };
      } else {
        // Windows or other: return zeros immediately
        return {
          readBytes: 0,
          writeBytes: 0,
          readCount: 0,
          writeCount: 0
        };
      }
    } catch (err) {
      // Return zeros if I/O stats not available or timeout
      return {
        readBytes: 0,
        writeBytes: 0,
        readCount: 0,
        writeCount: 0
      };
    }
  }

  /**
   * Add metrics to history
   * @param {DiskMetricData} data
   * @private
   */
  _addToHistory(data: DiskMetricData): void {
    this.history.push({
      timestamp: data.timestamp,
      usage: data.usage
    });

    // Keep only the last N entries
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }
  }

  /**
   * Predict when disk will be full based on historical data
   * @returns {{daysUntilFull: number | null, confidence: 'low' | 'medium' | 'high'}}
   */
  predictDiskUsage(): {
    daysUntilFull: number | null;
    confidence: 'low' | 'medium' | 'high';
  } {
    if (this.history.length < 10) {
      return { daysUntilFull: null, confidence: 'low' };
    }

    // Calculate growth rate
    const recent = this.history.slice(-10);
    const growthRates = [];

    for (let i = 1; i < recent.length; i++) {
      const rate = recent[i].usage - recent[i - 1].usage;
      growthRates.push(rate);
    }

    const avgGrowthRate = growthRates.reduce((sum, rate) => sum + rate, 0) / growthRates.length;

    if (avgGrowthRate <= 0) {
      // Disk usage is stable or decreasing
      return { daysUntilFull: null, confidence: 'high' };
    }

    const currentUsage = recent[recent.length - 1].usage;
    const remaining = 100 - currentUsage;
    const intervalsUntilFull = remaining / avgGrowthRate;

    // Convert intervals to days (assuming collection every 10 seconds)
    const daysUntilFull = (intervalsUntilFull * 10) / (24 * 60 * 60 * 1000);

    // Determine confidence based on variance
    const variance = growthRates.reduce((sum, rate) => sum + Math.pow(rate - avgGrowthRate, 2), 0) / growthRates.length;
    const stdDev = Math.sqrt(variance);
    const coefficientOfVariation = stdDev / avgGrowthRate;

    let confidence: 'low' | 'medium' | 'high' = 'low';
    if (coefficientOfVariation < 0.3) {
      confidence = 'high';
    } else if (coefficientOfVariation < 0.7) {
      confidence = 'medium';
    }

    return { daysUntilFull, confidence };
  }

  /**
   * Check if disk alert should be triggered
   * @param {number} warningThreshold
   * @param {number} criticalThreshold
   * @returns {{alert: boolean, severity: 'warning' | 'critical' | null, message: string}}
   */
  checkDiskAlert(
    warningThreshold = 80,
    criticalThreshold = 90
  ): {
    alert: boolean;
    severity: 'warning' | 'critical' | null;
    message: string;
  } {
    if (this.history.length === 0) {
      return { alert: false, severity: null, message: '' };
    }

    const currentUsage = this.history[this.history.length - 1].usage;

    if (currentUsage >= criticalThreshold) {
      return {
        alert: true,
        severity: 'critical',
        message: `Disk usage critical: ${currentUsage.toFixed(1)}%`
      };
    }

    if (currentUsage >= warningThreshold) {
      return {
        alert: true,
        severity: 'warning',
        message: `Disk usage high: ${currentUsage.toFixed(1)}%`
      };
    }

    return { alert: false, severity: null, message: '' };
  }
}
