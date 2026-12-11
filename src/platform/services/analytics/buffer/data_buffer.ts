/**
 * Data Buffer
 *
 * Provides in-memory and persistent buffering for collected data.
 * Supports batch writing, overflow handling, and automatic flushing.
 */

import { writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import type { CollectedData, BufferConfig, BufferStats, BatchResult } from '../types.js';
import type { ModuleLogger } from '../../../../types/global.js';

/**
 * Buffer entry with metadata
 */
interface BufferEntry {
  data: CollectedData;
  size: number;
  timestamp: number;
}

/**
 * Data Buffer implementation
 */
export class DataBuffer {
  private log: ModuleLogger | Console;
  private config: BufferConfig;
  private memoryBuffer: BufferEntry[] = [];
  private currentSize = 0;
  private totalWritten = 0;
  private totalFlushed = 0;
  private overflowCount = 0;
  private flushTimer: NodeJS.Timeout | null = null;
  private flushCallbacks = new Set<(data: CollectedData[]) => void>();

  /**
   * @param {BufferConfig} config
   * @param {{logger?: ModuleLogger}} options
   */
  constructor(config: BufferConfig, options: { logger?: ModuleLogger } = {}) {
    this.config = config;
    this.log = options.logger || console;

    // Start auto-flush timer
    this._startFlushTimer();
  }

  /**
   * Write data to buffer
   * @param {CollectedData | CollectedData[]} data
   * @returns {Promise<number>} Number of items written
   */
  async write(data: CollectedData | CollectedData[]): Promise<number> {
    const items = Array.isArray(data) ? data : [data];
    let written = 0;

    for (const item of items) {
      const size = this._calculateSize(item);

      // Check overflow
      if (this._shouldOverflow(size)) {
        await this._handleOverflow();
      }

      // Add to buffer
      const entry: BufferEntry = {
        data: item,
        size,
        timestamp: Date.now(),
      };

      this.memoryBuffer.push(entry);
      this.currentSize += size;
      this.totalWritten++;
      written++;
    }

    // Check if we should flush
    if (this._shouldFlush()) {
      await this.flush();
    }

    return written;
  }

  /**
   * Flush buffer to persistent storage or callbacks
   * @returns {Promise<BatchResult>}
   */
  async flush(): Promise<BatchResult> {
    if (this.memoryBuffer.length === 0) {
      return {
        written: 0,
        failed: 0,
        errors: [],
      };
    }

    const data = this.memoryBuffer.map((entry) => entry.data);

    // Try persistent flush if configured
    if (this.config.persistentPath) {
      try {
        await this._flushToDisk(data);
        this.memoryBuffer = [];
        this.currentSize = 0;
        this.totalFlushed += data.length;

        return {
          written: data.length,
          failed: 0,
          errors: [],
        };
      } catch (err) {
        const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log?.error('Disk flush failed, trying callbacks', { error: message });
      }
    }

    // Call flush callbacks
    const errors: Array<{ data: CollectedData; error: string }> = [];
    let failed = 0;

    for (const callback of this.flushCallbacks) {
      try {
        callback(data);
      } catch (err) {
        const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        failed++;
        for (const item of data) {
          errors.push({ data: item, error: message });
        }
      }
    }

    // Clear buffer if at least one callback succeeded
    if (failed < this.flushCallbacks.size || this.flushCallbacks.size === 0) {
      this.memoryBuffer = [];
      this.currentSize = 0;
      this.totalFlushed += data.length;
    }

    return {
      written: data.length - failed,
      failed,
      errors,
    };
  }

  /**
   * Register a flush callback
   * @param {(data: CollectedData[]) => void} callback
   * @returns {() => void} Unregister function
   */
  onFlush(callback: (data: CollectedData[]) => void): () => void {
    this.flushCallbacks.add(callback);

    return () => {
      this.flushCallbacks.delete(callback);
    };
  }

  /**
   * Get buffer statistics
   * @returns {BufferStats}
   */
  getStats(): BufferStats {
    return {
      currentSize: this.currentSize,
      currentItems: this.memoryBuffer.length,
      totalWritten: this.totalWritten,
      totalFlushed: this.totalFlushed,
      overflowCount: this.overflowCount,
    };
  }

  /**
   * Clear buffer contents
   * @returns {Promise<void>}
   */
  async clear(): Promise<void> {
    await this.flush();
    this.memoryBuffer = [];
    this.currentSize = 0;
  }

  /**
   * Read persisted data from disk
   * @returns {Promise<CollectedData[]>}
   */
  async readPersisted(): Promise<CollectedData[]> {
    if (!this.config.persistentPath || !existsSync(this.config.persistentPath)) {
      return [];
    }

    try {
      const content = readFileSync(this.config.persistentPath, 'utf-8');
      const parsed = JSON.parse(content);
      return parsed.data || [];
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error('Failed to read persisted data', { error: message });
      return [];
    }
  }

  /**
   * Clear persisted data from disk
   * @returns {void}
   */
  clearPersisted(): void {
    if (this.config.persistentPath && existsSync(this.config.persistentPath)) {
      try {
        unlinkSync(this.config.persistentPath);
        void this.log?.info('Persisted data cleared');
      } catch (err) {
        const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log?.error('Failed to clear persisted data', { error: message });
      }
    }
  }

  /**
   * Update buffer configuration
   * @param {Partial<BufferConfig>} config
   * @returns {void}
   */
  updateConfig(config: Partial<BufferConfig>): void {
    this.config = { ...this.config, ...config };

    // Restart flush timer with new interval
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
    }
    this._startFlushTimer();

    void this.log?.info('Buffer configuration updated');
  }

  /**
   * Clean up resources
   * @returns {Promise<void>}
   */
  async cleanup(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }

    await this.flush();
    this.flushCallbacks.clear();
    void this.log?.info('Buffer cleaned up');
  }

  /**
   * Calculate size of data item
   * @param {CollectedData} data
   * @returns {number}
   * @private
   */
  private _calculateSize(data: CollectedData): number {
    return JSON.stringify(data).length * 2; // Approximate byte size
  }

  /**
   * Check if buffer should overflow
   * @param {number} incomingSize
   * @returns {boolean}
   * @private
   */
  private _shouldOverflow(incomingSize: number): boolean {
    return (
      this.currentSize + incomingSize > this.config.maxSize ||
      this.memoryBuffer.length + 1 > this.config.maxItems
    );
  }

  /**
   * Check if buffer should flush
   * @returns {boolean}
   * @private
   */
  private _shouldFlush(): boolean {
    return (
      this.currentSize >= this.config.maxSize * 0.8 ||
      this.memoryBuffer.length >= this.config.maxItems * 0.8
    );
  }

  /**
   * Handle buffer overflow
   * @returns {Promise<void>}
   * @private
   */
  private async _handleOverflow(): Promise<void> {
    this.overflowCount++;

    switch (this.config.overflowStrategy) {
      case 'drop':
        // Drop oldest entries
        const dropCount = Math.ceil(this.memoryBuffer.length * 0.1);
        for (let i = 0; i < dropCount; i++) {
          const entry = this.memoryBuffer.shift();
          if (entry) {
            this.currentSize -= entry.size;
          }
        }
        void this.log?.warn('Buffer overflow: dropped oldest entries', { count: dropCount });
        break;

      case 'flush':
        // Flush to make room
        await this.flush();
        break;

      case 'block':
        // Wait until there's space (simplified)
        await new Promise((resolve) => setTimeout(resolve, 100));
        break;
    }
  }

  /**
   * Flush data to disk
   * @param {CollectedData[]} data
   * @returns {Promise<void>}
   * @private
   */
  private async _flushToDisk(data: CollectedData[]): Promise<void> {
    if (!this.config.persistentPath) {
      throw new Error('No persistent path configured');
    }

    const content = JSON.stringify({
      timestamp: new Date().toISOString(),
      count: data.length,
      data,
    });

    writeFileSync(this.config.persistentPath, content, 'utf-8');
  }

  /**
   * Start auto-flush timer
   * @returns {void}
   * @private
   */
  private _startFlushTimer(): void {
    this.flushTimer = setInterval(async () => {
      if (this.memoryBuffer.length > 0) {
        await this.flush();
      }
    }, this.config.flushInterval);
  }
}

/**
 * Batch Processor - Process buffered data in batches
 */
export class BatchProcessor {
  private log: ModuleLogger | Console;
  private batchSize: number;
  private batchTimeout: number;
  private pendingBatch: CollectedData[] = [];
  private timeoutTimer: NodeJS.Timeout | null = null;
  private processor: (batch: CollectedData[]) => Promise<void>;

  /**
   * @param {{batchSize: number, batchTimeout: number, processor: (batch: CollectedData[]) => Promise<void>, logger?: ModuleLogger}} config
   */
  constructor(config: {
    batchSize: number;
    batchTimeout: number;
    processor: (batch: CollectedData[]) => Promise<void>;
    logger?: ModuleLogger;
  }) {
    this.batchSize = config.batchSize;
    this.batchTimeout = config.batchTimeout;
    this.processor = config.processor;
    this.log = config.logger || console;
  }

  /**
   * Add data to batch processor
   * @param {CollectedData | CollectedData[]} data
   * @returns {Promise<void>}
   */
  async add(data: CollectedData | CollectedData[]): Promise<void> {
    const items = Array.isArray(data) ? data : [data];
    this.pendingBatch.push(...items);

    // Reset timeout timer
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
    }

    // Check if we should process batch
    if (this.pendingBatch.length >= this.batchSize) {
      await this._processBatch();
    } else {
      this._startTimeoutTimer();
    }
  }

  /**
   * Force process pending batch
   * @returns {Promise<void>}
   */
  async flush(): Promise<void> {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }

    if (this.pendingBatch.length > 0) {
      await this._processBatch();
    }
  }

  /**
   * Get pending batch size
   * @returns {number}
   */
  getPendingSize(): number {
    return this.pendingBatch.length;
  }

  /**
   * Process the batch
   * @returns {Promise<void>}
   * @private
   */
  private async _processBatch(): Promise<void> {
    if (this.pendingBatch.length === 0) {
      return;
    }

    const batch = this.pendingBatch.splice(0, this.batchSize);

    try {
      await this.processor(batch);
      void this.log?.debug?.('Batch processed', { size: batch.length });
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error('Batch processing failed', { error: message });

      // Re-queue failed batch
      this.pendingBatch.unshift(...batch);
    }
  }

  /**
   * Start timeout timer
   * @returns {void}
   * @private
   */
  private _startTimeoutTimer(): void {
    this.timeoutTimer = setTimeout(async () => {
      await this._processBatch();
    }, this.batchTimeout);
  }

  /**
   * Clean up resources
   * @returns {Promise<void>}
   */
  async cleanup(): Promise<void> {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }

    await this.flush();
    void this.log?.info('Batch processor cleaned up');
  }
}

/**
 * Buffer Pool - Manage multiple buffers
 */
export class BufferPool {
  private log: ModuleLogger | Console;
  private buffers = new Map<string, DataBuffer>();

  /**
   * @param {{logger?: ModuleLogger}} options
   */
  constructor(options: { logger?: ModuleLogger } = {}) {
    this.log = options.logger || console;
  }

  /**
   * Create or get a buffer
   * @param {string} name
   * @param {BufferConfig} config
   * @returns {DataBuffer}
   */
  getOrCreateBuffer(name: string, config: BufferConfig): DataBuffer {
    let buffer = this.buffers.get(name);

    if (!buffer) {
      buffer = new DataBuffer(config, { logger: this.log as ModuleLogger });
      this.buffers.set(name, buffer);
      void this.log?.info?.('Created buffer', { name });
    }

    return buffer;
  }

  /**
   * Remove a buffer
   * @param {string} name
   * @returns {Promise<boolean>}
   */
  async removeBuffer(name: string): Promise<boolean> {
    const buffer = this.buffers.get(name);

    if (!buffer) {
      return false;
    }

    await buffer.cleanup();
    this.buffers.delete(name);
    void this.log?.info('Removed buffer', { name });
    return true;
  }

  /**
   * Get a buffer
   * @param {string} name
   * @returns {DataBuffer | undefined}
   */
  getBuffer(name: string): DataBuffer | undefined {
    return this.buffers.get(name);
  }

  /**
   * Get all buffer names
   * @returns {string[]}
   */
  getBufferNames(): string[] {
    return Array.from(this.buffers.keys());
  }

  /**
   * Get all buffer statistics
   * @returns {Map<string, BufferStats>}
   */
  getAllStats(): Map<string, BufferStats> {
    const stats = new Map<string, BufferStats>();

    for (const [name, buffer] of this.buffers.entries()) {
      stats.set(name, buffer.getStats());
    }

    return stats;
  }

  /**
   * Clean up all buffers
   * @returns {Promise<void>}
   */
  async cleanup(): Promise<void> {
    const cleanupPromises = Array.from(this.buffers.values()).map((buffer) => buffer.cleanup());
    await Promise.all(cleanupPromises);
    this.buffers.clear();
    void this.log?.info('Buffer pool cleaned up');
  }
}
