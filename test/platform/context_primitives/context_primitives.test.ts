/**
 * Context Primitives Unit Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ContextPrimitives } from '../../../src/platform/core/context_primitives.js';

describe('ContextPrimitives', () => {
  const testDir = path.resolve('test/data/context_primitives_test');
  let primitives: ContextPrimitives;

  beforeEach(async () => {
    await rm(testDir, { recursive: true, force: true });
    await mkdir(testDir, { recursive: true });
    primitives = new ContextPrimitives({
      storageDir: testDir,
      logger: console
    });
    await primitives.ensureReady();
  });

  afterEach(async () => {
    await primitives.deleteStorage();
    await rm(testDir, { recursive: true, force: true });
  });

  describe('createContext', () => {
    it('should create a context with minimal input', async () => {
      const context = await primitives.createContext({
        name: 'test-context'
      });

      expect(context).toBeDefined();
      expect(context.id).toBeDefined();
      expect(context.name).toBe('test-context');
      expect(context.data).toEqual({});
      expect(context.status).toBe('active');
      expect(context.parentId).toBeNull();
    });

    it('should create a context with initial data', async () => {
      const initialData = { key1: 'value1', key2: 42 };
      const context = await primitives.createContext({
        name: 'test-context',
        initialData
      });

      expect(context.data).toEqual(initialData);
    });

    it('should create a context with parent', async () => {
      const parent = await primitives.createContext({
        name: 'parent-context'
      });

      const child = await primitives.createContext({
        name: 'child-context',
        parentId: parent.id
      });

      expect(child.parentId).toBe(parent.id);
    });

    it('should reject invalid parent ID', async () => {
      await expect(
        primitives.createContext({
          name: 'child-context',
          parentId: randomUUID()
        })
      ).rejects.toThrow();
    });

    it('should create a context with metadata', async () => {
      const metadata = { source: 'test', priority: 1 };
      const context = await primitives.createContext({
        name: 'test-context',
        metadata
      });

      expect(context.metadata).toEqual(metadata);
    });
  });

  describe('queryContext', () => {
    it('should return null for non-existent context', async () => {
      const result = await primitives.queryContext(randomUUID());
      expect(result.context).toBeNull();
      expect(result.error).toBeDefined();
    });

    it('should return existing context', async () => {
      const created = await primitives.createContext({
        name: 'test-context'
      });

      const result = await primitives.queryContext(created.id);
      expect(result.context).toBeDefined();
      expect(result.context?.id).toBe(created.id);
    });
  });

  describe('updateContext', () => {
    it('should update context data', async () => {
      const context = await primitives.createContext({
        name: 'test-context',
        initialData: { key1: 'value1' }
      });

      const updated = await primitives.updateContext(context.id, {
        data: { key2: 'value2' }
      });

      expect(updated.data).toEqual({ key1: 'value1', key2: 'value2' });
    });

    it('should update context status', async () => {
      const context = await primitives.createContext({
        name: 'test-context'
      });

      const updated = await primitives.updateContext(context.id, {
        status: 'archived'
      });

      expect(updated.status).toBe('archived');
    });

    it('should merge metadata', async () => {
      const context = await primitives.createContext({
        name: 'test-context',
        metadata: { key1: 'value1' }
      });

      const updated = await primitives.updateContext(context.id, {
        metadata: { key2: 'value2' }
      });

      expect(updated.metadata).toEqual({ key1: 'value1', key2: 'value2' });
    });

    it('should reject update for non-existent context', async () => {
      await expect(
        primitives.updateContext(randomUUID(), { data: {} })
      ).rejects.toThrow();
    });
  });

  describe('archiveContext', () => {
    it('should archive a context', async () => {
      const context = await primitives.createContext({
        name: 'test-context'
      });

      const archived = await primitives.archiveContext(context.id);
      expect(archived.status).toBe('archived');
    });
  });

  describe('destroyContext', () => {
    it('should destroy a context', async () => {
      const context = await primitives.createContext({
        name: 'test-context'
      });

      const destroyed = await primitives.destroyContext(context.id);
      expect(destroyed).toBe(true);

      const result = await primitives.queryContext(context.id);
      expect(result.context).toBeNull();
    });

    it('should return false for non-existent context', async () => {
      const destroyed = await primitives.destroyContext(randomUUID());
      expect(destroyed).toBe(false);
    });

    it('should reject destroying context with children', async () => {
      const parent = await primitives.createContext({
        name: 'parent-context'
      });

      await primitives.createContext({
        name: 'child-context',
        parentId: parent.id
      });

      await expect(primitives.destroyContext(parent.id)).rejects.toThrow();
    });
  });

  describe('listContexts', () => {
    beforeEach(async () => {
      await primitives.createContext({ name: 'context-1' });
      await primitives.createContext({ name: 'context-2' });
      await primitives.createContext({ name: 'context-3' });
    });

    it('should list all contexts', async () => {
      const contexts = await primitives.listContexts();
      expect(contexts.length).toBe(3);
    });

    it('should filter by status', async () => {
      const context = await primitives.createContext({ name: 'context-4' });
      await primitives.archiveContext(context.id);

      const activeContexts = await primitives.listContexts({ status: 'active' });
      const archivedContexts = await primitives.listContexts({ status: 'archived' });

      expect(activeContexts.length).toBe(3);
      expect(archivedContexts.length).toBe(1);
    });

    it('should filter by parent', async () => {
      const parent = await primitives.createContext({ name: 'parent' });
      await primitives.createContext({ name: 'child-1', parentId: parent.id });
      await primitives.createContext({ name: 'child-2', parentId: parent.id });

      const children = await primitives.listContexts({ parentId: parent.id });
      expect(children.length).toBe(2);
    });

    it('should apply pagination', async () => {
      const contexts = await primitives.listContexts({ limit: 2, offset: 0 });
      expect(contexts.length).toBe(2);
    });

    it('should sort by creation time', async () => {
      const contexts = await primitives.listContexts();
      expect(contexts[0].createdAt >= contexts[1].createdAt).toBe(true);
    });
  });

  describe('persistence', () => {
    it('should persist contexts to disk', async () => {
      await primitives.createContext({ name: 'context-1' });
      await primitives.createContext({ name: 'context-2' });

      // Create new instance with same storage
      const newPrimitives = new ContextPrimitives({
        storageDir: testDir,
        logger: console
      });
      await newPrimitives.loadIfExists();

      const contexts = await newPrimitives.listContexts();
      expect(contexts.length).toBe(2);
    });

    it('should handle corrupted data gracefully', async () => {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(
        path.join(testDir, 'contexts.json'),
        'invalid json{{',
        'utf8'
      );

      const newPrimitives = new ContextPrimitives({
        storageDir: testDir,
        logger: console
      });
      await newPrimitives.loadIfExists();

      const contexts = await newPrimitives.listContexts();
      expect(contexts.length).toBe(0);
    });
  });

  describe('getCountByStatus', () => {
    it('should return correct counts', async () => {
      await primitives.createContext({ name: 'context-1' });
      await primitives.createContext({ name: 'context-2' });

      const context = await primitives.createContext({ name: 'context-3' });
      await primitives.archiveContext(context.id);

      const counts = primitives.getCountByStatus();
      expect(counts.active).toBe(2);
      expect(counts.archived).toBe(1);
    });
  });
});
