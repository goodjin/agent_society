/**
 * Cache Manager
 *
 * 提供统一的缓存管理功能,支持 LRU 缓存淘汰策略
 * 优化存储层性能,减少后端访问次数
 *
 * @module platform/services/storage/cache_manager
 */

/**
 * 缓存条目接口
 */
interface CacheEntry<T> {
  /** 缓存数据 */
  data: T;
  /** 访问时间戳 */
  lastAccess: number;
  /** 创建时间戳 */
  createdAt: number;
  /** 访问次数 */
  hitCount: number;
}

/**
 * 缓存配置接口
 */
export interface CacheConfig {
  /** 最大缓存大小(条目数) */
  maxSize?: number;
  /** 缓存过期时间(毫秒) */
  ttl?: number;
  /** 是否启用统计 */
  enableStats?: boolean;
}

/**
 * 缓存统计信息接口
 */
export interface CacheStats {
  /** 缓存命中次数 */
  hits: number;
  /** 缓存未命中次数 */
  misses: number;
  /** 当前缓存大小 */
  size: number;
  /** 缓存命中率(%) */
  hitRate: number;
  /** 总访问次数 */
  totalAccess: number;
}

/**
 * 缓存管理器类
 * 实现带有 TTL 的 LRU 缓存
 */
export class CacheManager<T = unknown> {
  private cache = new Map<string, CacheEntry<T>>();
  private readonly maxSize: number;
  private readonly ttl: number;
  private readonly enableStats: boolean;
  private stats = {
    hits: 0,
    misses: 0,
  };

  constructor(config: CacheConfig = {}) {
    this.maxSize = config.maxSize || 1000;
    this.ttl = config.ttl || 60000; // 默认 60 秒
    this.enableStats = config.enableStats ?? true;
  }

  /**
   * 获取缓存项
   * @param key 缓存键
   * @returns 缓存数据,不存在或过期则返回 null
   */
  get(key: string): T | null {
    const entry = this.cache.get(key);

    if (!entry) {
      if (this.enableStats) {
        this.stats.misses++;
      }
      return null;
    }

    // 检查是否过期
    const now = Date.now();
    if (this.ttl > 0 && now - entry.createdAt > this.ttl) {
      this.cache.delete(key);
      if (this.enableStats) {
        this.stats.misses++;
      }
      return null;
    }

    // 更新访问时间和次数
    entry.lastAccess = now;
    entry.hitCount++;

    if (this.enableStats) {
      this.stats.hits++;
    }

    return entry.data;
  }

  /**
   * 设置缓存项
   * @param key 缓存键
   * @param data 缓存数据
   */
  set(key: string, data: T): void {
    // 如果缓存已满,删除最旧的条目(LRU)
    if (this.cache.size >= this.maxSize && !this.cache.has(key)) {
      this.evictLRU();
    }

    const now = Date.now();
    const entry = this.cache.get(key);

    if (entry) {
      // 更新现有条目
      entry.data = data;
      entry.lastAccess = now;
      entry.hitCount++;
    } else {
      // 创建新条目
      this.cache.set(key, {
        data,
        lastAccess: now,
        createdAt: now,
        hitCount: 0,
      });
    }
  }

  /**
   * 删除缓存项
   * @param key 缓存键
   * @returns 是否删除成功
   */
  delete(key: string): boolean {
    return this.cache.delete(key);
  }

  /**
   * 清空所有缓存
   */
  clear(): void {
    this.cache.clear();
    if (this.enableStats) {
      this.stats.hits = 0;
      this.stats.misses = 0;
    }
  }

  /**
   * 检查缓存项是否存在且未过期
   * @param key 缓存键
   * @returns 是否存在
   */
  has(key: string): boolean {
    const entry = this.cache.get(key);

    if (!entry) {
      return false;
    }

    // 检查是否过期
    const now = Date.now();
    if (this.ttl > 0 && now - entry.createdAt > this.ttl) {
      this.cache.delete(key);
      return false;
    }

    return true;
  }

  /**
   * 批量设置缓存项
   * @param entries 缓存条目数组
   */
  setMany(entries: Array<{ key: string; data: T }>): void {
    for (const { key, data } of entries) {
      this.set(key, data);
    }
  }

  /**
   * 批量获取缓存项
   * @param keys 缓存键数组
   * @returns 缓存数据映射
   */
  getMany(keys: string[]): Map<string, T> {
    const result = new Map<string, T>();

    for (const key of keys) {
      const data = this.get(key);
      if (data !== null) {
        result.set(key, data);
      }
    }

    return result;
  }

  /**
   * 批量删除缓存项
   * @param keys 缓存键数组
   */
  deleteMany(keys: string[]): void {
    for (const key of keys) {
      this.cache.delete(key);
    }
  }

  /**
   * 清理过期缓存项
   * @returns 清理的条目数
   */
  cleanup(): number {
    let cleaned = 0;
    const now = Date.now();

    for (const [key, entry] of this.cache.entries()) {
      if (this.ttl > 0 && now - entry.createdAt > this.ttl) {
        this.cache.delete(key);
        cleaned++;
      }
    }

    return cleaned;
  }

  /**
   * 获取缓存统计信息
   * @returns 缓存统计信息
   */
  getStats(): CacheStats {
    const totalAccess = this.stats.hits + this.stats.misses;
    const hitRate = totalAccess > 0 ? (this.stats.hits / totalAccess) * 100 : 0;

    return {
      hits: this.stats.hits,
      misses: this.stats.misses,
      size: this.cache.size,
      hitRate,
      totalAccess,
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats.hits = 0;
    this.stats.misses = 0;
  }

  /**
   * 获取当前缓存大小
   */
  get size(): number {
    return this.cache.size;
  }

  /**
   * 获取所有缓存键
   */
  keys(): string[] {
    return Array.from(this.cache.keys());
  }

  /**
   * 获取所有缓存值
   */
  values(): T[] {
    return Array.from(this.cache.values()).map(entry => entry.data);
  }

  /**
   * 预热缓存
   * @param entries 预热数据
   */
  warmup(entries: Array<{ key: string; data: T }>): void {
    for (const { key, data } of entries) {
      if (!this.cache.has(key)) {
        this.set(key, data);
      }
    }
  }

  /**
   * LRU 淘汰策略
   * 删除最少使用的缓存条目
   */
  private evictLRU(): void {
    let oldestKey: string | null = null;
    let oldestAccess = Infinity;
    let lowestHitCount = Infinity;

    for (const [key, entry] of this.cache.entries()) {
      // 优先比较访问时间,如果时间相同则比较访问次数
      if (entry.lastAccess < oldestAccess ||
          (entry.lastAccess === oldestAccess && entry.hitCount < lowestHitCount)) {
        oldestAccess = entry.lastAccess;
        lowestHitCount = entry.hitCount;
        oldestKey = key;
      }
    }

    if (oldestKey) {
      this.cache.delete(oldestKey);
    }
  }

  /**
   * LFU 淘汰策略(可选)
   * 删除访问频率最低的缓存条目
   */
  private evictLFU(): void {
    let lowestKey: string | null = null;
    let lowestHitCount = Infinity;

    for (const [key, entry] of this.cache.entries()) {
      if (entry.hitCount < lowestHitCount) {
        lowestHitCount = entry.hitCount;
        lowestKey = key;
      }
    }

    if (lowestKey) {
      this.cache.delete(lowestKey);
    }
  }
}

/**
 * 存储缓存包装器
 * 为存储层添加缓存功能
 */
export class CachedStorage {
  private cache: CacheManager<unknown>;

  constructor(config: CacheConfig = {}) {
    this.cache = new CacheManager<unknown>(config);
  }

  /**
   * 获取缓存数据
   */
  get<T>(key: string): T | null {
    return this.cache.get(key) as T | null;
  }

  /**
   * 设置缓存数据
   */
  set<T>(key: string, data: T): void {
    this.cache.set(key, data);
  }

  /**
   * 删除缓存数据
   */
  delete(key: string): void {
    this.cache.delete(key);
  }

  /**
   * 清空缓存
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * 获取缓存统计信息
   */
  getStats(): CacheStats {
    return this.cache.getStats();
  }

  /**
   * 生成缓存键
   * @param collection 集合名称
   * @param id 文档ID
   * @returns 缓存键
   */
  static generateKey(collection: string, id: string): string {
    return `${collection}:${id}`;
  }

  /**
   * 批量预热缓存
   */
  warmup<T>(items: Array<{ collection: string; id: string; data: T }>): void {
    for (const item of items) {
      const key = CachedStorage.generateKey(item.collection, item.id);
      this.set(key, item.data);
    }
  }
}
