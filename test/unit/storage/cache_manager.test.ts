/**
 * Cache Manager Unit Tests
 *
 * 测试缓存管理器的核心功能
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { CacheManager, CachedStorage } from '../../../src/platform/services/storage/cache_manager.js';

describe('CacheManager', () => {
  let cache: CacheManager<{ value: string }>;

  beforeEach(() => {
    cache = new CacheManager({ maxSize: 5, ttl: 1000 });
  });

  describe('基本操作', () => {
    it('应该能够设置和获取缓存', () => {
      cache.set('key1', { value: 'test1' });
      const result = cache.get('key1');

      expect(result).toEqual({ value: 'test1' });
    });

    it('应该在缓存不存在时返回 null', () => {
      const result = cache.get('nonexistent');

      expect(result).toBeNull();
    });

    it('应该能够删除缓存', () => {
      cache.set('key1', { value: 'test1' });
      const deleted = cache.delete('key1');

      expect(deleted).toBe(true);
      expect(cache.get('key1')).toBeNull();
    });

    it('应该能够清空所有缓存', () => {
      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });

      cache.clear();

      expect(cache.size).toBe(0);
      expect(cache.get('key1')).toBeNull();
      expect(cache.get('key2')).toBeNull();
    });
  });

  describe('TTL 过期', () => {
    it('应该在 TTL 过期后返回 null', async () => {
      cache = new CacheManager({ maxSize: 10, ttl: 100 }); // 100ms TTL
      cache.set('key1', { value: 'test1' });

      // 等待 TTL 过期
      await new Promise(resolve => setTimeout(resolve, 150));

      expect(cache.get('key1')).toBeNull();
    });

    it('应该能够清理过期缓存', async () => {
      cache = new CacheManager({ maxSize: 10, ttl: 100 });
      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });

      // 等待 TTL 过期
      await new Promise(resolve => setTimeout(resolve, 150));

      const cleaned = cache.cleanup();

      expect(cleaned).toBe(2);
      expect(cache.size).toBe(0);
    });
  });

  describe('LRU 淘汰', () => {
    it('应该在缓存满时淘汰最少使用的条目', () => {
      cache = new CacheManager({ maxSize: 3, ttl: 60000 });

      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });
      cache.set('key3', { value: 'test3' });

      // 访问 key1 和 key3,让 key2 成为最少使用
      cache.get('key1');
      cache.get('key3');

      // 添加新条目,应该淘汰 key2
      cache.set('key4', { value: 'test4' });

      expect(cache.size).toBe(3);
      expect(cache.get('key1')).not.toBeNull();
      expect(cache.get('key2')).toBeNull(); // 被淘汰
      expect(cache.get('key3')).not.toBeNull();
      expect(cache.get('key4')).not.toBeNull();
    });
  });

  describe('统计信息', () => {
    it('应该正确统计缓存命中和未命中', () => {
      cache = new CacheManager({ maxSize: 10, ttl: 60000, enableStats: true });

      cache.set('key1', { value: 'test1' });

      cache.get('key1'); // 命中
      cache.get('key2'); // 未命中

      const stats = cache.getStats();

      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBe(50);
      expect(stats.totalAccess).toBe(2);
    });

    it('应该能够重置统计信息', () => {
      cache = new CacheManager({ maxSize: 10, enableStats: true });

      cache.set('key1', { value: 'test1' });
      cache.get('key1');

      cache.resetStats();

      const stats = cache.getStats();

      expect(stats.hits).toBe(0);
      expect(stats.misses).toBe(0);
    });
  });

  describe('批量操作', () => {
    it('应该能够批量设置缓存', () => {
      const entries = [
        { key: 'key1', data: { value: 'test1' } },
        { key: 'key2', data: { value: 'test2' } },
        { key: 'key3', data: { value: 'test3' } },
      ];

      cache.setMany(entries);

      expect(cache.get('key1')).toEqual({ value: 'test1' });
      expect(cache.get('key2')).toEqual({ value: 'test2' });
      expect(cache.get('key3')).toEqual({ value: 'test3' });
    });

    it('应该能够批量获取缓存', () => {
      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });
      cache.set('key3', { value: 'test3' });

      const result = cache.getMany(['key1', 'key2', 'key3']);

      expect(result.size).toBe(3);
      expect(result.get('key1')).toEqual({ value: 'test1' });
      expect(result.get('key2')).toEqual({ value: 'test2' });
      expect(result.get('key3')).toEqual({ value: 'test3' });
    });

    it('应该能够批量删除缓存', () => {
      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });
      cache.set('key3', { value: 'test3' });

      cache.deleteMany(['key1', 'key2']);

      expect(cache.get('key1')).toBeNull();
      expect(cache.get('key2')).toBeNull();
      expect(cache.get('key3')).not.toBeNull();
    });
  });

  describe('其他功能', () => {
    it('应该能够检查缓存是否存在', () => {
      cache.set('key1', { value: 'test1' });

      expect(cache.has('key1')).toBe(true);
      expect(cache.has('key2')).toBe(false);
    });

    it('应该能够获取所有缓存键', () => {
      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });
      cache.set('key3', { value: 'test3' });

      const keys = cache.keys();

      expect(keys).toEqual(expect.arrayContaining(['key1', 'key2', 'key3']));
      expect(keys.length).toBe(3);
    });

    it('应该能够获取所有缓存值', () => {
      cache.set('key1', { value: 'test1' });
      cache.set('key2', { value: 'test2' });

      const values = cache.values();

      expect(values).toEqual(expect.arrayContaining([
        { value: 'test1' },
        { value: 'test2' },
      ]));
    });

    it('应该能够预热缓存', () => {
      const entries = [
        { key: 'key1', data: { value: 'test1' } },
        { key: 'key2', data: { value: 'test2' } },
      ];

      cache.warmup(entries);

      expect(cache.get('key1')).toEqual({ value: 'test1' });
      expect(cache.get('key2')).toEqual({ value: 'test2' });
    });
  });
});

describe('CachedStorage', () => {
  let cache: CachedStorage;

  beforeEach(() => {
    cache = new CachedStorage({ maxSize: 10, ttl: 60000 });
  });

  describe('基本操作', () => {
    it('应该能够设置和获取缓存', () => {
      cache.set('key1', { value: 'test1' });
      const result = cache.get<{ value: string }>('key1');

      expect(result).toEqual({ value: 'test1' });
    });

    it('应该能够生成缓存键', () => {
      const key1 = CachedStorage.generateKey('collection1', 'id1');
      const key2 = CachedStorage.generateKey('collection2', 'id2');

      expect(key1).toBe('collection1:id1');
      expect(key2).toBe('collection2:id2');
    });

    it('应该能够预热缓存', () => {
      const items = [
        { collection: 'agents', id: 'agent1', data: { name: 'Agent 1' } },
        { collection: 'agents', id: 'agent2', data: { name: 'Agent 2' } },
      ];

      cache.warmup(items);

      const key1 = CachedStorage.generateKey('agents', 'agent1');
      const key2 = CachedStorage.generateKey('agents', 'agent2');

      expect(cache.get(key1)).toEqual({ name: 'Agent 1' });
      expect(cache.get(key2)).toEqual({ name: 'Agent 2' });
    });

    it('应该能够获取缓存统计信息', () => {
      cache.set('key1', { value: 'test1' });
      cache.get('key1');
      cache.get('key2'); // 未命中

      const stats = cache.getStats();

      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
    });
  });
});
