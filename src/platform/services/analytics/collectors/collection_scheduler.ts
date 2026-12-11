/**
 * Collection Scheduler
 *
 * Manages multiple data collectors, coordinates their execution,
 * and routes collected data to the buffer system.
 */

import type { DataCollector, CollectedData, CollectionStats } from '../types.js';
import type { ModuleLogger } from '../../../../types/global.js';
import type { DataBuffer } from '../buffer/data_buffer.js';

/**
 * Scheduler configuration
 */
export interface SchedulerConfig {
  logger?: ModuleLogger | Console;
  maxConcurrentCollectors?: number;
  errorRetryDelay?: number;
}

/**
 * Collector entry with metadata
 */
interface CollectorEntry {
  collector: DataCollector;
  enabled: boolean;
  errorCount: number;
  lastError?: string;
}

/**
 * Collection Scheduler - Manages and coordinates multiple collectors
 */
export class CollectionScheduler {
  private log: ModuleLogger | Console;
  private collectors = new Map<string, CollectorEntry>();
  private buffer: DataBuffer | null = null;
  private maxConcurrentCollectors: number;
  private errorRetryDelay: number;
  private running = false;

  /**
   * @param {SchedulerConfig} config
   */
  constructor(config: SchedulerConfig = {}) {
    this.log = config.logger || console;
    this.maxConcurrentCollectors = config.maxConcurrentCollectors || 10;
    this.errorRetryDelay = config.errorRetryDelay || 5000; // 5 seconds
  }

  /**
   * Register a collector
   * @param {DataCollector} collector
   * @returns {void}
   */
  registerCollector(collector: DataCollector): void {
    const entry: CollectorEntry = {
      collector,
      enabled: true,
      errorCount: 0,
    };

    this.collectors.set(collector.name, entry);
    void this.log?.info?.(`Registered collector: ${collector.name}`);
  }

  /**
   * Unregister a collector
   * @param {string} name
   * @returns {boolean}
   */
  unregisterCollector(name: string): boolean {
    const entry = this.collectors.get(name);
    if (!entry) {
      return false;
    }

    // Stop the collector if running
    if (entry.collector instanceof Object && 'stop' in entry.collector) {
      void entry.collector.stop();
    }

    this.collectors.delete(name);
    void this.log?.info?.(`Unregistered collector: ${name}`);
    return true;
  }

  /**
   * Set the data buffer for collected data
   * @param {DataBuffer} buffer
   * @returns {void}
   */
  setBuffer(buffer: DataBuffer): void {
    this.buffer = buffer;
    void this.log?.info?.('Data buffer attached to scheduler');
  }

  /**
   * Start all enabled collectors
   * @returns {Promise<void>}
   */
  async start(): Promise<void> {
    if (this.running) {
      void this.log?.warn('Scheduler is already running');
      return;
    }

    this.running = true;
    void this.log?.info('Starting collection scheduler');

    const enabledCollectors = Array.from(this.collectors.values()).filter((e) => e.enabled);

    // Start collectors respecting max concurrency
    const chunks = this._chunk(enabledCollectors, this.maxConcurrentCollectors);

    for (const chunk of chunks) {
      await Promise.all(
        chunk.map(async (entry) => {
          try {
            await entry.collector.start();
          } catch (err) {
            const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
            void this.log?.error?.(`Failed to start collector ${entry.collector.name}`, {
              error: message,
            });
            entry.errorCount++;
            entry.lastError = message;
          }
        })
      );
    }

    void this.log?.info?.(`Started ${enabledCollectors.length} collectors`);
  }

  /**
   * Stop all collectors
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    if (!this.running) {
      void this.log?.warn('Scheduler is not running');
      return;
    }

    this.running = false;
    void this.log?.info('Stopping collection scheduler');

    const stopPromises = Array.from(this.collectors.values()).map(async (entry) => {
      try {
        await entry.collector.stop();
      } catch (err) {
        const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log?.error?.(`Failed to stop collector ${entry.collector.name}`, { error: message });
      }
    });

    await Promise.all(stopPromises);
    void this.log?.info('All collectors stopped');
  }

  /**
   * Enable a collector
   * @param {string} name
   * @returns {boolean}
   */
  enableCollector(name: string): boolean {
    const entry = this.collectors.get(name);
    if (!entry) {
      return false;
    }

    entry.enabled = true;
    void this.log?.info?.(`Enabled collector: ${name}`);
    return true;
  }

  /**
   * Disable a collector
   * @param {string} name
   * @returns {boolean}
   */
  disableCollector(name: string): boolean {
    const entry = this.collectors.get(name);
    if (!entry) {
      return false;
    }

    entry.enabled = false;
    void this.log?.info?.(`Disabled collector: ${name}`);
    return true;
  }

  /**
   * Get statistics for all collectors
   * @returns {Map<string, CollectionStats>}
   */
  getAllStats(): Map<string, CollectionStats> {
    const stats = new Map<string, CollectionStats>();

    for (const [name, entry] of this.collectors.entries()) {
      stats.set(name, entry.collector.getStats());
    }

    return stats;
  }

  /**
   * Get statistics for a specific collector
   * @param {string} name
   * @returns {CollectionStats | undefined}
   */
  getCollectorStats(name: string): CollectionStats | undefined {
    const entry = this.collectors.get(name);
    return entry ? entry.collector.getStats() : undefined;
  }

  /**
   * Get all registered collectors
   * @returns {Array<{name: string, enabled: boolean, errorCount: number, stats: CollectionStats}>}
   */
  getCollectors(): Array<{
    name: string;
    enabled: boolean;
    errorCount: number;
    lastError?: string;
    stats: CollectionStats;
  }> {
    return Array.from(this.collectors.entries()).map(([name, entry]) => ({
      name,
      enabled: entry.enabled,
      errorCount: entry.errorCount,
      lastError: entry.lastError,
      stats: entry.collector.getStats(),
    }));
  }

  /**
   * Trigger manual collection for a specific collector
   * @param {string} name
   * @returns {Promise<CollectedData[]>}
   */
  async triggerCollection(name: string): Promise<CollectedData[]> {
    const entry = this.collectors.get(name);
    if (!entry) {
      throw new Error(`Collector not found: ${name}`);
    }

    try {
      const data = await entry.collector.collect();

      // Write to buffer if available
      if (this.buffer && data.length > 0) {
        await this.buffer.write(data);
      }

      return data;
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      entry.errorCount++;
      entry.lastError = message;
      throw err;
    }
  }

  /**
   * Retry failed collectors
   * @returns {Promise<number>} Number of collectors retried
   */
  async retryFailed(): Promise<number> {
    let retried = 0;

    for (const [name, entry] of this.collectors.entries()) {
      if (entry.errorCount > 0 && entry.enabled) {
        void this.log?.info?.(`Retrying collector: ${name}`);
        await new Promise((resolve) => setTimeout(resolve, this.errorRetryDelay));

        try {
          await entry.collector.start();
          entry.errorCount = 0;
          entry.lastError = undefined;
          retried++;
        } catch (err) {
          const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log?.error?.(`Retry failed for collector ${name}`, { error: message });
          entry.errorCount++;
          entry.lastError = message;
        }
      }
    }

    return retried;
  }

  /**
   * Clean up all resources
   * @returns {Promise<void>}
   */
  async cleanup(): Promise<void> {
    await this.stop();

    for (const entry of this.collectors.values()) {
      if (entry.collector && typeof entry.collector === 'object' && 'cleanup' in entry.collector && typeof entry.collector.cleanup === 'function') {
        await entry.collector.cleanup();
      }
    }

    this.collectors.clear();
    void this.log?.info('Scheduler cleaned up');
  }

  /**
   * Split array into chunks
   * @param {T[]} array
   * @param {number} size
   * @returns {T[][]}
   * @private
   */
  _chunk<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }
}
