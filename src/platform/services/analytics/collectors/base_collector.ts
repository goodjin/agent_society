/**
 * Base Data Collector
 *
 * Abstract base class for all data collectors providing common functionality
 * including validation, error handling, and statistics tracking.
 */

import type {
  DataCollector,
  CollectedData,
  ValidationResult,
  CollectionStats,
  CollectionStatus,
  DataSourceType,
} from '../types.js';
import type { ModuleLogger } from '../../../../types/global.js';

/**
 * Abstract base collector implementation
 */
export abstract class BaseCollector implements DataCollector {
  abstract readonly name: string;
  abstract readonly sourceType: DataSourceType;
  readonly interval: number;

  protected log: ModuleLogger | Console;
  protected status: CollectionStatus = 'idle';
  protected timer: NodeJS.Timeout | null = null;
  protected totalCollected = 0;
  protected totalValidated = 0;
  protected totalErrors = 0;
  protected lastCollectionTime?: string;

  /**
   * @param {{logger?: ModuleLogger, interval?: number}} options
   */
  constructor(options: { logger?: ModuleLogger; interval?: number } = {}) {
    this.log = options.logger || console;
    this.interval = options.interval || 60000; // Default 1 minute
  }

  /**
   * Collect data - must be implemented by subclasses
   * @abstract
   * @returns {Promise<CollectedData[]>}
   */
  abstract collect(): Promise<CollectedData[]>;

  /**
   * Start collection
   * @returns {Promise<void>}
   */
  async start(): Promise<void> {
    if (this.timer) {
      void this.log?.warn?.(`${this.name} collector is already running`);
      return;
    }

    this.status = 'collecting';
    void this.log?.info?.(`Starting ${this.name} collector with interval ${this.interval}ms`);

    this.timer = setInterval(async () => {
      await this._collectionCycle();
    }, this.interval);

    // Initial collection
    await this._collectionCycle();
  }

  /**
   * Stop collection
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    if (!this.timer) {
      void this.log?.warn?.(`${this.name} collector is not running`);
      return;
    }

    clearInterval(this.timer);
    this.timer = null;
    this.status = 'idle';

    void this.log?.info?.(`Stopped ${this.name} collector`);
  }

  /**
   * Get collection statistics
   * @returns {CollectionStats}
   */
  getStats(): CollectionStats {
    return {
      totalCollected: this.totalCollected,
      totalValidated: this.totalValidated,
      totalErrors: this.totalErrors,
      lastCollectionTime: this.lastCollectionTime,
      status: this.status,
    };
  }

  /**
   * Validate collected data
   * @param {unknown} data
   * @returns {ValidationResult}
   */
  validate(data: unknown): ValidationResult {
    const errors: string[] = [];

    // Basic validation - override in subclasses for specific validation
    if (data === null || data === undefined) {
      errors.push('Data cannot be null or undefined');
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  /**
   * Run a single collection cycle
   * @returns {Promise<void>}
   * @private
   */
  async _collectionCycle(): Promise<void> {
    try {
      this.status = 'collecting';
      const data = await this.collect();

      for (const item of data) {
        const validation = this.validate(item.data);
        if (validation.valid) {
          this.totalValidated++;
        } else {
          void this.log?.warn?.(`Invalid data from ${item.source}`, {
            errors: validation.errors,
          });
          this.totalErrors++;
        }
        this.totalCollected++;
      }

      this.lastCollectionTime = new Date().toISOString();
      void this.log?.debug?.(`Collected ${data.length} items from ${this.name}`);
    } catch (err) {
      this.totalErrors++;
      this.status = 'error';
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.(`Collection cycle failed for ${this.name}`, { error: message });
    }
  }

  /**
   * Reset statistics
   * @returns {void}
   */
  resetStats(): void {
    this.totalCollected = 0;
    this.totalValidated = 0;
    this.totalErrors = 0;
    this.lastCollectionTime = undefined;
  }

  /**
   * Clean up resources
   * @returns {Promise<void>}
   */
  async cleanup(): Promise<void> {
    await this.stop();
    this.resetStats();
  }
}
