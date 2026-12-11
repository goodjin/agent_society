/**
 * Enhanced Serialization Unit Tests
 */

import { describe, it, expect } from 'bun:test';
import {
  detectCycles,
  safeStringify,
  computeDiff,
  createIncrementalSnapshot,
  applyIncrementalSnapshot,
  serializeWithVersion,
  deserializeVersioned,
  serializeWithMetadata,
  deserializeWithMetadata,
  SerializationPerformanceMonitor
} from '../../../src/platform/utils/serialization/enhanced_serialization.js';

describe('Enhanced Serialization', () => {
  describe('detectCycles', () => {
    it('should detect no cycles in simple objects', () => {
      const obj = { a: 1, b: { c: 2 } };
      const result = detectCycles(obj);

      expect(result.hasCycles).toBe(false);
      expect(result.cycles).toHaveLength(0);
    });

    it('should detect circular references', () => {
      const obj: any = { a: 1 };
      obj.self = obj;

      const result = detectCycles(obj);

      expect(result.hasCycles).toBe(true);
      expect(result.cycles.length).toBeGreaterThan(0);
    });

    it('should detect indirect cycles', () => {
      const obj: any = { a: { b: {} } };
      obj.a.b.circular = obj;

      const result = detectCycles(obj);

      expect(result.hasCycles).toBe(true);
    });
  });

  describe('safeStringify', () => {
    it('should stringify normal objects', () => {
      const obj = { a: 1, b: 2 };
      const str = safeStringify(obj);

      expect(str).toBe('{"a":1,"b":2}');
    });

    it('should handle circular references', () => {
      const obj: any = { a: 1 };
      obj.self = obj;

      const str = safeStringify(obj);

      expect(str).toContain('[Circular]');
      expect(() => JSON.parse(str)).not.toThrow();
    });

    it('should format with spacing', () => {
      const obj = { a: 1, b: 2 };
      const str = safeStringify(obj, 2);

      expect(str).toContain('  ');
    });
  });

  describe('computeDiff', () => {
    it('should detect added properties', () => {
      const prev = { a: 1 };
      const curr = { a: 1, b: 2 };

      const diff = computeDiff(curr, prev);

      expect(diff).toHaveLength(1);
      expect(diff[0]).toEqual({
        path: 'b',
        value: 2,
        operation: 'add'
      });
    });

    it('should detect updated properties', () => {
      const prev = { a: 1 };
      const curr = { a: 2 };

      const diff = computeDiff(curr, prev);

      expect(diff).toHaveLength(1);
      expect(diff[0]).toEqual({
        path: 'a',
        value: 2,
        operation: 'update'
      });
    });

    it('should detect deleted properties', () => {
      const prev = { a: 1, b: 2 };
      const curr = { a: 1 };

      const diff = computeDiff(curr, prev);

      expect(diff).toHaveLength(1);
      expect(diff[0]).toEqual({
        path: 'b',
        value: undefined,
        operation: 'delete'
      });
    });

    it('should handle nested objects', () => {
      const prev = { a: { b: { c: 1 } } };
      const curr = { a: { b: { c: 2 } } };

      const diff = computeDiff(curr, prev);

      expect(diff).toHaveLength(1);
      expect(diff[0].path).toBe('a.b.c');
    });

    it('should handle arrays', () => {
      const prev = [1, 2, 3];
      const curr = [1, 2, 4];

      const diff = computeDiff(curr, prev);

      expect(diff).toHaveLength(1);
      expect(diff[0].path).toBe('[2]');
    });
  });

  describe('createIncrementalSnapshot', () => {
    it('should create snapshot with version', () => {
      const current = { a: 1, b: 2 };
      const previous = null;

      const snapshot = createIncrementalSnapshot(current, previous, 1);

      expect(snapshot.version).toBe(1);
      expect(snapshot.baseVersion).toBeUndefined();
      expect(snapshot.changes).toHaveLength(0);
    });

    it('should compute diff from previous', () => {
      const current = { a: 1, b: 2 };
      const previous = { a: 1 };

      const snapshot = createIncrementalSnapshot(current, previous, 2);

      expect(snapshot.version).toBe(2);
      expect(snapshot.baseVersion).toBe(1);
      expect(snapshot.changes.length).toBeGreaterThan(0);
    });

    it('should include timestamp', () => {
      const current = { a: 1 };
      const snapshot = createIncrementalSnapshot(current, null, 1);

      expect(snapshot.timestamp).toBeDefined();
      expect(new Date(snapshot.timestamp)).toBeValidDate();
    });
  });

  describe('applyIncrementalSnapshot', () => {
    it('should apply changes to base object', () => {
      const base = { a: 1 };
      const snapshot = {
        version: 2,
        changes: [
          { path: 'b', value: 2, operation: 'add' as const },
          { path: 'a', value: 10, operation: 'update' as const }
        ],
        timestamp: new Date().toISOString()
      };

      const result = applyIncrementalSnapshot(base, snapshot);

      expect(result.a).toBe(10);
      expect(result.b).toBe(2);
    });

    it('should handle deletions', () => {
      const base = { a: 1, b: 2 };
      const snapshot = {
        version: 2,
        changes: [
          { path: 'b', value: undefined, operation: 'delete' as const }
        ],
        timestamp: new Date().toISOString()
      };

      const result = applyIncrementalSnapshot(base, snapshot);

      expect(result.a).toBe(1);
      expect('b' in result).toBe(false);
    });
  });

  describe('serializeWithVersion', () => {
    it('should serialize with version', () => {
      const obj = { a: 1, b: 2 };
      const str = serializeWithVersion(obj, '1.0.0');

      const parsed = JSON.parse(str);
      expect(parsed.version).toBe('1.0.0');
      expect(parsed.data).toEqual(obj);
    });

    it('should include timestamp', () => {
      const obj = { a: 1 };
      const str = serializeWithVersion(obj, '1.0.0');

      const parsed = JSON.parse(str);
      expect(parsed.timestamp).toBeDefined();
    });
  });

  describe('deserializeVersioned', () => {
    it('should deserialize versioned data', () => {
      const obj = { a: 1, b: 2 };
      const str = serializeWithVersion(obj, '1.0.0');

      const data = deserializeVersioned(str);
      expect(data).toEqual(obj);
    });

    it('should validate version when provided', () => {
      const str = serializeWithVersion({ a: 1 }, '1.0.0');

      expect(() => deserializeVersioned(str, '2.0.0')).toThrow();
    });

    it('should skip validation when version not provided', () => {
      const str = serializeWithVersion({ a: 1 }, '1.0.0');

      expect(() => deserializeVersioned(str)).not.toThrow();
    });

    it('should throw on invalid JSON', () => {
      expect(() => deserializeVersioned('invalid json')).toThrow();
    });

    it('should throw on missing version field', () => {
      expect(() => deserializeVersioned(JSON.stringify({ data: {} }))).toThrow();
    });
  });

  describe('serializeWithMetadata', () => {
    it('should serialize with metadata', () => {
      const obj = { a: 1 };
      const str = serializeWithMetadata(obj, { source: 'test' });

      const parsed = JSON.parse(str);
      expect(parsed._meta.source).toBe('test');
      expect(parsed.data).toEqual(obj);
    });

    it('should include timestamp in metadata', () => {
      const obj = { a: 1 };
      const str = serializeWithMetadata(obj);

      const parsed = JSON.parse(str);
      expect(parsed._meta.timestamp).toBeDefined();
    });
  });

  describe('deserializeWithMetadata', () => {
    it('should deserialize with metadata', () => {
      const obj = { a: 1 };
      const str = serializeWithMetadata(obj, { source: 'test' });

      const { data, meta } = deserializeWithMetadata(str);

      expect(data).toEqual(obj);
      expect(meta.source).toBe('test');
    });

    it('should handle simple JSON without metadata', () => {
      const str = JSON.stringify({ a: 1 });

      const { data, meta } = deserializeWithMetadata(str);

      expect(data).toEqual({ a: 1 });
      expect(meta).toEqual({});
    });
  });

  describe('SerializationPerformanceMonitor', () => {
    it('should measure operations', () => {
      const monitor = new SerializationPerformanceMonitor();

      const result = monitor.measure('test', () => {
        return 42;
      });

      expect(result).toBe(42);

      const stats = monitor.getStats('test');
      expect(stats).toBeDefined();
      expect(stats?.count).toBe(1);
    });

    it('should calculate statistics', () => {
      const monitor = new SerializationPerformanceMonitor();

      for (let i = 0; i < 10; i++) {
        monitor.measure('test', () => i);
      }

      const stats = monitor.getStats('test');
      expect(stats?.count).toBe(10);
      expect(stats?.avg).toBeGreaterThan(0);
      expect(stats?.min).toBeGreaterThan(0);
      expect(stats?.max).toBeGreaterThanOrEqual(stats?.min ?? 0);
    });

    it('should clear measurements', () => {
      const monitor = new SerializationPerformanceMonitor();
      monitor.measure('test', () => 42);

      monitor.clear();

      const stats = monitor.getStats('test');
      expect(stats).toBeNull();
    });

    it('should print report', () => {
      const monitor = new SerializationPerformanceMonitor();
      monitor.measure('test', () => 42);

      expect(() => monitor.printReport()).not.toThrow();
    });
  });

  describe('integration', () => {
    it('should handle complex workflow', () => {
      const original = { users: [{ id: 1, name: 'Alice' }] };

      // Serialize with version
      const v1 = serializeWithVersion(original, '1.0.0');

      // Deserialize
      const data = deserializeVersioned(v1);

      // Create snapshot
      const snapshot = createIncrementalSnapshot(
        { users: [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }] },
        data,
        2
      );

      expect(snapshot.changes.length).toBeGreaterThan(0);
    });
  });
});
