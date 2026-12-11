/**
 * Immutable Utilities Unit Tests
 */

import { describe, it, expect } from 'bun:test';
import {
  deepFreeze,
  isFrozen,
  deepImmutable,
  updateImmutable,
  updateImmutableWithChanges,
  mergeImmutable,
  ImmutableArray,
  ImmutableMap,
  ImmutableSet
} from '../../../src/platform/utils/immutable.js';

describe('Immutable Utilities', () => {
  describe('deepFreeze', () => {
    it('should freeze simple objects', () => {
      const obj = { a: 1, b: 2 };
      const frozen = deepFreeze(obj);

      expect(isFrozen(frozen)).toBe(true);
      expect(Object.isFrozen(frozen)).toBe(true);
    });

    it('should freeze nested objects', () => {
      const obj = { a: 1, b: { c: 2 } };
      const frozen = deepFreeze(obj);

      expect(Object.isFrozen(frozen)).toBe(true);
      expect(Object.isFrozen(frozen.b)).toBe(true);
    });

    it('should freeze arrays', () => {
      const arr = [1, 2, 3];
      const frozen = deepFreeze(arr);

      expect(Object.isFrozen(frozen)).toBe(true);
    });

    it('should freeze nested arrays', () => {
      const arr = [1, [2, 3], { a: 4 }];
      const frozen = deepFreeze(arr);

      expect(Object.isFrozen(frozen)).toBe(true);
      expect(Object.isFrozen(frozen[1])).toBe(true);
      expect(Object.isFrozen(frozen[2])).toBe(true);
    });

    it('should return primitives as-is', () => {
      expect(deepFreeze(42)).toBe(42);
      expect(deepFreeze('test')).toBe('test');
      expect(deepFreeze(null)).toBe(null);
      expect(deepFreeze(undefined)).toBe(undefined);
    });

    it('should prevent modification in strict mode', () => {
      const obj = deepFreeze({ a: 1 });

      expect(() => {
        (obj as any).a = 2;
      }).toThrow();
    });
  });

  describe('isFrozen', () => {
    it('should return true for primitives', () => {
      expect(isFrozen(42)).toBe(true);
      expect(isFrozen('test')).toBe(true);
      expect(isFrozen(null)).toBe(true);
      expect(isFrozen(undefined)).toBe(true);
    });

    it('should return true for frozen objects', () => {
      const obj = Object.freeze({ a: 1 });
      expect(isFrozen(obj)).toBe(true);
    });

    it('should return false for unfrozen objects', () => {
      const obj = { a: 1 };
      expect(isFrozen(obj)).toBe(false);
    });
  });

  describe('deepImmutable', () => {
    it('should create a copy and freeze it', () => {
      const original = { a: 1, b: { c: 2 } };
      const immutable = deepImmutable(original);

      expect(immutable).toEqual(original);
      expect(Object.isFrozen(immutable)).toBe(true);
      expect(Object.isFrozen(immutable.b)).toBe(true);
    });

    it('should not affect the original object', () => {
      const original = { a: 1, b: { c: 2 } };
      const immutable = deepImmutable(original);

      original.a = 99;
      (original as any).b.c = 99;

      expect(immutable.a).toBe(1);
      expect((immutable as any).b.c).toBe(2);
    });
  });

  describe('updateImmutable', () => {
    it('should create updated frozen object', () => {
      const original = deepFreeze({ a: 1, b: 2 });
      const updated = updateImmutable(original, { a: 10 });

      expect(updated.a).toBe(10);
      expect(updated.b).toBe(2);
      expect(Object.isFrozen(updated)).toBe(true);
    });

    it('should not modify original', () => {
      const original = deepFreeze({ a: 1, b: 2 });
      const updated = updateImmutable(original, { a: 10 });

      expect(original.a).toBe(1);
    });

    it('should handle multiple updates', () => {
      const original = deepFreeze({ a: 1, b: 2, c: 3 });
      const updated = updateImmutable(original, { a: 10, b: 20 });

      expect(updated).toEqual({ a: 10, b: 20, c: 3 });
    });
  });

  describe('updateImmutableWithChanges', () => {
    it('should track changes', () => {
      const original = deepFreeze({ a: 1, b: 2 });
      const result = updateImmutableWithChanges(original, { a: 10 });

      expect(result.current.a).toBe(10);
      expect(result.previous.a).toBe(1);
      expect(result.changes).toHaveLength(1);
      expect(result.changes[0]).toEqual({
        path: 'a',
        oldValue: 1,
        newValue: 10
      });
    });

    it('should freeze changes array', () => {
      const original = deepFreeze({ a: 1 });
      const result = updateImmutableWithChanges(original, { a: 10 });

      expect(Object.isFrozen(result.changes)).toBe(true);
    });
  });

  describe('mergeImmutable', () => {
    it('should merge multiple objects', () => {
      const obj1 = { a: 1 };
      const obj2 = { b: 2 };
      const obj3 = { c: 3 };

      const merged = mergeImmutable(obj1, obj2, obj3);

      expect(merged).toEqual({ a: 1, b: 2, c: 3 });
      expect(Object.isFrozen(merged)).toBe(true);
    });

    it('should have later objects override earlier ones', () => {
      const obj1 = { a: 1, b: 2 };
      const obj2 = { b: 20, c: 30 };

      const merged = mergeImmutable(obj1, obj2);

      expect(merged.b).toBe(20);
    });
  });

  describe('ImmutableArray', () => {
    it('should add item', () => {
      const arr = Object.freeze([1, 2, 3]);
      const updated = ImmutableArray.add(arr, 4);

      expect(updated).toEqual([1, 2, 3, 4]);
      expect(Object.isFrozen(updated)).toBe(true);
    });

    it('should remove item', () => {
      const arr = Object.freeze([1, 2, 3, 4]);
      const updated = ImmutableArray.remove(arr, 2);

      expect(updated).toEqual([1, 2, 4]);
    });

    it('should update item', () => {
      const arr = Object.freeze([1, 2, 3]);
      const updated = ImmutableArray.update(arr, 1, 20);

      expect(updated).toEqual([1, 20, 3]);
    });

    it('should filter items', () => {
      const arr = Object.freeze([1, 2, 3, 4, 5]);
      const filtered = ImmutableArray.filter(arr, x => x % 2 === 0);

      expect(filtered).toEqual([2, 4]);
    });

    it('should map items', () => {
      const arr = Object.freeze([1, 2, 3]);
      const mapped = ImmutableArray.map(arr, x => x * 2);

      expect(mapped).toEqual([2, 4, 6]);
    });
  });

  describe('ImmutableMap', () => {
    it('should set value', () => {
      const map = Object.freeze(new Map([['a', 1]]));
      const updated = ImmutableMap.set(map, 'b', 2);

      expect(updated.get('a')).toBe(1);
      expect(updated.get('b')).toBe(2);
    });

    it('should delete value', () => {
      const map = Object.freeze(new Map([['a', 1], ['b', 2]]));
      const updated = ImmutableMap.delete(map, 'a');

      expect(updated.has('a')).toBe(false);
      expect(updated.get('b')).toBe(2);
    });

    it('should update value', () => {
      const map = Object.freeze(new Map([['a', 1]]));
      const updated = ImmutableMap.update(map, 'a', x => (x ?? 0) + 10);

      expect(updated.get('a')).toBe(11);
    });

    it('should update with new value', () => {
      const map = Object.freeze(new Map([['a', 1]]));
      const updated = ImmutableMap.update(map, 'b', () => 99);

      expect(updated.get('b')).toBe(99);
    });
  });

  describe('ImmutableSet', () => {
    it('should add value', () => {
      const set = Object.freeze(new Set([1, 2, 3]));
      const updated = ImmutableSet.add(set, 4);

      expect(updated.has(4)).toBe(true);
      expect(updated.has(1)).toBe(true);
    });

    it('should delete value', () => {
      const set = Object.freeze(new Set([1, 2, 3]));
      const updated = ImmutableSet.delete(set, 2);

      expect(updated.has(2)).toBe(false);
      expect(updated.has(1)).toBe(true);
    });
  });
});
