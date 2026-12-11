/**
 * Immutable data structure utilities
 *
 * Provides utilities for creating and working with immutable data structures.
 * Uses Object.freeze to enforce deep immutability.
 *
 * @module utils/immutable
 */

import type {
  DeepReadonly,
  ImmutableUpdateResult
} from '../types/immutable.js';

/**
 * Deep freeze an object to make it immutable
 * Recursively freezes all nested objects and arrays
 *
 * @param obj - The object to freeze
 * @returns The frozen object (readonly)
 * @example
 * ```ts
 * const frozen = deepFreeze({ a: 1, b: { c: 2 } });
 * frozen.a = 2; // TypeError in strict mode
 * frozen.b.c = 3; // TypeError in strict mode
 * ```
 */
export function deepFreeze<T>(obj: T): Readonly<DeepReadonly<T>> {
  // Handle primitives and null
  if (obj === null || typeof obj !== 'object') {
    return obj as Readonly<DeepReadonly<T>>;
  }

  // Freeze the object itself
  const frozen = Object.freeze(obj) as T;

  // Recursively freeze all properties
  for (const value of Object.values(frozen)) {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
      deepFreeze(value);
    }
  }

  return frozen as Readonly<DeepReadonly<T>>;
}

/**
 * Check if an object is frozen (immutable)
 *
 * @param obj - The object to check
 * @returns True if the object is frozen
 */
export function isFrozen(obj: unknown): boolean {
  if (obj === null || typeof obj !== 'object') {
    return true;
  }
  return Object.isFrozen(obj);
}

/**
 * Create a deep immutable copy of an object
 * Similar to deepFreeze but creates a new object first
 *
 * @param obj - The object to copy and freeze
 * @returns A new frozen object
 */
export function deepImmutable<T>(obj: T): Readonly<DeepReadonly<T>> {
  // Create a deep copy first
  const cloned = structuredClone(obj);
  // Then freeze it
  return deepFreeze(cloned);
}

/**
 * Create an updated immutable object
 * Returns a new frozen object with the updates applied
 *
 * @param obj - The original object
 * @param updates - The updates to apply
 * @returns A new frozen object with updates
 * @example
 * ```ts
 * const original = deepFreeze({ a: 1, b: 2 });
 * const updated = updateImmutable(original, { a: 10 });
 * // original.a === 1, updated.a === 10
 * ```
 */
export function updateImmutable<T extends Record<string, unknown>>(
  obj: T,
  updates: Partial<T>
): Readonly<DeepReadonly<T>> {
  const changes: Array<{ path: string; oldValue: unknown; newValue: unknown }> = [];

  // Track changes
  for (const [key, value] of Object.entries(updates)) {
    if (obj[key] !== value) {
      changes.push({ path: key, oldValue: obj[key], newValue: value });
    }
  }

  const updated = { ...obj, ...updates };
  return deepFreeze(updated) as Readonly<DeepReadonly<T>>;
}

/**
 * Create an updated immutable object with change tracking
 *
 * @param obj - The original object
 * @param updates - The updates to apply
 * @returns An object containing the previous value, current value, and changes
 */
export function updateImmutableWithChanges<T extends Record<string, unknown>>(
  obj: T,
  updates: Partial<T>
): ImmutableUpdateResult<Readonly<DeepReadonly<T>>> {
  const changes: Array<{ path: string; oldValue: unknown; newValue: unknown }> = [];

  // Track changes
  for (const [key, value] of Object.entries(updates)) {
    if (obj[key] !== value) {
      changes.push({ path: key, oldValue: obj[key], newValue: value });
    }
  }

  const updated = { ...obj, ...updates };
  const frozen = deepFreeze(updated) as Readonly<DeepReadonly<T>>;

  return {
    previous: obj as Readonly<DeepReadonly<T>>,
    current: frozen,
    changes: Object.freeze(changes)
  };
}

/**
 * Merge multiple objects into an immutable object
 *
 * @param objects - Objects to merge (later objects override earlier ones)
 * @returns A new frozen merged object
 */
export function mergeImmutable<T extends Record<string, unknown>>(
  ...objects: Partial<T>[]
): DeepReadonly<T> {
  const merged = objects.reduce((acc, obj) => ({ ...acc, ...obj }), {} as T);
  return deepFreeze(merged) as DeepReadonly<T>;
}

/**
 * Immutable array operations
 */
export const ImmutableArray = {
  /**
   * Add an item to an immutable array
   */
  add<T>(arr: ReadonlyArray<T>, item: T): ReadonlyArray<T> {
    return Object.freeze([...arr, item]);
  },

  /**
   * Remove an item from an immutable array by index
   */
  remove<T>(arr: ReadonlyArray<T>, index: number): ReadonlyArray<T> {
    if (index < 0 || index >= arr.length) {
      return arr;
    }
    const newArr = [...arr];
    newArr.splice(index, 1);
    return Object.freeze(newArr);
  },

  /**
   * Update an item in an immutable array by index
   */
  update<T>(arr: ReadonlyArray<T>, index: number, item: T): ReadonlyArray<T> {
    if (index < 0 || index >= arr.length) {
      return arr;
    }
    const newArr = [...arr];
    newArr[index] = item;
    return Object.freeze(newArr);
  },

  /**
   * Filter an immutable array
   */
  filter<T>(arr: ReadonlyArray<T>, predicate: (item: T) => boolean): ReadonlyArray<T> {
    return Object.freeze(arr.filter(predicate));
  },

  /**
   * Map an immutable array
   */
  map<T, U>(arr: ReadonlyArray<T>, fn: (item: T, index: number) => U): ReadonlyArray<U> {
    return Object.freeze(arr.map(fn));
  }
};

/**
 * Immutable Map operations
 */
export const ImmutableMap = {
  /**
   * Set a key in an immutable Map
   */
  set<K, V>(map: ReadonlyMap<K, V>, key: K, value: V): ReadonlyMap<K, V> {
    const newMap = new Map(map);
    newMap.set(key, value);
    return Object.freeze(newMap) as ReadonlyMap<K, V>;
  },

  /**
   * Delete a key from an immutable Map
   */
  delete<K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> {
    const newMap = new Map(map);
    newMap.delete(key);
    return Object.freeze(newMap) as ReadonlyMap<K, V>;
  },

  /**
   * Update a value in an immutable Map
   */
  update<K, V>(
    map: ReadonlyMap<K, V>,
    key: K,
    updater: (value: V | undefined) => V
  ): ReadonlyMap<K, V> {
    const newMap = new Map(map);
    newMap.set(key, updater(newMap.get(key)));
    return Object.freeze(newMap) as ReadonlyMap<K, V>;
  }
};

/**
 * Immutable Set operations
 */
export const ImmutableSet = {
  /**
   * Add an item to an immutable Set
   */
  add<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
    const newSet = new Set(set);
    newSet.add(item);
    return Object.freeze(newSet) as ReadonlySet<T>;
  },

  /**
   * Delete an item from an immutable Set
   */
  delete<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
    const newSet = new Set(set);
    newSet.delete(item);
    return Object.freeze(newSet) as ReadonlySet<T>;
  }
};
