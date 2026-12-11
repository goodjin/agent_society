/**
 * Configuration Merger
 *
 * This module provides configuration merging capabilities with support for
 * priority-based override, inheritance, and conflict resolution.
 *
 * @module config_merger
 */

import type { ConfigSource, ConfigSourcePriority } from './config_sources.js';

/**
 * Strategy for resolving merge conflicts
 */
export enum ConflictResolution {
  /** Higher priority source wins (default) */
  HIGHER_PRIORITY = 'higher_priority',
  /** Lower priority source wins */
  LOWER_PRIORITY = 'lower_priority',
  /** Merge arrays and objects deeply */
  MERGE = 'merge',
  /** Throw an error on conflict */
  ERROR = 'error',
  /** Call a custom resolver function */
  CUSTOM = 'custom'
}

/**
 * Configuration for merge behavior
 */
export interface MergeOptions {
  /** Conflict resolution strategy */
  conflictResolution?: ConflictResolution;
  /** Custom conflict resolver function */
  customResolver?: (key: string, sources: any[]) => any;
  /** Whether to merge arrays or replace them */
  mergeArrays?: boolean;
  /** Whether to filter out undefined values */
  filterUndefined?: boolean;
  /** Whether to deep merge objects */
  deepMerge?: boolean;
}

/**
 * Result of a merge operation
 */
export interface MergeResult {
  /** Merged configuration object */
  config: Record<string, any>;
  /** Information about conflicts (if any) */
  conflicts: MergeConflict[];
  /** Source of each configuration value */
  sources: Record<string, string>;
}

/**
 * Information about a merge conflict
 */
export interface MergeConflict {
  /** Configuration key that conflicted */
  key: string;
  /** Conflicting values from different sources */
  values: Array<{ source: string; value: any; priority: ConfigSourcePriority }>;
  /** How the conflict was resolved */
  resolution: string;
}

/**
 * Configuration merger class
 */
export class ConfigMerger {
  private sources: ConfigSource[] = [];
  private options: MergeOptions;

  constructor(options: MergeOptions = {}) {
    this.options = {
      conflictResolution: ConflictResolution.HIGHER_PRIORITY,
      mergeArrays: false,
      filterUndefined: true,
      deepMerge: true,
      ...options
    };
  }

  /**
   * Add a configuration source
   */
  addSource(source: ConfigSource): void {
    this.sources.push(source);
    // Sort sources by priority (lowest first)
    this.sources.sort((a, b) => a.priority - b.priority);
  }

  /**
   * Remove a configuration source
   */
  removeSource(sourceName: string): boolean {
    const index = this.sources.findIndex(s => s.name === sourceName);
    if (index >= 0) {
      this.sources.splice(index, 1);
      return true;
    }
    return false;
  }

  /**
   * Get all registered sources
   */
  getSources(): ConfigSource[] {
    return [...this.sources];
  }

  /**
   * Clear all sources
   */
  clearSources(): void {
    this.sources = [];
  }

  /**
   * Merge configuration from all sources
   */
  async merge(): Promise<MergeResult> {
    const conflicts: MergeConflict[] = [];
    const sources: Record<string, string> = {};
    const configs: Array<{ source: ConfigSource; config: Record<string, any> }> = [];

    // Load all configurations
    for (const source of this.sources) {
      const config = await source.load();
      configs.push({ source, config });
    }

    // Merge configurations
    const merged = this.mergeConfigs(configs, conflicts, sources);

    return {
      config: merged,
      conflicts,
      sources
    };
  }

  /**
   * Get a specific value from merged configuration
   */
  async get<T>(key: string, defaultValue?: T): Promise<T> {
    // Check sources in reverse priority order (highest first)
    for (let i = this.sources.length - 1; i >= 0; i--) {
      const source = this.sources[i];
      if (source.has(key)) {
        return source.get(key) as T;
      }
    }

    return defaultValue as T;
  }

  /**
   * Get a value with explicit priority (useful for debugging)
   */
  async getWithSource(key: string): Promise<{ value: any; source: string } | undefined> {
    for (let i = this.sources.length - 1; i >= 0; i--) {
      const source = this.sources[i];
      if (source.has(key)) {
        return {
          value: source.get(key),
          source: source.name
        };
      }
    }

    return undefined;
  }

  /**
   * Check if any source has a specific key
   */
  has(key: string): boolean {
    return this.sources.some(source => source.has(key));
  }

  /**
   * Merge multiple configuration objects
   */
  private mergeConfigs(
    configs: Array<{ source: ConfigSource; config: Record<string, any> }>,
    conflicts: MergeConflict[],
    sourceMap: Record<string, string>
  ): Record<string, any> {
    let result: Record<string, any> = {};

    // Process configs in priority order (lowest to highest)
    for (const { source, config } of configs) {
      result = this.mergeTwoObjects(result, config, source.name, source.priority, conflicts, sourceMap);
    }

    return result;
  }

  /**
   * Merge two configuration objects
   */
  private mergeTwoObjects(
    target: Record<string, any>,
    source: Record<string, any>,
    sourceName: string,
    priority: ConfigSourcePriority,
    conflicts: MergeConflict[],
    sourceMap: Record<string, string>,
    prefix: string = ''
  ): Record<string, any> {
    const result = { ...target };

    for (const [key, sourceValue] of Object.entries(source)) {
      // Skip undefined values if filtering is enabled
      if (this.options.filterUndefined && sourceValue === undefined) {
        continue;
      }

      const fullKey = prefix ? `${prefix}.${key}` : key;

      if (key in target) {
        const targetValue = target[key];

        // Both values are objects - try to merge
        if (this.options.deepMerge &&
            typeof targetValue === 'object' && targetValue !== null &&
            typeof sourceValue === 'object' && sourceValue !== null &&
            !Array.isArray(targetValue) && !Array.isArray(sourceValue)) {
          result[key] = this.mergeTwoObjects(
            targetValue,
            sourceValue,
            sourceName,
            priority,
            conflicts,
            sourceMap,
            fullKey
          );
        } else if (this.options.mergeArrays &&
                   Array.isArray(targetValue) && Array.isArray(sourceValue)) {
          // Merge arrays if enabled
          result[key] = [...targetValue, ...sourceValue];
          sourceMap[fullKey] = `${sourceName} (merged)`;
        } else {
          // Conflict detected - apply resolution strategy
          const resolution = this.resolveConflict(
            fullKey,
            targetValue,
            sourceValue,
            priority
          );

          // Record conflict
          conflicts.push({
            key: fullKey,
            values: [
              { source: sourceMap[fullKey] || 'previous', value: targetValue, priority: 0 },
              { source: sourceName, value: sourceValue, priority }
            ],
            resolution: resolution.toString()
          });

          result[key] = resolution;
          sourceMap[fullKey] = sourceName;
        }
      } else {
        // No conflict - just set the value
        result[key] = sourceValue;
        sourceMap[fullKey] = sourceName;
      }
    }

    return result;
  }

  /**
   * Resolve a merge conflict based on the configured strategy
   */
  private resolveConflict(
    key: string,
    oldValue: any,
    newValue: any,
    newPriority: ConfigSourcePriority
  ): any {
    switch (this.options.conflictResolution) {
      case ConflictResolution.HIGHER_PRIORITY:
        return newValue;

      case ConflictResolution.LOWER_PRIORITY:
        return oldValue;

      case ConflictResolution.MERGE:
        if (typeof oldValue === 'object' && typeof newValue === 'object' &&
            oldValue !== null && newValue !== null) {
          if (Array.isArray(oldValue) && Array.isArray(newValue)) {
            return [...oldValue, ...newValue];
          } else if (!Array.isArray(oldValue) && !Array.isArray(newValue)) {
            return { ...oldValue, ...newValue };
          }
        }
        return newValue;

      case ConflictResolution.ERROR:
        throw new Error(
          `Configuration conflict at "${key}": old value: ${JSON.stringify(oldValue)}, ` +
          `new value: ${JSON.stringify(newValue)}`
        );

      case ConflictResolution.CUSTOM:
        if (this.options.customResolver) {
          return this.options.customResolver(key, [oldValue, newValue]);
        }
        return newValue;

      default:
        return newValue;
    }
  }

  /**
   * Get the effective merge options
   */
  getOptions(): MergeOptions {
    return { ...this.options };
  }

  /**
   * Update merge options
   */
  setOptions(options: Partial<MergeOptions>): void {
    this.options = { ...this.options, ...options };
  }
}

/**
 * Utility function to deep merge objects
 */
export function deepMerge(target: any, source: any): any {
  if (source === null || typeof source !== 'object') {
    return source;
  }

  if (Array.isArray(source)) {
    return [...source];
  }

  const result = { ...target };

  for (const key of Object.keys(source)) {
    if (source[key] instanceof Date) {
      result[key] = new Date(source[key]);
    } else if (typeof source[key] === 'object' && source[key] !== null) {
      result[key] = deepMerge(target[key], source[key]);
    } else {
      result[key] = source[key];
    }
  }

  return result;
}

/**
 * Utility function to get a nested value from an object
 */
export function getNestedValue(obj: any, key: string): any {
  const parts = key.split('.');
  let current = obj;

  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part];
    } else {
      return undefined;
    }
  }

  return current;
}

/**
 * Utility function to set a nested value in an object
 */
export function setNestedValue(obj: any, key: string, value: any): void {
  const parts = key.split('.');
  let current = obj;

  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (!(part in current) || typeof current[part] !== 'object') {
      current[part] = {};
    }
    current = current[part];
  }

  current[parts[parts.length - 1]] = value;
}

/**
 * Utility function to check if two values are equal
 */
export function isEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;

  if (typeof a === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) return false;

    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      return a.every((item, i) => isEqual(item, b[i]));
    }

    const keysA = Object.keys(a);
    const keysB = Object.keys(b);

    if (keysA.length !== keysB.length) return false;

    return keysA.every(key => isEqual(a[key], b[key]));
  }

  return false;
}
