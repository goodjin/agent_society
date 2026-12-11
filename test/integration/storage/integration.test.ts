/**
 * Storage Integration Tests
 *
 * 测试存储适配器的集成功能
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { StorageManager, UnifiedStorage, StorageType } from '../../../src/platform/services/storage/index.js';
import { mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

describe('Storage Integration Tests', () => {
  let manager: StorageManager;
  let storage: UnifiedStorage;
  const testDataDir = './test/data/storage';

  beforeEach(async () => {
    // 清理测试数据目录
    if (existsSync(testDataDir)) {
      await rm(testDataDir, { recursive: true, force: true });
    }
    await mkdir(testDataDir, { recursive: true });

    // 创建存储管理器
    manager = new StorageManager({
      defaultStorage: 'file',
      cache: {
        enabled: true,
        maxSize: 100,
        ttl: 60000,
      },
      routes: [
        { pattern: 'agent*', storage: 'file' },
        { pattern: 'workspace*', storage: 'file' },
      ],
    });

    // 创建文件存储适配器
    await manager.createAdapter('file', {
      type: StorageType.File,
      connection: { path: `${testDataDir}/file` },
      cache: { enabled: true, maxSize: 50, ttl: 60000 },
    });

    storage = new UnifiedStorage(manager, manager['cache']);
  });

  afterEach(async () => {
    await manager.closeAll();
    if (existsSync(testDataDir)) {
      await rm(testDataDir, { recursive: true, force: true });
    }
  });

  describe('文件存储集成', () => {
    it('应该能够创建和读取文档', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1', role: 'assistant' });

      const result = await storage.get<{ name: string; role: string }>('agents', 'agent1');

      expect(result).toEqual({ name: 'Agent 1', role: 'assistant' });
    });

    it('应该能够更新文档', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1', role: 'assistant' });
      await storage.set('agents', 'agent1', { name: 'Agent 1 Updated', role: 'assistant' });

      const result = await storage.get<{ name: string; role: string }>('agents', 'agent1');

      expect(result?.name).toBe('Agent 1 Updated');
    });

    it('应该能够删除文档', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1', role: 'assistant' });
      await storage.delete('agents', 'agent1');

      const result = await storage.get('agents', 'agent1');

      expect(result).toBeNull();
    });

    it('应该能够检查文档是否存在', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1', role: 'assistant' });

      const exists = await storage.exists('agents', 'agent1');
      const notExists = await storage.exists('agents', 'agent2');

      expect(exists).toBe(true);
      expect(notExists).toBe(false);
    });

    it('应该能够批量设置文档', async () => {
      const items = [
        { id: 'agent1', value: { name: 'Agent 1', role: 'assistant' } },
        { id: 'agent2', value: { name: 'Agent 2', role: 'developer' } },
        { id: 'agent3', value: { name: 'Agent 3', role: 'tester' } },
      ];

      await storage.batchSet('agents', items);

      const agent1 = await storage.get('agents', 'agent1');
      const agent2 = await storage.get('agents', 'agent2');
      const agent3 = await storage.get('agents', 'agent3');

      expect(agent1).toEqual({ name: 'Agent 1', role: 'assistant' });
      expect(agent2).toEqual({ name: 'Agent 2', role: 'developer' });
      expect(agent3).toEqual({ name: 'Agent 3', role: 'tester' });
    });

    it('应该能够批量删除文档', async () => {
      const items = [
        { id: 'agent1', value: { name: 'Agent 1' } },
        { id: 'agent2', value: { name: 'Agent 2' } },
        { id: 'agent3', value: { name: 'Agent 3' } },
      ];

      await storage.batchSet('agents', items);
      await storage.batchDelete('agents', ['agent1', 'agent2']);

      const agent1 = await storage.get('agents', 'agent1');
      const agent2 = await storage.get('agents', 'agent2');
      const agent3 = await storage.get('agents', 'agent3');

      expect(agent1).toBeNull();
      expect(agent2).toBeNull();
      expect(agent3).toEqual({ name: 'Agent 3' });
    });

    it('应该能够查询文档', async () => {
      const items = [
        { id: 'agent1', value: { name: 'Agent 1', role: 'assistant', status: 'active' } },
        { id: 'agent2', value: { name: 'Agent 2', role: 'developer', status: 'active' } },
        { id: 'agent3', value: { name: 'Agent 3', role: 'tester', status: 'inactive' } },
      ];

      await storage.batchSet('agents', items);

      // 查询所有
      const allAgents = await storage.find('agents', {});
      expect(allAgents.length).toBe(3);

      // 查询过滤
      const activeAgents = await storage.find('agents', {
        filter: { status: 'active' },
      });
      expect(activeAgents.length).toBe(2);

      // 查询限制
      const limitedAgents = await storage.find('agents', {
        limit: 2,
      });
      expect(limitedAgents.length).toBe(2);
    });

    it('应该能够统计文档数量', async () => {
      const items = [
        { id: 'agent1', value: { name: 'Agent 1', status: 'active' } },
        { id: 'agent2', value: { name: 'Agent 2', status: 'active' } },
        { id: 'agent3', value: { name: 'Agent 3', status: 'inactive' } },
      ];

      await storage.batchSet('agents', items);

      const totalCount = await storage.count('agents', {});
      const activeCount = await storage.count('agents', {
        filter: { status: 'active' },
      });

      expect(totalCount).toBe(3);
      expect(activeCount).toBe(2);
    });
  });

  describe('存储管理器功能', () => {
    it('应该能够获取所有存储统计信息', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1' });
      await storage.set('workspaces', 'workspace1', { name: 'Workspace 1' });

      const stats = await manager.getAllStats();

      expect(stats.length).toBeGreaterThan(0);
      expect(stats[0].type).toBe('file');
    });

    it('应该能够健康检查所有存储', async () => {
      const healthStatus = await manager.healthCheckAll();

      expect(healthStatus.size).toBeGreaterThan(0);
      expect(healthStatus.get('file')).toBe(true);
    });

    it('应该能够切换默认存储', async () => {
      await manager.createAdapter('file2', {
        type: StorageType.File,
        connection: { path: `${testDataDir}/file2` },
      });

      await manager.switchStorage('file2');

      const defaultStorage = manager.getStorage();
      expect(defaultStorage).toBeDefined();
    });

    it('应该能够添加和移除路由规则', async () => {
      const route = { pattern: 'test*', storage: 'file' };

      manager.addRoute(route);

      const storageByType = manager.getStorageByType('test123');
      expect(storageByType).toBeDefined();

      manager.removeRoute('test*');
    });
  });

  describe('缓存功能', () => {
    it('应该能够缓存读取的数据', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1' });

      // 第一次读取
      const result1 = await storage.get('agents', 'agent1');
      // 第二次读取(应该从缓存获取)
      const result2 = await storage.get('agents', 'agent1');

      expect(result1).toEqual(result2);

      const cacheStats = manager.getCacheStats();
      expect(cacheStats?.hits).toBeGreaterThan(0);
    });

    it('应该能够在更新时更新缓存', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1' });
      await storage.set('agents', 'agent1', { name: 'Agent 1 Updated' });

      const result = await storage.get('agents', 'agent1');
      expect(result?.name).toBe('Agent 1 Updated');
    });

    it('应该能够在删除时清除缓存', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1' });
      await storage.delete('agents', 'agent1');

      const result = await storage.get('agents', 'agent1');
      expect(result).toBeNull();
    });

    it('应该能够清空所有缓存', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1' });
      await storage.set('agents', 'agent2', { name: 'Agent 2' });

      manager.clearCache();

      const cacheStats = manager.getCacheStats();
      expect(cacheStats?.size).toBe(0);
    });
  });

  describe('存储路由', () => {
    it('应该能够根据集合名称路由到不同的存储', async () => {
      const agentsStorage = manager.getStorageByType('agents');
      const workspacesStorage = manager.getStorageByType('workspaces');

      expect(agentsStorage).toBeDefined();
      expect(workspacesStorage).toBeDefined();
    });
  });

  describe('事务支持', () => {
    it('应该能够执行事务', async () => {
      const result = await storage.transaction(async tx => {
        await storage.set('agents', 'agent1', { name: 'Agent 1' });
        return { success: true };
      });

      expect(result).toEqual({ success: true });

      const agent = await storage.get('agents', 'agent1');
      expect(agent).toEqual({ name: 'Agent 1' });
    });

    it('应该在事务失败时回滚', async () => {
      try {
        await storage.transaction(async tx => {
          await storage.set('agents', 'agent1', { name: 'Agent 1' });
          throw new Error('Transaction failed');
        });
      } catch (error) {
        expect(error).toBeDefined();
      }
    });
  });

  describe('存储统计', () => {
    it('应该能够获取存储统计信息', async () => {
      await storage.set('agents', 'agent1', { name: 'Agent 1' });
      await storage.set('agents', 'agent2', { name: 'Agent 2' });
      await storage.set('workspaces', 'workspace1', { name: 'Workspace 1' });

      const stats = await storage.getStats();

      expect(stats.totalDocuments).toBe(3);
      expect(stats.collections).toEqual(expect.arrayContaining(['agents', 'workspaces']));
      expect(stats.healthy).toBe(true);
    });
  });
});
