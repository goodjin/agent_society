/**
 * Dynamic Configuration Management
 *
 * This module provides dynamic configuration capabilities including watchers,
 * hot reload, change handling, and configuration push notifications.
 *
 * @module dynamic_config
 */

import { EventEmitter } from 'events';
import type { ConfigSource, ConfigChangeEvent, ConfigChangeListener } from './config_sources.js';
import type { ConfigValidator, ValidationResult } from './config_schema.js';

/**
 * Configuration change type
 */
export enum ConfigChangeType {
  /** A value was added */
  ADDED = 'added',
  /** A value was updated */
  UPDATED = 'updated',
  /** A value was deleted */
  DELETED = 'deleted'
}

/**
 * Detailed configuration change information
 */
export interface DetailedConfigChangeEvent extends Omit<ConfigChangeEvent, 'newValue'> {
  /** Type of change */
  changeType: ConfigChangeType;
  /** Path to the changed value */
  path: string;
  /** Previous value (undefined for additions) */
  oldValue?: any;
  /** New value (undefined for deletions) */
  newValue?: any;
}

/**
 * Options for dynamic configuration
 */
export interface DynamicConfigOptions {
  /** Whether to enable hot reload */
  enableHotReload?: boolean;
  /** Debounce delay for reload (milliseconds) */
  reloadDebounce?: number;
  /** Whether to validate on change */
  validateOnChange?: boolean;
  /** Whether to persist runtime changes */
  persistRuntimeChanges?: boolean;
  /** Maximum number of change events to keep in history */
  maxHistorySize?: number;
}

/**
 * Configuration change history entry
 */
export interface ConfigChangeHistory {
  /** Change event data */
  event: DetailedConfigChangeEvent;
  /** Timestamp */
  timestamp: Date;
  /** Whether the change was validated */
  validated: boolean;
  /** Validation result (if validated) */
  validationResult?: ValidationResult;
}

/**
 * Dynamic configuration manager
 */
export class DynamicConfigManager extends EventEmitter {
  private sources: ConfigSource[] = [];
  private _listeners: Map<string, Set<ConfigChangeListener>> = new Map();
  private _globalListeners: Set<ConfigChangeListener> = new Set();
  private changeHistory: ConfigChangeHistory[] = [];
  private reloadTimeout?: NodeJS.Timeout;
  private validator?: ConfigValidator;
  private options: Required<DynamicConfigOptions>;

  // Watcher cleanup functions
  private watcherCleanup: Map<string, () => void> = new Map();

  // Runtime configuration cache
  private runtimeConfig: Record<string, any> = {};

  constructor(options: DynamicConfigOptions = {}) {
    super();
    this.options = {
      enableHotReload: true,
      reloadDebounce: 1000,
      validateOnChange: false,
      persistRuntimeChanges: false,
      maxHistorySize: 100,
      ...options
    };
  }

  /**
   * Add a configuration source
   */
  addSource(source: ConfigSource): void {
    this.sources.push(source);
    this.sources.sort((a, b) => a.priority - b.priority);

    // Set up watcher if source supports it
    if (source.watchable && source.watch) {
      const cleanup = source.watch((event) => this.handleSourceChange(event));
      this.watcherCleanup.set(source.name, cleanup);
    }
  }

  /**
   * Remove a configuration source
   */
  async removeSource(sourceName: string): Promise<void> {
    const index = this.sources.findIndex(s => s.name === sourceName);
    if (index >= 0) {
      const source = this.sources[index];

      // Clean up watcher if exists
      const cleanup = this.watcherCleanup.get(sourceName);
      if (cleanup) {
        cleanup();
        this.watcherCleanup.delete(sourceName);
      }

      // Dispose source if supported
      if (source.dispose) {
        await source.dispose();
      }

      this.sources.splice(index, 1);
    }
  }

  /**
   * Set a validator for configuration changes
   */
  setValidator(validator: ConfigValidator): void {
    this.validator = validator;
  }

  /**
   * Get a configuration value
   */
  async get<T>(key: string, defaultValue?: T): Promise<T> {
    // Check runtime config first (highest priority)
    if (key in this.runtimeConfig) {
      return this.runtimeConfig[key] as T;
    }

    // Check sources in priority order (highest first)
    for (let i = this.sources.length - 1; i >= 0; i--) {
      const source = this.sources[i];
      if (source.has(key)) {
        return source.get(key) as T;
      }
    }

    return defaultValue as T;
  }

  /**
   * Set a runtime configuration value
   */
  async set(key: string, value: any): Promise<void> {
    const oldValue = this.runtimeConfig[key];

    // Validate if validator is set
    if (this.validator && this.options.validateOnChange) {
      const testConfig = { ...this.runtimeConfig, [key]: value };
      const result = this.validator.validate(testConfig);
      if (!result.valid) {
        throw new Error(`Configuration validation failed: ${result.errors.map(e => e.message).join(', ')}`);
      }
    }

    // Update runtime config
    this.runtimeConfig[key] = value;

    // Emit change event
    const event: DetailedConfigChangeEvent = {
      source: 'runtime',
      key,
      path: key,
      changeType: oldValue === undefined ? ConfigChangeType.ADDED : ConfigChangeType.UPDATED,
      oldValue,
      newValue: value,
      timestamp: new Date()
    };

    this.emitChange(event);

    // Persist if enabled
    if (this.options.persistRuntimeChanges) {
      await this.persistRuntimeChange(key, value);
    }
  }

  /**
   * Delete a runtime configuration value
   */
  async delete(key: string): Promise<void> {
    if (!(key in this.runtimeConfig)) {
      return;
    }

    const oldValue = this.runtimeConfig[key];
    delete this.runtimeConfig[key];

    // Emit change event
    const event: DetailedConfigChangeEvent = {
      source: 'runtime',
      key,
      path: key,
      changeType: ConfigChangeType.DELETED,
      oldValue,
      newValue: undefined,
      timestamp: new Date()
    };

    this.emitChange(event);
  }

  /**
   * Subscribe to changes for a specific key
   */
  onChange(key: string, listener: ConfigChangeListener): () => void {
    if (!this._listeners.has(key)) {
      this._listeners.set(key, new Set());
    }

    this._listeners.get(key)!.add(listener);

    // Return unsubscribe function
    return () => {
      const keyListeners = this._listeners.get(key);
      if (keyListeners) {
        keyListeners.delete(listener);
        if (keyListeners.size === 0) {
          this._listeners.delete(key);
        }
      }
    };
  }

  /**
   * Subscribe to all configuration changes
   */
  onAnyChange(listener: ConfigChangeListener): () => void {
    this._globalListeners.add(listener);

    // Return unsubscribe function
    return () => {
      this._globalListeners.delete(listener);
    };
  }

  /**
   * Reload all configuration sources
   */
  async reload(): Promise<void> {
    // Clear pending reload
    if (this.reloadTimeout) {
      clearTimeout(this.reloadTimeout);
      this.reloadTimeout = undefined;
    }

    // Debounce reload
    return new Promise((resolve) => {
      this.reloadTimeout = setTimeout(async () => {
        const oldConfig = await this.getAllConfig();
        const changes: DetailedConfigChangeEvent[] = [];

        // Reload all sources
        for (const source of this.sources) {
          if (source.reload) {
            await source.reload();
          }
        }

        // Detect changes
        const newConfig = await this.getAllConfig();
        this.detectConfigChanges(oldConfig, newConfig, changes);

        // Emit all change events
        changes.forEach(change => this.emitChange(change));

        resolve();
      }, this.options.reloadDebounce);
    });
  }

  /**
   * Push configuration changes to all sources
   */
  async push(config: Record<string, any>): Promise<void> {
    // Validate if validator is set
    if (this.validator) {
      const result = this.validator.validate(config);
      if (!result.valid) {
        throw new Error(`Configuration validation failed: ${result.errors.map(e => e.message).join(', ')}`);
      }
    }

    // Update runtime config
    Object.assign(this.runtimeConfig, config);

    // Emit change events for each key
    for (const [key, value] of Object.entries(config)) {
      const event: DetailedConfigChangeEvent = {
        source: 'push',
        key,
        path: key,
        changeType: ConfigChangeType.UPDATED,
        oldValue: this.runtimeConfig[key],
        newValue: value,
        timestamp: new Date()
      };

      this.emitChange(event);
    }
  }

  /**
   * Get change history
   */
  getHistory(limit?: number): ConfigChangeHistory[] {
    const history = [...this.changeHistory].reverse();
    return limit ? history.slice(0, limit) : history;
  }

  /**
   * Clear change history
   */
  clearHistory(): void {
    this.changeHistory = [];
  }

  /**
   * Get current configuration (merged from all sources)
   */
  async getAllConfig(): Promise<Record<string, any>> {
    const result: Record<string, any> = {};

    // Add runtime config (highest priority)
    Object.assign(result, this.runtimeConfig);

    // Add values from all sources (lower to higher priority)
    for (const source of this.sources) {
      const config = await source.load();
      Object.assign(result, config);
    }

    return result;
  }

  /**
   * Handle configuration change from a source
   */
  private handleSourceChange(event: ConfigChangeEvent): void {
    if (!this.options.enableHotReload) {
      return;
    }

    // Trigger debounced reload
    this.reload().catch(error => {
      this.emit('error', error);
    });
  }

  /**
   * Detect configuration changes
   */
  private detectConfigChanges(
    oldConfig: Record<string, any>,
    newConfig: Record<string, any>,
    changes: DetailedConfigChangeEvent[],
    prefix: string = ''
  ): void {
    const allKeys = new Set([
      ...Object.keys(oldConfig),
      ...Object.keys(newConfig)
    ]);

    for (const key of Array.from(allKeys)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      const oldValue = oldConfig[key];
      const newValue = newConfig[key];

      if (oldValue === undefined && newValue !== undefined) {
        // Added
        changes.push({
          source: 'reload',
          key: fullKey,
          path: fullKey,
          changeType: ConfigChangeType.ADDED,
          oldValue: undefined,
          newValue,
          timestamp: new Date()
        });
      } else if (oldValue !== undefined && newValue === undefined) {
        // Deleted
        changes.push({
          source: 'reload',
          key: fullKey,
          path: fullKey,
          changeType: ConfigChangeType.DELETED,
          oldValue,
          newValue: undefined,
          timestamp: new Date()
        });
      } else if (!this.isEqual(oldValue, newValue)) {
        // Updated
        changes.push({
          source: 'reload',
          key: fullKey,
          path: fullKey,
          changeType: ConfigChangeType.UPDATED,
          oldValue,
          newValue,
          timestamp: new Date()
        });
      }

      // Recursively check nested objects
      if (typeof oldValue === 'object' && typeof newValue === 'object' &&
          oldValue !== null && newValue !== null &&
          !Array.isArray(oldValue) && !Array.isArray(newValue)) {
        this.detectConfigChanges(oldValue, newValue, changes, fullKey);
      }
    }
  }

  /**
   * Emit a configuration change event
   */
  private emitChange(event: DetailedConfigChangeEvent): void {
    // Add to history
    const historyEntry: ConfigChangeHistory = {
      event,
      timestamp: new Date(),
      validated: !!this.validator
    };

    // Validate if enabled
    if (this.validator && this.options.validateOnChange) {
      const result = this.validator.validate({ [event.key]: event.newValue });
      historyEntry.validationResult = result;
    }

    this.changeHistory.push(historyEntry);

    // Trim history if needed
    if (this.changeHistory.length > this.options.maxHistorySize) {
      this.changeHistory.shift();
    }

    // Notify key-specific listeners
    const keyListeners = this._listeners.get(event.key);
    if (keyListeners) {
      keyListeners.forEach(listener => {
        try {
          // Convert to ConfigChangeEvent by ensuring newValue is present
          const baseEvent: ConfigChangeEvent = {
            source: event.source,
            key: event.key,
            newValue: event.newValue ?? null,
            timestamp: event.timestamp
          };
          listener(baseEvent);
        } catch (error) {
          this.emit('error', error);
        }
      });
    }

    // Notify global listeners
    this._globalListeners.forEach(listener => {
      try {
        // Convert to ConfigChangeEvent by ensuring newValue is present
        const baseEvent: ConfigChangeEvent = {
          source: event.source,
          key: event.key,
          newValue: event.newValue ?? null,
          timestamp: event.timestamp
        };
        listener(baseEvent);
      } catch (error) {
        this.emit('error', error);
      }
    });

    // Emit to EventEmitter
    this.emit('change', event);
  }

  /**
   * Persist runtime configuration change
   */
  private async persistRuntimeChange(key: string, value: any): Promise<void> {
    // Find a writable file source
    const fileSource = this.sources.find(s => s.name === 'file') as any;
    if (fileSource && fileSource.set) {
      await fileSource.set(key, value);
    }
  }

  /**
   * Check if two values are equal
   */
  private isEqual(a: any, b: any): boolean {
    if (a === b) return true;

    if (a == null || b == null) return false;
    if (typeof a !== typeof b) return false;

    if (typeof a === 'object') {
      if (Array.isArray(a) !== Array.isArray(b)) return false;

      if (Array.isArray(a)) {
        if (a.length !== b.length) return false;
        return a.every((item, i) => this.isEqual(item, b[i]));
      }

      const keysA = Object.keys(a);
      const keysB = Object.keys(b);

      if (keysA.length !== keysB.length) return false;

      return keysA.every(key => this.isEqual(a[key], b[key]));
    }

    return false;
  }

  /**
   * Cleanup resources
   */
  async dispose(): Promise<void> {
    // Clear reload timeout
    if (this.reloadTimeout) {
      clearTimeout(this.reloadTimeout);
    }

    // Dispose all sources
    for (const source of this.sources) {
      if (source.dispose) {
        await source.dispose();
      }
    }

    // Clear listeners
    this._listeners.clear();
    this._globalListeners.clear();

    // Clear history
    this.changeHistory = [];

    // Remove all event listeners
    this.removeAllListeners();
  }
}

/**
 * Create a dynamic configuration manager with default settings
 */
export function createDynamicConfigManager(
  options?: DynamicConfigOptions
): DynamicConfigManager {
  return new DynamicConfigManager(options);
}
