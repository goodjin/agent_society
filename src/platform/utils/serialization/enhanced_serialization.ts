/**
 * Enhanced serialization utilities
 *
 * Provides advanced serialization features including:
 * - Circular reference detection
 * - Incremental serialization
 * - Versioned serialization
 * - Performance optimizations
 *
 * @module utils/serialization/enhanced_serialization
 */

/**
 * Circular reference detection result
 */
export interface CircularRefDetectionResult {
  hasCycles: boolean;
  cycles: Array<{
    path: string;
    value: unknown;
  }>;
}

/**
 * Detect circular references in an object
 *
 * @param obj - The object to check
 * @returns Detection result with cycle information
 */
export function detectCycles(obj: unknown): CircularRefDetectionResult {
  const cycles: Array<{ path: string; value: unknown }> = [];
  const seen = new WeakSet();

  function detect(value: unknown, path: string = ''): void {
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) {
        cycles.push({ path, value });
        return;
      }

      seen.add(value);

      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          detect(item, `${path}[${index}]`);
        });
      } else {
        for (const [key, val] of Object.entries(value)) {
          detect(val, path ? `${path}.${key}` : key);
        }
      }
    }
  }

  detect(obj);

  return {
    hasCycles: cycles.length > 0,
    cycles
  };
}

/**
 * Safe JSON stringify that handles circular references
 *
 * @param obj - The object to stringify
 * @param space - JSON indentation
 * @returns JSON string or error string
 */
export function safeStringify(obj: unknown, space?: number | string): string {
  const seen = new WeakSet();

  try {
    return JSON.stringify(
      obj,
      (_key, value) => {
        if (typeof value === 'object' && value !== null) {
          if (seen.has(value)) {
            return '[Circular]';
          }
          seen.add(value);
        }
        return value;
      },
      space
    );
  } catch (err) {
    return `[Stringify Error: ${err instanceof Error ? err.message : String(err)}]`;
  }
}

/**
 * Serialization change operation type
 */
export type ChangeOperation = 'add' | 'update' | 'delete';

/**
 * Incremental snapshot change
 */
export interface SnapshotChange {
  path: string;
  value: unknown;
  operation: ChangeOperation;
}

/**
 * Incremental snapshot structure
 */
export interface IncrementalSnapshot {
  version: number;
  baseVersion?: number;
  changes: SnapshotChange[];
  timestamp: string;
}

/**
 * Compute differences between two objects
 *
 * @param current - Current state
 * @param previous - Previous state
 * @returns Array of changes
 */
export function computeDiff(
  current: unknown,
  previous: unknown
): SnapshotChange[] {
  const changes: SnapshotChange[] = [];

  function compare(curr: unknown, prev: unknown, path: string = ''): void {
    // Handle null/undefined
    if (curr === undefined && prev !== undefined) {
      changes.push({ path, value: undefined, operation: 'delete' });
      return;
    }

    if (curr !== null && prev === null) {
      changes.push({ path, value: curr, operation: 'add' });
      return;
    }

    if (curr === null || prev === null || typeof curr !== 'object' || typeof prev !== 'object') {
      if (curr !== prev) {
        changes.push({ path, value: curr, operation: 'update' });
      }
      return;
    }

    // Handle arrays
    if (Array.isArray(curr) && Array.isArray(prev)) {
      const maxLength = Math.max(curr.length, prev.length);

      for (let i = 0; i < maxLength; i++) {
        const currItem = curr[i];
        const prevItem = prev[i];

        if (currItem === undefined && prevItem !== undefined) {
          changes.push({ path: `${path}[${i}]`, value: undefined, operation: 'delete' });
        } else if (currItem !== undefined && prevItem === undefined) {
          changes.push({ path: `${path}[${i}]`, value: currItem, operation: 'add' });
        } else {
          compare(currItem, prevItem, `${path}[${i}]`);
        }
      }

      return;
    }

    // Handle objects
    const currObj = curr as Record<string, unknown>;
    const prevObj = prev as Record<string, unknown>;
    const allKeys = new Set([...Object.keys(currObj), ...Object.keys(prevObj)]);

    for (const key of allKeys) {
      const currValue = currObj[key];
      const prevValue = prevObj[key];

      const newPath = path ? `${path}.${key}` : key;

      if (currValue === undefined && prevValue !== undefined) {
        changes.push({ path: newPath, value: undefined, operation: 'delete' });
      } else if (currValue !== undefined && prevValue === undefined) {
        changes.push({ path: newPath, value: currValue, operation: 'add' });
      } else {
        compare(currValue, prevValue, newPath);
      }
    }
  }

  compare(current, previous);
  return changes;
}

/**
 * Create an incremental snapshot
 *
 * @param current - Current state
 * @param previous - Previous state (optional)
 * @param version - Current version number
 * @returns Incremental snapshot
 */
export function createIncrementalSnapshot(
  current: unknown,
  previous: unknown | null,
  version: number
): IncrementalSnapshot {
  const changes = previous !== null ? computeDiff(current, previous) : [];

  return {
    version,
    baseVersion: previous !== null ? version - 1 : undefined,
    changes,
    timestamp: new Date().toISOString()
  };
}

/**
 * Apply incremental snapshot to base object
 *
 * @param base - Base object
 * @param snapshot - Incremental snapshot to apply
 * @returns Updated object
 */
export function applyIncrementalSnapshot<T>(
  base: T,
  snapshot: IncrementalSnapshot
): T {
  let result = structuredClone(base);
  let current: unknown = result;

  for (const change of snapshot.changes) {
    const path = change.path.split('.');
    current = result;

    // Navigate to the parent of the target
    for (let i = 0; i < path.length - 1; i++) {
      const part = path[i];

      // Handle array indices
      if (part.includes('[') && part.includes(']')) {
        const match = part.match(/^(\w+)\[(\d+)\]$/);
        if (match) {
          const [, key, index] = match;
          if (typeof current === 'object' && current !== null) {
            const currentObj = current as Record<string, unknown>;
            if (key) {
              if (!currentObj[key]) {
                currentObj[key] = [];
              }
              current = currentObj[key];
            }
            const idx = parseInt(index, 10);
            if (Array.isArray(current) && current[idx] !== undefined) {
              current = current[idx];
            }
          }
          continue;
        }
      }

      if (typeof current === 'object' && current !== null) {
        const currentObj = current as Record<string, unknown>;
        if (!currentObj[part]) {
          currentObj[part] = {};
        }
        current = currentObj[part];
      }
    }

    // Apply the change
    const finalKey = path[path.length - 1];
    if (typeof current === 'object' && current !== null) {
      if (change.operation === 'delete') {
        if (Array.isArray(current)) {
          const match = finalKey.match(/\[(\d+)\]/);
          if (match) {
            const index = parseInt(match[1], 10);
            current.splice(index, 1);
          }
        } else {
          delete (current as Record<string, unknown>)[finalKey];
        }
      } else {
        (current as Record<string, unknown>)[finalKey] = change.value;
      }
    }
  }

  return result as T;
}

/**
 * Versioned serialization data structure
 */
export interface VersionedSerialization {
  version: string;
  timestamp: string;
  data: unknown;
}

/**
 * Serialize with version information
 *
 * @param obj - Object to serialize
 * @param version - Version string
 * @returns Versioned serialization JSON string
 */
export function serializeWithVersion(obj: unknown, version: string): string {
  const versioned: VersionedSerialization = {
    version,
    timestamp: new Date().toISOString(),
    data: obj
  };

  return JSON.stringify(versioned);
}

/**
 * Deserialize versioned serialization
 *
 * @param json - JSON string
 * @param expectedVersion - Expected version (optional)
 * @returns Deserialized data
 * @throws Error if version mismatch
 */
export function deserializeVersioned(
  json: string,
  expectedVersion?: string
): unknown {
  let parsed: unknown;

  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(`Failed to parse versioned JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('version' in parsed) ||
    !('data' in parsed)
  ) {
    throw new Error('Invalid versioned serialization format');
  }

  const versioned = parsed as VersionedSerialization;

  if (expectedVersion && versioned.version !== expectedVersion) {
    throw new Error(
      `Version mismatch: expected ${expectedVersion}, got ${versioned.version}`
    );
  }

  return versioned.data;
}

/**
 * Serialize object with metadata
 *
 * @param obj - Object to serialize
 * @param metadata - Optional metadata to include
 * @returns JSON string with metadata
 */
export function serializeWithMetadata(
  obj: unknown,
  metadata?: Record<string, unknown>
): string {
  const envelope = {
    _meta: {
      timestamp: new Date().toISOString(),
      ...metadata
    },
    data: obj
  };

  return JSON.stringify(envelope);
}

/**
 * Deserialize object with metadata
 *
 * @param json - JSON string
 * @returns Object with metadata
 */
export function deserializeWithMetadata(json: string): {
  data: unknown;
  meta: Record<string, unknown>;
} {
  let parsed: unknown;

  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(`Failed to parse metadata JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('_meta' in parsed) ||
    !('data' in parsed)
  ) {
    // Return simple format if no metadata
    return { data: parsed, meta: {} };
  }

  const envelope = parsed as { _meta: Record<string, unknown>; data: unknown };
  return {
    data: envelope.data,
    meta: envelope._meta
  };
}

/**
 * Performance measurement for serialization
 */
export class SerializationPerformanceMonitor {
  private measurements: Map<string, number[]> = new Map();

  /**
   * Measure serialization operation
   */
  measure<T>(operation: string, fn: () => T): T {
    const start = performance.now();
    try {
      return fn();
    } finally {
      const duration = performance.now() - start;
      const measurements = this.measurements.get(operation) ?? [];
      measurements.push(duration);
      this.measurements.set(operation, measurements);
    }
  }

  /**
   * Get statistics for an operation
   */
  getStats(operation: string): {
    count: number;
    avg: number;
    min: number;
    max: number;
    total: number;
  } | null {
    const measurements = this.measurements.get(operation);
    if (!measurements || measurements.length === 0) {
      return null;
    }

    const total = measurements.reduce((a, b) => a + b, 0);
    const avg = total / measurements.length;
    const min = Math.min(...measurements);
    const max = Math.max(...measurements);

    return {
      count: measurements.length,
      avg,
      min,
      max,
      total
    };
  }

  /**
   * Clear all measurements
   */
  clear(): void {
    this.measurements.clear();
  }

  /**
   * Print report
   */
  printReport(): void {
    console.log('\n=== Serialization Performance Report ===');
    for (const [operation, _] of this.measurements) {
      const stats = this.getStats(operation);
      if (stats) {
        console.log(`\n${operation}:`);
        console.log(`  Count: ${stats.count}`);
        console.log(`  Avg: ${stats.avg.toFixed(3)}ms`);
        console.log(`  Min: ${stats.min.toFixed(3)}ms`);
        console.log(`  Max: ${stats.max.toFixed(3)}ms`);
        console.log(`  Total: ${stats.total.toFixed(3)}ms`);
      }
    }
    console.log('\n=========================================\n');
  }
}
