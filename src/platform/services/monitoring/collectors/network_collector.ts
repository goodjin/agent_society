// @ts-nocheck
/**
 * Network Metrics Collector
 *
 * Collects network metrics including traffic statistics, connection counts,
 * and latency measurements.
 */

import type { MetricsCollector, NetworkMetricData, MetricData } from '../types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';
import { promisify } from 'node:util';
import { exec } from 'node:child_process';
import { networkInterfaces } from 'node:os';

const execAsync = promisify(exec);

/**
 * NetworkCollector - Collects network metrics
 */
export class NetworkCollector implements MetricsCollector {
  readonly name = 'network';
  readonly interval = 10000; // 10 seconds

  /** @type {ModuleLogger} */
  private log;

  /** @type {string} */
  private targetInterface;

  /** @type {Map<string, {rxBytes: number, txBytes: number, timestamp: string}>} */
  private previousStats = new Map();

  /**
   * @param {{logger?: ModuleLogger, interface?: string}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.targetInterface = options.interface || this._getDefaultInterface();
  }

  /**
   * Collect network metrics
   * @returns {Promise<MetricData[]>}
   */
  async collect(): Promise<MetricData[]> {
    try {
      const now = new Date().toISOString();
      const networkData = await this._collectNetworkMetrics(now);
      return [networkData];
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('Network metrics collection failed', { error: message });
      return [];
    }
  }

  /**
   * Collect network metrics data
   * @param {string} timestamp
   * @returns {Promise<NetworkMetricData>}
   * @private
   */
  async _collectNetworkMetrics(timestamp: string): Promise<NetworkMetricData> {
    const stats = await this._getNetworkStats();
    const connections = await this._getConnectionCount();
    const latency = await this._measureLatency();

    return {
      type: 'network',
      timestamp,
      interface: this.targetInterface,
      stats,
      connections,
      latency
    };
  }

  /**
   * Get default network interface
   * @returns {string}
   * @private
   */
  _getDefaultInterface(): string {
    const interfaces = networkInterfaces();

    // Prefer common interface names
    const preferredOrder = ['eth0', 'en0', 'wlan0', 'Wi-Fi'];

    for (const name of preferredOrder) {
      if (interfaces[name]) {
        return name;
      }
    }

    // Fall back to first available non-internal interface
    for (const [name, addrs] of Object.entries(interfaces)) {
      if (addrs && addrs.some(addr => !addr.internal)) {
        return name;
      }
    }

    return 'lo'; // Default to loopback
  }

  /**
   * Get network statistics
   * @returns {Promise<{rxBytes: number, txBytes: number, rxPackets: number, txPackets: number, rxErrors: number, txErrors: number}>}
   * @private
   */
  async _getNetworkStats(): Promise<{
    rxBytes: number;
    txBytes: number;
    rxPackets: number;
    txPackets: number;
    rxErrors: number;
    txErrors: number;
  }> {
    try {
      const platform = process.platform;

      if (platform === 'linux') {
        // Linux: read from /proc/net/dev with timeout
        const { stdout } = await execAsync('cat /proc/net/dev', { timeout: 1000 });
        const lines = stdout.trim().split('\n');

        for (const line of lines) {
          if (line.includes(this.targetInterface + ':')) {
            const parts = line.split(/\s+/);
            return {
              rxBytes: parseInt(parts[2]) || 0,
              rxPackets: parseInt(parts[3]) || 0,
              rxErrors: parseInt(parts[4]) || 0,
              txBytes: parseInt(parts[10]) || 0,
              txPackets: parseInt(parts[11]) || 0,
              txErrors: parseInt(parts[12]) || 0
            };
          }
        }
      } else if (platform === 'darwin') {
        // macOS: use netstat with timeout
        const { stdout } = await execAsync('netstat -b -I ' + this.targetInterface, { timeout: 2000 });
        const lines = stdout.trim().split('\n');

        if (lines.length > 1) {
          const parts = lines[1].split(/\s+/);
          return {
            rxBytes: parseInt(parts[7]) || 0,
            txBytes: parseInt(parts[10]) || 0,
            rxPackets: parseInt(parts[5]) || 0,
            txPackets: parseInt(parts[8]) || 0,
            rxErrors: parseInt(parts[6]) || 0,
            txErrors: parseInt(parts[9]) || 0
          };
        }
      } else if (platform === 'win32') {
        // Windows: use netstat with timeout
        const { stdout } = await execAsync('netstat -e', { timeout: 2000 });
        const lines = stdout.trim().split('\n');

        // Parse Windows netstat output
        for (let i = lines.length - 1; i >= 0; i--) {
          const line = lines[i];
          if (line.includes('Bytes')) {
            const parts = line.split(/\s+/);
            return {
              rxBytes: parseInt(parts[1]) || 0,
              txBytes: parseInt(parts[2]) || 0,
              rxPackets: 0,
              txPackets: 0,
              rxErrors: 0,
              txErrors: 0
            };
          }
        }
      }

      // Return zeros if not available
      return {
        rxBytes: 0,
        txBytes: 0,
        rxPackets: 0,
        txPackets: 0,
        rxErrors: 0,
        txErrors: 0
      };
    } catch (err) {
      // Return zeros on error or timeout
      return {
        rxBytes: 0,
        txBytes: 0,
        rxPackets: 0,
        txPackets: 0,
        rxErrors: 0,
        txErrors: 0
      };
    }
  }

  /**
   * Get connection count
   * @returns {Promise<{total: number, established: number, listening: number, timeWait: number}>}
   * @private
   */
  async _getConnectionCount(): Promise<{
    total: number;
    established: number;
    listening: number;
    timeWait: number;
  }> {
    try {
      const platform = process.platform;

      if (platform === 'win32') {
        // Windows with timeout
        const { stdout } = await execAsync('netstat -an | find /c "ESTABLISHED"', { timeout: 2000 });
        const established = parseInt(stdout.trim()) || 0;

        const listeningResult = await execAsync('netstat -an | find /c "LISTENING"', { timeout: 2000 });
        const listening = parseInt(listeningResult.stdout.trim()) || 0;

        return {
          total: established + listening,
          established,
          listening,
          timeWait: 0
        };
      } else {
        // Unix-like systems with timeout
        const { stdout } = await execAsync('netstat -an | grep -c ESTABLISHED', { timeout: 2000 });
        const established = parseInt(stdout.trim()) || 0;

        const listeningResult = await execAsync('netstat -an | grep -c LISTEN', { timeout: 2000 });
        const listening = parseInt(listeningResult.stdout.trim()) || 0;

        const timeWaitResult = await execAsync('netstat -an | grep -c TIME_WAIT', { timeout: 2000 });
        const timeWait = parseInt(timeWaitResult.stdout.trim()) || 0;

        return {
          total: established + listening + timeWait,
          established,
          listening,
          timeWait
        };
      }
    } catch {
      // Return zeros on error or timeout
      return {
        total: 0,
        established: 0,
        listening: 0,
        timeWait: 0
      };
    }
  }

  /**
   * Measure network latency
   * @returns {Promise<{min: number, max: number, avg: number} | null>}
   * @private
   */
  async _measureLatency(): Promise<{ min: number; max: number; avg: number } | null> {
    try {
      // Ping a reliable host (e.g., 8.8.8.8 - Google DNS) with timeout
      const { stdout } = await execAsync('ping -c 4 -n 8.8.8.8', { timeout: 5000 });

      // Parse ping output
      const lines = stdout.split('\n');
      const latencies: number[] = [];

      for (const line of lines) {
        const match = line.match(/time[<=](\d+\.?\d*)/);
        if (match) {
          latencies.push(parseFloat(match[1]));
        }
      }

      if (latencies.length === 0) {
        return null;
      }

      return {
        min: Math.min(...latencies),
        max: Math.max(...latencies),
        avg: latencies.reduce((sum, val) => sum + val, 0) / latencies.length
      };
    } catch {
      // Return null if ping fails or times out
      return null;
    }
  }

  /**
   * Calculate network throughput (bytes per second)
   * @param {NetworkMetricData} current
   * @param {NetworkMetricData} previous
   * @returns {{rxThroughput: number, txThroughput: number} | null}
   */
  calculateThroughput(
    current: NetworkMetricData,
    previous: NetworkMetricData
  ): { rxThroughput: number; txThroughput: number } | null {
    if (!current.stats || !previous.stats) {
      return null;
    }

    const currentTime = new Date(current.timestamp).getTime();
    const previousTime = new Date(previous.timestamp).getTime();
    const timeDiff = (currentTime - previousTime) / 1000; // Convert to seconds

    if (timeDiff <= 0) {
      return null;
    }

    const rxThroughput = (current.stats.rxBytes - previous.stats.rxBytes) / timeDiff;
    const txThroughput = (current.stats.txBytes - previous.stats.txBytes) / timeDiff;

    return {
      rxThroughput: Math.max(0, rxThroughput),
      txThroughput: Math.max(0, txThroughput)
    };
  }

  /**
   * Generate network analysis
   * @param {NetworkMetricData[]} history
   * @returns {{averageRxThroughput: number, averageTxThroughput: number, peakConnections: number, errorRate: number}}
   */
  generateNetworkAnalysis(history: NetworkMetricData[]): {
    averageRxThroughput: number;
    averageTxThroughput: number;
    peakConnections: number;
    errorRate: number;
  } {
    if (history.length < 2) {
      return {
        averageRxThroughput: 0,
        averageTxThroughput: 0,
        peakConnections: 0,
        errorRate: 0
      };
    }

    let totalRxThroughput = 0;
    let totalTxThroughput = 0;
    let peakConnections = 0;
    let totalErrors = 0;
    let totalPackets = 0;
    let throughputCount = 0;

    for (let i = 1; i < history.length; i++) {
      const throughput = this.calculateThroughput(history[i], history[i - 1]);
      if (throughput) {
        totalRxThroughput += throughput.rxThroughput;
        totalTxThroughput += throughput.txThroughput;
        throughputCount++;
      }

      if (history[i].connections) {
        peakConnections = Math.max(peakConnections, history[i].connections!.total);
      }

      if (history[i].stats) {
        totalErrors += history[i].stats!.rxErrors + history[i].stats!.txErrors;
        totalPackets += history[i].stats!.rxPackets + history[i].stats!.txPackets;
      }
    }

    return {
      averageRxThroughput: throughputCount > 0 ? totalRxThroughput / throughputCount : 0,
      averageTxThroughput: throughputCount > 0 ? totalTxThroughput / throughputCount : 0,
      peakConnections,
      errorRate: totalPackets > 0 ? (totalErrors / totalPackets) * 100 : 0
    };
  }
}
