/**
 * Primitives System Integration Test
 *
 * Tests the complete primitives system including:
 * - Context Primitives
 * - Immutable Data Structures
 * - Enhanced Serialization
 * - Validation
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { rm, mkdir } from 'node:fs/promises';
import path from 'node:path';

// Test basic TypeScript compilation and module loading
describe('Primitives System', () => {
  const testDir = path.resolve('test/data/primitives_integration_test');

  beforeEach(async () => {
    await rm(testDir, { recursive: true, force: true });
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe('Module Loading', () => {
    it('should load context types', async () => {
      const typesModule = await import('../../../src/platform/types/context.js');
      expect(typesModule).toBeDefined();
    });

    it('should load immutable types', async () => {
      const typesModule = await import('../../../src/platform/types/immutable.js');
      expect(typesModule).toBeDefined();
    });
  });

  describe('Context Primitives', () => {
    it('should create and manage contexts', async () => {
      const { ContextPrimitives } = await import('../../../src/platform/core/context_primitives.js');

      const primitives = new ContextPrimitives({
        storageDir: testDir,
        logger: null
      });
      await primitives.ensureReady();

      // Create context
      const context = await primitives.createContext({
        name: 'test-context',
        initialData: { key1: 'value1' }
      });

      expect(context).toBeDefined();
      expect(context.id).toBeDefined();
      expect(context.name).toBe('test-context');
      expect(context.data.key1).toBe('value1');

      // Query context
      const result = await primitives.queryContext(context.id);
      expect(result.context).toBeDefined();
      expect(result.context?.id).toBe(context.id);

      // Update context
      const updated = await primitives.updateContext(context.id, {
        data: { key2: 'value2' }
      });
      expect(updated.data.key2).toBe('value2');

      // List contexts
      const contexts = await primitives.listContexts();
      expect(contexts.length).toBe(1);

      // Cleanup
      await primitives.deleteStorage();
    });

    it('should handle context hierarchies', async () => {
      const { ContextPrimitives } = await import('../../../src/platform/core/context_primitives.js');

      const primitives = new ContextPrimitives({
        storageDir: testDir,
        logger: null
      });
      await primitives.ensureReady();

      // Create parent context
      const parent = await primitives.createContext({
        name: 'parent-context'
      });

      // Create child context
      const child = await primitives.createContext({
        name: 'child-context',
        parentId: parent.id
      });

      expect(child.parentId).toBe(parent.id);

      // List children
      const children = await primitives.listContexts({ parentId: parent.id });
      expect(children.length).toBe(1);
      expect(children[0].id).toBe(child.id);

      // Cleanup
      await primitives.deleteStorage();
    });
  });

  describe('Immutable Utilities', () => {
    it('should create frozen objects', async () => {
      const { deepFreeze } = await import('../../../src/platform/utils/immutable.js');

      const obj = { a: 1, b: { c: 2 } };
      const frozen = deepFreeze(obj);

      expect(Object.isFrozen(frozen)).toBe(true);
      expect(Object.isFrozen(frozen.b)).toBe(true);
      expect(frozen.a).toBe(1);
    });

    it('should update immutably', async () => {
      const { deepFreeze, updateImmutable } = await import('../../../src/platform/utils/immutable.js');

      const original = deepFreeze({ a: 1, b: 2 });
      const updated = updateImmutable(original, { a: 10 });

      expect(updated.a).toBe(10);
      expect(original.a).toBe(1); // Original unchanged
      expect(Object.isFrozen(updated)).toBe(true);
    });

    it('should provide immutable array operations', async () => {
      const { ImmutableArray } = await import('../../../src/platform/utils/immutable.js');

      const arr = Object.freeze([1, 2, 3]);
      const updated = ImmutableArray.add(arr, 4);

      expect(updated).toEqual([1, 2, 3, 4]);
      expect(Object.isFrozen(updated)).toBe(true);
    });
  });

  describe('Enhanced Serialization', () => {
    it('should detect circular references', async () => {
      const { detectCycles } = await import('../../../src/platform/utils/serialization/enhanced_serialization.js');

      const obj: any = { a: 1 };
      obj.self = obj;

      const result = detectCycles(obj);
      expect(result.hasCycles).toBe(true);
      expect(result.cycles.length).toBeGreaterThan(0);
    });

    it('should serialize with version', async () => {
      const { serializeWithVersion, deserializeVersioned } = await import('../../../src/platform/utils/serialization/enhanced_serialization.js');

      const obj = { a: 1, b: 2 };
      const serialized = serializeWithVersion(obj, '1.0.0');

      expect(typeof serialized).toBe('string');

      const deserialized = deserializeVersioned(serialized);
      expect(deserialized).toEqual(obj);
    });

    it('should compute diffs', async () => {
      const { computeDiff } = await import('../../../src/platform/utils/serialization/enhanced_serialization.js');

      const prev = { a: 1, b: 2 };
      const curr = { a: 1, b: 3, c: 4 };

      const diff = computeDiff(curr, prev);
      expect(diff.length).toBe(2); // b changed, c added
    });
  });

  describe('Validation', () => {
    it('should validate strings', async () => {
      const { validateString } = await import('../../../src/platform/utils/validation/primitive_validators.js');

      const result = validateString('test', 'value', {
        minLength: 2,
        maxLength: 10
      });

      expect(result.valid).toBe(true);
    });

    it('should validate UUIDs', async () => {
      const { validateUUID } = await import('../../../src/platform/utils/validation/primitive_validators.js');

      const validResult = validateUUID('550e8400-e29b-41d4-a716-446655440000');
      expect(validResult.valid).toBe(true);

      const invalidResult = validateUUID('not-a-uuid');
      expect(invalidResult.valid).toBe(false);
    });

    it('should validate context creation input', async () => {
      const { validateContextCreationInput } = await import('../../../src/platform/utils/validation/primitive_validators.js');

      const result = validateContextCreationInput({
        name: 'test-context',
        initialData: { key: 'value' }
      });

      expect(result.valid).toBe(true);
    });

    it('should validate context update input', async () => {
      const { validateContextUpdateInput } = await import('../../../src/platform/utils/validation/primitive_validators.js');

      const result = validateContextUpdateInput({
        data: { key: 'value' },
        status: 'archived'
      });

      expect(result.valid).toBe(true);
    });
  });

  describe('Integration Scenarios', () => {
    it('should create context, validate, and serialize', async () => {
      const { ContextPrimitives } = await import('../../../src/platform/core/context_primitives.js');
      const { validateContextCreationInput } = await import('../../../src/platform/utils/validation/primitive_validators.js');
      const { serializeWithVersion } = await import('../../../src/platform/utils/serialization/enhanced_serialization.js');

      // Validate input
      const input = {
        name: 'integration-test',
        initialData: { test: true }
      };

      const validation = validateContextCreationInput(input);
      expect(validation.valid).toBe(true);

      // Create context
      const primitives = new ContextPrimitives({
        storageDir: testDir,
        logger: null
      });
      await primitives.ensureReady();

      const context = await primitives.createContext(input);
      expect(context).toBeDefined();

      // Serialize context
      const serialized = serializeWithVersion(context, '1.0.0');
      expect(typeof serialized).toBe('string');

      // Cleanup
      await primitives.deleteStorage();
    });

    it('should handle immutable context updates', async () => {
      const { ContextPrimitives } = await import('../../../src/platform/core/context_primitives.js');
      const { deepFreeze, updateImmutable } = await import('../../../src/platform/utils/immutable.js');

      const primitives = new ContextPrimitives({
        storageDir: testDir,
        logger: null
      });
      await primitives.ensureReady();

      // Create context with immutable data
      const context = await primitives.createContext({
        name: 'immutable-test',
        initialData: deepFreeze({ count: 0 })
      });

      // Update immutably
      const newData = updateImmutable(context.data, { count: 1 });
      expect(newData.count).toBe(1);
      expect(context.data.count).toBe(0); // Original unchanged

      // Apply to context
      const updated = await primitives.updateContext(context.id, {
        data: newData as any
      });
      expect(updated.data.count).toBe(1);

      // Cleanup
      await primitives.deleteStorage();
    });

    it('should track serialization performance', async () => {
      const { SerializationPerformanceMonitor } = await import('../../../src/platform/utils/serialization/enhanced_serialization.js');

      const monitor = new SerializationPerformanceMonitor();

      // Measure some operations
      const result = monitor.measure('test-operation', () => {
        return { data: 'test' };
      });

      expect(result.data).toBe('test');

      const stats = monitor.getStats('test-operation');
      expect(stats).toBeDefined();
      expect(stats?.count).toBe(1);
      expect(stats?.avg).toBeGreaterThan(0);
    });
  });
});
