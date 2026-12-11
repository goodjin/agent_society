/**
 * File Storage Adapter
 *
 * 使用文件系统实现存储适配器
 * 支持按集合分类存储、JSON 格式、文件完整性校验等特性
 *
 * @module platform/services/storage/adapters/file_adapter
 */

import { readFile, writeFile, unlink, mkdir, stat, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import type {
  StorageStats,
  Query,
} from '../storage_interface.js';
import {
  Storage,
  StorageAdapter,
  StorageConfig,
  Transaction,
  StorageOperationError,
} from '../storage_interface.js';

/**
 * 文件事务实现
 */
class FileTransaction implements Transaction {
  private _committed = false;
  private _rolledBack = false;
  private readonly _operations: Array<() => Promise<void>> = [];

  constructor() {}

  /**
   * 添加操作到事务
   */
  addOperation(operation: () => Promise<void>): void {
    this._operations.push(operation);
  }

  /**
   * 提交事务
   */
  async commit(): Promise<void> {
    if (this._committed || this._rolledBack) {
      throw new Error('Transaction already completed');
    }

    for (const operation of this._operations) {
      await operation();
    }

    this._committed = true;
  }

  /**
   * 回滚事务
   */
  async rollback(): Promise<void> {
    if (this._committed || this._rolledBack) {
      throw new Error('Transaction already completed');
    }

    // 文件存储不支持真正的回滚,清空操作列表
    this._operations.length = 0;
    this._rolledBack = true;
  }

  /**
   * 检查事务是否已完成
   */
  get completed(): boolean {
    return this._committed || this._rolledBack;
  }
}

/**
 * 文件元数据接口
 */
interface FileMetadata {
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 版本号 */
  version: number;
  /** 校验和 */
  checksum?: string;
}

/**
 * 存储文件内容接口
 */
interface StorageFileContent<T> {
  /** 数据 */
  data: T;
  /** 元数据 */
  metadata: FileMetadata;
}

/**
 * 文件存储适配器实现
 */
export class FileStorageAdapter extends StorageAdapter implements Storage {
  private readonly baseDir: string;
  private readonly cache = new Map<string, { data: string; timestamp: number }>();
  private readonly cacheTTL: number;
  private readonly cacheMaxSize: number;

  constructor(config: StorageConfig) {
    super(config);
    this.baseDir = config.connection.path || './data/storage';
    this.cacheTTL = config.cache?.ttl || 60000; // 默认 60 秒
    this.cacheMaxSize = config.cache?.maxSize || 1000; // 默认 1000 个文件
  }

  /**
   * 连接到文件存储
   */
  async connect(): Promise<void> {
    try {
      // 确保基础目录存在
      await mkdir(this.baseDir, { recursive: true });
      await this.initializeStructure();
      this._connected = true;
    } catch (error) {
      throw new Error(`Failed to connect to file storage: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 断开连接
   */
  async disconnect(): Promise<void> {
    this.cache.clear();
    this._connected = false;
  }

  /**
   * 健康检查
   */
  async healthCheck(): Promise<boolean> {
    try {
      await stat(this.baseDir);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取单个文档
   */
  async get<T>(collection: string, id: string): Promise<T | null> {
    this.ensureConnected();

    try {
      const filePath = this.getFilePath(collection, id);

      // 检查缓存
      const cached = this.getFromCache(filePath);
      if (cached) {
        const content = JSON.parse(cached) as StorageFileContent<T>;
        return content.data;
      }

      // 读取文件
      if (!existsSync(filePath)) {
        return null;
      }

      const data = await readFile(filePath, 'utf8');
      this.addToCache(filePath, data);

      const content = JSON.parse(data) as StorageFileContent<T>;
      return content.data;
    } catch (error) {
      throw new StorageOperationError(
        `Failed to get document: ${error instanceof Error ? error.message : String(error)}`,
        'get',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 设置单个文档
   */
  async set<T>(collection: string, id: string, value: T): Promise<void> {
    this.ensureConnected();

    try {
      const filePath = this.getFilePath(collection, id);
      const collectionDir = join(this.baseDir, collection);

      // 确保集合目录存在
      await mkdir(collectionDir, { recursive: true });

      // 读取现有文件(如果存在)
      let version = 1;
      let createdAt = Date.now();

      if (existsSync(filePath)) {
        try {
          const existingData = await readFile(filePath, 'utf8');
          const existing = JSON.parse(existingData) as StorageFileContent<T>;
          version = existing.metadata.version + 1;
          createdAt = existing.metadata.createdAt;
        } catch {
          // 文件损坏,创建新文件
        }
      }

      // 创建文件内容
      const content: StorageFileContent<T> = {
        data: value,
        metadata: {
          createdAt,
          updatedAt: Date.now(),
          version,
          checksum: this.calculateChecksum(JSON.stringify(value)),
        },
      };

      // 写入文件(使用原子写入)
      const tempPath = `${filePath}.tmp`;
      await writeFile(tempPath, JSON.stringify(content, null, 2), 'utf8');
      await this.renameAtomic(tempPath, filePath);

      // 更新缓存
      this.addToCache(filePath, JSON.stringify(content));
    } catch (error) {
      throw new StorageOperationError(
        `Failed to set document: ${error instanceof Error ? error.message : String(error)}`,
        'set',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 删除单个文档
   */
  async delete(collection: string, id: string): Promise<void> {
    this.ensureConnected();

    try {
      const filePath = this.getFilePath(collection, id);

      if (existsSync(filePath)) {
        await unlink(filePath);
      }

      // 从缓存中移除
      this.removeFromCache(filePath);
    } catch (error) {
      throw new StorageOperationError(
        `Failed to delete document: ${error instanceof Error ? error.message : String(error)}`,
        'delete',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 检查文档是否存在
   */
  async exists(collection: string, id: string): Promise<boolean> {
    this.ensureConnected();

    try {
      const filePath = this.getFilePath(collection, id);
      return existsSync(filePath);
    } catch (error) {
      throw new StorageOperationError(
        `Failed to check document existence: ${error instanceof Error ? error.message : String(error)}`,
        'exists',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 查询文档列表
   */
  async find<T>(collection: string, query: Query): Promise<T[]> {
    this.ensureConnected();

    try {
      const collectionDir = join(this.baseDir, collection);

      if (!existsSync(collectionDir)) {
        return [];
      }

      const files = await readdir(collectionDir);
      let results: T[] = [];

      for (const file of files) {
        if (!file.endsWith('.json')) {
          continue;
        }

        try {
          const id = file.replace('.json', '');
          const data = await this.get<T>(collection, id);

          if (data) {
            results.push(data);
          }
        } catch {
          // 跳过损坏的文件
          continue;
        }
      }

      // 应用过滤条件
      if (query.filter && Object.keys(query.filter).length > 0) {
        results = this.filterResults(results, query.filter);
      }

      // 应用排序
      if (query.sort) {
        results = this.sortResults(results, query.sort);
      }

      // 应用偏移
      if (query.offset) {
        results = results.slice(query.offset);
      }

      // 应用限制
      if (query.limit) {
        results = results.slice(0, query.limit);
      }

      return results;
    } catch (error) {
      throw new StorageOperationError(
        `Failed to find documents: ${error instanceof Error ? error.message : String(error)}`,
        'find',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 统计文档数量
   */
  async count(collection: string, query: Query): Promise<number> {
    const results = await this.find(collection, query);
    return results.length;
  }

  /**
   * 批量设置文档
   */
  async batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void> {
    this.ensureConnected();

    try {
      const collectionDir = join(this.baseDir, collection);
      await mkdir(collectionDir, { recursive: true });

      for (const item of items) {
        await this.set(collection, item.id, item.value);
      }
    } catch (error) {
      throw new StorageOperationError(
        `Failed to batch set documents: ${error instanceof Error ? error.message : String(error)}`,
        'batchSet',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 批量删除文档
   */
  async batchDelete(collection: string, ids: string[]): Promise<void> {
    this.ensureConnected();

    try {
      for (const id of ids) {
        await this.delete(collection, id);
      }
    } catch (error) {
      throw new StorageOperationError(
        `Failed to batch delete documents: ${error instanceof Error ? error.message : String(error)}`,
        'batchDelete',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 执行事务
   */
  async transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    this.ensureConnected();

    const tx = new FileTransaction();

    try {
      const result = await callback(tx);
      if (!tx.completed) {
        await tx.commit();
      }
      return result;
    } catch (error) {
      if (!tx.completed) {
        await tx.rollback();
      }
      throw error;
    }
  }

  /**
   * 获取存储统计信息
   */
  async getStats(): Promise<StorageStats> {
    this.ensureConnected();

    try {
      let totalDocuments = 0;
      let totalSize = 0;
      const collections: string[] = [];

      const entries = await readdir(this.baseDir, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          collections.push(entry.name);

          const collectionPath = join(this.baseDir, entry.name);
          const files = await readdir(collectionPath);

          for (const file of files) {
            if (file.endsWith('.json')) {
              totalDocuments++;
              const filePath = join(collectionPath, file);
              const stats = await stat(filePath);
              totalSize += stats.size;
            }
          }
        }
      }

      const healthy = await this.healthCheck();

      return {
        type: 'file',
        totalDocuments,
        collections,
        size: totalSize,
        healthy,
      };
    } catch (error) {
      throw new StorageOperationError(
        `Failed to get storage stats: ${error instanceof Error ? error.message : String(error)}`,
        'getStats',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 初始化存储结构
   */
  private async initializeStructure(): Promise<void> {
    const collections = ['agents', 'workspaces', 'artifacts', 'tasks'];

    for (const collection of collections) {
      const collectionDir = join(this.baseDir, collection);
      await mkdir(collectionDir, { recursive: true });
    }
  }

  /**
   * 获取文件路径
   */
  private getFilePath(collection: string, id: string): string {
    return join(this.baseDir, collection, `${id}.json`);
  }

  /**
   * 从缓存获取数据
   */
  private getFromCache(key: string): string | null {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.data;
    }
    if (cached) {
      this.cache.delete(key);
    }
    return null;
  }

  /**
   * 添加到缓存
   */
  private addToCache(key: string, data: string): void {
    // 如果缓存已满,删除最旧的条目
    if (this.cache.size >= this.cacheMaxSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(key, {
      data,
      timestamp: Date.now(),
    });
  }

  /**
   * 从缓存移除
   */
  private removeFromCache(key: string): void {
    this.cache.delete(key);
  }

  /**
   * 计算校验和
   */
  private calculateChecksum(data: string): string {
    // 简单的校验和计算(生产环境应该使用更强的算法如 SHA256)
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      const char = data.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return hash.toString(16);
  }

  /**
   * 原子性重命名文件
   */
  private async renameAtomic(from: string, to: string): Promise<void> {
    const { rename } = await import('node:fs/promises');
    await rename(from, to);
  }

  /**
   * 过滤结果
   */
  private filterResults<T>(results: T[], filter: Record<string, unknown>): T[] {
    return results.filter(item => {
      for (const [key, value] of Object.entries(filter)) {
        if ((item as Record<string, unknown>)[key] !== value) {
          return false;
        }
      }
      return true;
    });
  }

  /**
   * 排序结果
   */
  private sortResults<T>(results: T[], sort: { field: string; order: 'asc' | 'desc' }): T[] {
    return [...results].sort((a, b) => {
      const aVal = (a as Record<string, unknown>)[sort.field];
      const bVal = (b as Record<string, unknown>)[sort.field];

      if (aVal === bVal) {
        return 0;
      }

      const comparison = aVal < bVal ? -1 : 1;
      return sort.order === 'asc' ? comparison : -comparison;
    });
  }

  /**
   * 确保已连接
   */
  private ensureConnected(): void {
    if (!this._connected) {
      throw new Error('File storage not connected');
    }
  }
}
