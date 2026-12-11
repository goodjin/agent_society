/**
 * Storage Manager
 *
 * 统一的存储管理器,支持多种存储后端、动态切换、存储路由等功能
 * 提供统一的访问接口,管理存储适配器的生命周期
 *
 * @module platform/services/storage/storage_manager
 */

import type {
  Storage,
  StorageAdapter,
  StorageConfig,
  StorageType,
  StorageStats,
  Query,
  Transaction,
} from './storage_interface.js';
import { CachedStorage } from './cache_manager.js';
import { SQLiteAdapter } from './adapters/sqlite_adapter.js';
import { FileStorageAdapter } from './adapters/file_adapter.js';

/**
 * 存储路由规则接口
 */
export interface StorageRoute {
  /** 数据类型模式(支持通配符) */
  pattern: string;
  /** 目标存储名称 */
  storage: string;
  /** 是否只读 */
  readonly?: boolean;
}

/**
 * 存储管理器配置接口
 */
export interface StorageManagerConfig {
  /** 默认存储名称 */
  defaultStorage?: string;
  /** 缓存配置 */
  cache?: {
    enabled?: boolean;
    maxSize?: number;
    ttl?: number;
  };
  /** 存储路由规则 */
  routes?: StorageRoute[];
}

/**
 * 存储管理器类
 * 统一管理多个存储适配器
 */
export class StorageManager {
  private adapters = new Map<string, StorageAdapter>();
  private defaultAdapter: string;
  private cache?: CachedStorage;
  private routes: StorageRoute[] = [];

  constructor(config: StorageManagerConfig = {}) {
    this.defaultAdapter = config.defaultStorage || 'default';

    // 初始化缓存
    if (config.cache?.enabled !== false) {
      this.cache = new CachedStorage({
        maxSize: config.cache?.maxSize || 1000,
        ttl: config.cache?.ttl || 60000,
      });
    }

    // 初始化路由规则
    this.routes = config.routes || [];
  }

  /**
   * 注册存储适配器
   * @param name 存储名称
   * @param adapter 存储适配器实例
   */
  registerAdapter(name: string, adapter: StorageAdapter): void {
    this.adapters.set(name, adapter);
  }

  /**
   * 创建并注册存储适配器
   * @param name 存储名称
   * @param config 存储配置
   */
  async createAdapter(name: string, config: StorageConfig): Promise<void> {
    const adapter = this.createAdapterFactory(config);
    await adapter.connect();
    this.registerAdapter(name, adapter);
  }

  /**
   * 注销存储适配器
   * @param name 存储名称
   */
  async unregisterAdapter(name: string): Promise<void> {
    const adapter = this.adapters.get(name);
    if (adapter) {
      await adapter.disconnect();
      this.adapters.delete(name);
    }
  }

  /**
   * 获取存储实例
   * @param name 存储名称,默认使用默认存储
   * @returns 存储适配器实例
   */
  getStorage(name?: string): Storage {
    const storageName = name || this.defaultAdapter;
    const adapter = this.adapters.get(storageName);

    if (!adapter) {
      throw new Error(`Storage adapter '${storageName}' not found`);
    }

    return adapter;
  }

  /**
   * 根据数据类型获取存储实例
   * @param collection 集合名称(数据类型)
   * @returns 存储适配器实例
   */
  getStorageByType(collection: string): Storage {
    // 查找匹配的路由规则
    const route = this.routes.find(r => this.matchPattern(collection, r.pattern));

    if (route) {
      return this.getStorage(route.storage);
    }

    // 使用默认存储
    return this.getStorage();
  }

  /**
   * 切换默认存储
   * @param name 存储名称
   */
  async switchStorage(name: string): Promise<void> {
    if (!this.adapters.has(name)) {
      throw new Error(`Storage adapter '${name}' not found`);
    }

    this.defaultAdapter = name;
  }

  /**
   * 获取所有存储统计信息
   * @returns 存储统计信息数组
   */
  async getAllStats(): Promise<StorageStats[]> {
    const stats: StorageStats[] = [];

    for (const [name, adapter] of this.adapters.entries()) {
      try {
        const adapterStats = await adapter.getStats();
        stats.push({
          ...adapterStats,
          name,
        } as StorageStats);
      } catch (error) {
        // 跳过获取统计信息失败的存储
        console.error(`Failed to get stats for storage '${name}':`, error);
      }
    }

    return stats;
  }

  /**
   * 健康检查所有存储
   * @returns 健康状态映射
   */
  async healthCheckAll(): Promise<Map<string, boolean>> {
    const healthStatus = new Map<string, boolean>();

    for (const [name, adapter] of this.adapters.entries()) {
      try {
        const healthy = await adapter.healthCheck();
        healthStatus.set(name, healthy);
      } catch {
        healthStatus.set(name, false);
      }
    }

    return healthStatus;
  }

  /**
   * 关闭所有存储连接
   */
  async closeAll(): Promise<void> {
    const closePromises: Promise<void>[] = [];

    for (const adapter of this.adapters.values()) {
      closePromises.push(adapter.disconnect());
    }

    await Promise.all(closePromises);
    this.adapters.clear();

    // 清空缓存
    if (this.cache) {
      this.cache.clear();
    }
  }

  /**
   * 添加路由规则
   * @param route 路由规则
   */
  addRoute(route: StorageRoute): void {
    this.routes.push(route);
  }

  /**
   * 移除路由规则
   * @param pattern 路由模式
   */
  removeRoute(pattern: string): void {
    this.routes = this.routes.filter(r => r.pattern !== pattern);
  }

  /**
   * 获取缓存统计信息
   * @returns 缓存统计信息
   */
  getCacheStats() {
    return this.cache?.getStats();
  }

  /**
   * 清空缓存
   */
  clearCache(): void {
    if (this.cache) {
      this.cache.clear();
    }
  }

  /**
   * 获取存储适配器工厂
   * @param config 存储配置
   * @returns 存储适配器实例
   */
  private createAdapterFactory(config: StorageConfig): StorageAdapter {
    switch (config.type) {
      case 'sqlite':
        return new SQLiteAdapter(config);
      case 'file':
        return new FileStorageAdapter(config);
      default:
        throw new Error(`Unsupported storage type: ${config.type}`);
    }
  }

  /**
   * 匹配路由模式
   * @param collection 集合名称
   * @param pattern 路由模式
   * @returns 是否匹配
   */
  private matchPattern(collection: string, pattern: string): boolean {
    // 支持通配符匹配
    const regexPattern = pattern
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    const regex = new RegExp(`^${regexPattern}$`);
    return regex.test(collection);
  }
}

/**
 * 统一存储接口
 * 提供简化的访问方法,自动处理缓存和路由
 */
export class UnifiedStorage implements Storage {
  private manager: StorageManager;
  private cache?: CachedStorage;

  constructor(manager: StorageManager, cache?: CachedStorage) {
    this.manager = manager;
    this.cache = cache;
  }

  /**
   * 获取单个文档
   */
  async get<T>(collection: string, id: string): Promise<T | null> {
    // 检查缓存
    if (this.cache) {
      const cacheKey = CachedStorage.generateKey(collection, id);
      const cached = this.cache.get<T>(cacheKey);
      if (cached !== null) {
        return cached;
      }
    }

    // 从存储获取
    const storage = this.manager.getStorageByType(collection);
    const data = await storage.get<T>(collection, id);

    // 写入缓存
    if (this.cache && data !== null) {
      const cacheKey = CachedStorage.generateKey(collection, id);
      this.cache.set(cacheKey, data);
    }

    return data;
  }

  /**
   * 设置单个文档
   */
  async set<T>(collection: string, id: string, value: T): Promise<void> {
    const storage = this.manager.getStorageByType(collection);
    await storage.set(collection, id, value);

    // 更新缓存
    if (this.cache) {
      const cacheKey = CachedStorage.generateKey(collection, id);
      this.cache.set(cacheKey, value);
    }
  }

  /**
   * 删除单个文档
   */
  async delete(collection: string, id: string): Promise<void> {
    const storage = this.manager.getStorageByType(collection);
    await storage.delete(collection, id);

    // 删除缓存
    if (this.cache) {
      const cacheKey = CachedStorage.generateKey(collection, id);
      this.cache.delete(cacheKey);
    }
  }

  /**
   * 检查文档是否存在
   */
  async exists(collection: string, id: string): Promise<boolean> {
    const storage = this.manager.getStorageByType(collection);
    return storage.exists(collection, id);
  }

  /**
   * 查询文档列表
   */
  async find<T>(collection: string, query: Query): Promise<T[]> {
    const storage = this.manager.getStorageByType(collection);
    return storage.find<T>(collection, query);
  }

  /**
   * 统计文档数量
   */
  async count(collection: string, query: Query): Promise<number> {
    const storage = this.manager.getStorageByType(collection);
    return storage.count(collection, query);
  }

  /**
   * 批量设置文档
   */
  async batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void> {
    const storage = this.manager.getStorageByType(collection);
    await storage.batchSet(collection, items);

    // 批量更新缓存
    if (this.cache) {
      for (const item of items) {
        const cacheKey = CachedStorage.generateKey(collection, item.id);
        this.cache.set(cacheKey, item.value);
      }
    }
  }

  /**
   * 批量删除文档
   */
  async batchDelete(collection: string, ids: string[]): Promise<void> {
    const storage = this.manager.getStorageByType(collection);
    await storage.batchDelete(collection, ids);

    // 批量删除缓存
    if (this.cache) {
      for (const id of ids) {
        const cacheKey = CachedStorage.generateKey(collection, id);
        this.cache.delete(cacheKey);
      }
    }
  }

  /**
   * 执行事务
   */
  async transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    // 事务暂时不支持跨存储,使用默认存储
    const storage = this.manager.getStorage();
    return storage.transaction(callback);
  }

  /**
   * 获取存储统计信息
   */
  async getStats(): Promise<StorageStats> {
    // 返回默认存储的统计信息
    const storage = this.manager.getStorage();
    return storage.getStats();
  }
}

/**
 * 默认存储路由配置
 */
export const DEFAULT_ROUTES: StorageRoute[] = [
  { pattern: 'agent*', storage: 'sqlite' },
  { pattern: 'workspace*', storage: 'sqlite' },
  { pattern: 'task*', storage: 'sqlite' },
  { pattern: 'artifact*', storage: 'file' },
  { pattern: 'log*', storage: 'file' },
];
