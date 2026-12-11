/**
 * SQLite Storage Adapter
 *
 * 使用 better-sqlite3 实现 SQLite 存储适配器
 * 支持 WAL 模式、事务、批量操作等特性
 *
 * @module platform/services/storage/adapters/sqlite_adapter
 */

import Database from 'better-sqlite3';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  Storage,
  StorageConfig,
  StorageStats,
  Query,
  Transaction,
} from '../storage_interface.js';
import {
  StorageAdapter,
  StorageOperationError,
} from '../storage_interface.js';
import { createSQLiteTransaction, SQLiteTransaction as EnhancedSQLiteTransaction } from '../transaction/sqlite_transaction.js';
import type { TransactionOptions } from '../transaction/types.js';

/**
 * SQLite 适配器实现
 */
export class SQLiteAdapter extends StorageAdapter implements Storage {
  private db?: Database.Database;
  private readonly dataDir: string;

  constructor(config: StorageConfig) {
    super(config);
    this.dataDir = config.connection.path || './data/storage';
  }

  /**
   * 连接到 SQLite 数据库
   */
  async connect(): Promise<void> {
    try {
      // 确保数据目录存在
      await mkdir(dirname(this.dataDir), { recursive: true });

      // 创建数据库连接
      this.db = new Database(this.dataDir);

      // 启用 WAL 模式(提高并发性能)
      this.db.pragma('journal_mode = WAL');

      // 设置优化参数
      this.db.pragma('synchronous = NORMAL');
      this.db.pragma('cache_size = -64000'); // 64MB cache
      this.db.pragma('temp_store = MEMORY');
      this.db.pragma('wal_autocheckpoint = 1000');
      this.db.pragma('foreign_keys = true');

      // 初始化数据库结构
      await this.initializeSchema();

      this._connected = true;
    } catch (error) {
      throw new Error(`Failed to connect to SQLite database: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 断开数据库连接
   */
  async disconnect(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = undefined;
      this._connected = false;
    }
  }

  /**
   * 健康检查
   */
  async healthCheck(): Promise<boolean> {
    if (!this.db) {
      return false;
    }
    try {
      this.db.exec('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取单个文档
   */
  async get<T>(_collection: string, _id: string): Promise<T | null> {
    this.ensureConnected();

    try {
      const stmt = this.db!.prepare(
        'SELECT data FROM documents WHERE collection = ? AND id = ?',
      );
      const row = stmt.get(_collection, _id) as { data: string } | undefined;

      if (!row) {
        return null;
      }

      return JSON.parse(row.data) as T;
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
  async set<T>(_collection: string, _id: string, value: T): Promise<void> {
    this.ensureConnected();

    try {
      const now = Date.now();
      const data = JSON.stringify(value);

      // 检查文档是否存在
      const existsStmt = this.db!.prepare(
        'SELECT version FROM documents WHERE collection = ? AND id = ?',
      );
      const existing = existsStmt.get(_collection, _id) as { version: number } | undefined;

      if (existing) {
        // 更新现有文档
        const updateStmt = this.db!.prepare(
          'UPDATE documents SET data = ?, updated_at = ?, version = version + 1 WHERE collection = ? AND id = ?',
        );
        updateStmt.run(data, now, _collection, _id);
      } else {
        // 插入新文档
        const insertStmt = this.db!.prepare(
          'INSERT INTO documents (collection, id, data, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)',
        );
        insertStmt.run(_collection, _id, data, now, now);
      }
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
  async delete(_collection: string, _id: string): Promise<void> {
    this.ensureConnected();

    try {
      const stmt = this.db!.prepare(
        'DELETE FROM documents WHERE collection = ? AND id = ?',
      );
      stmt.run(_collection, _id);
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
  async exists(_collection: string, _id: string): Promise<boolean> {
    this.ensureConnected();

    try {
      const stmt = this.db!.prepare(
        'SELECT 1 FROM documents WHERE collection = ? AND id = ?',
      );
      const row = stmt.get(_collection, _id);
      return row !== undefined;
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
  async find<T>(_collection: string, query: Query): Promise<T[]> {
    this.ensureConnected();

    try {
      let sql = 'SELECT data FROM documents WHERE collection = ?';
      const params: unknown[] = [_collection];

      // 添加过滤条件
      if (query.filter && Object.keys(query.filter).length > 0) {
        // SQLite 不支持直接查询 JSON 字段,需要使用 JSON_EXTRACT
        const conditions: string[] = [];
        for (const [key, value] of Object.entries(query.filter)) {
          conditions.push(`JSON_EXTRACT(data, ?) = ?`);
          params.push(`$.${key}`, value);
        }
        sql += ` AND ${conditions.join(' AND ')}`;
      }

      // 添加排序
      if (query.sort) {
        sql += ` ORDER BY JSON_EXTRACT(data, ?) ${query.sort.order.toUpperCase()}`;
        params.push(`$.${query.sort.field}`);
      }

      // 添加限制
      if (query.limit) {
        sql += ' LIMIT ?';
        params.push(query.limit);
      }

      // 添加偏移
      if (query.offset) {
        sql += ' OFFSET ?';
        params.push(query.offset);
      }

      const stmt = this.db!.prepare(sql);
      const rows = stmt.all(...params) as { data: string }[];

      return rows.map(row => JSON.parse(row.data) as T);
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
  async count(_collection: string, query: Query): Promise<number> {
    this.ensureConnected();

    try {
      let sql = 'SELECT COUNT(*) as count FROM documents WHERE collection = ?';
      const params: unknown[] = [_collection];

      // 添加过滤条件
      if (query.filter && Object.keys(query.filter).length > 0) {
        const conditions: string[] = [];
        for (const [key, value] of Object.entries(query.filter)) {
          conditions.push(`JSON_EXTRACT(data, ?) = ?`);
          params.push(`$.${key}`, value);
        }
        sql += ` AND ${conditions.join(' AND ')}`;
      }

      const stmt = this.db!.prepare(sql);
      const row = stmt.get(...params) as { count: number };
      return row.count;
    } catch (error) {
      throw new StorageOperationError(
        `Failed to count documents: ${error instanceof Error ? error.message : String(error)}`,
        'count',
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 批量设置文档
   */
  async batchSet<T>(_collection: string, items: Array<{ id: string; value: T }>): Promise<void> {
    this.ensureConnected();

    try {
      const now = Date.now();

      // 使用事务进行批量操作
      this.db!.exec('BEGIN TRANSACTION');

      const insertStmt = this.db!.prepare(
        'INSERT INTO documents (collection, id, data, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)',
      );
      const updateStmt = this.db!.prepare(
        'UPDATE documents SET data = ?, updated_at = ?, version = version + 1 WHERE collection = ? AND id = ?',
      );

      for (const item of items) {
        const data = JSON.stringify(item.value);
        const existsStmt = this.db!.prepare(
          'SELECT 1 FROM documents WHERE collection = ? AND id = ?',
        );
        const exists = existsStmt.get(_collection, item.id);

        if (exists) {
          updateStmt.run(data, now, _collection, item.id);
        } else {
          insertStmt.run(_collection, item.id, data, now, now);
        }
      }

      this.db!.exec('COMMIT');
    } catch (error) {
      this.db!.exec('ROLLBACK');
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
  async batchDelete(_collection: string, ids: string[]): Promise<void> {
    this.ensureConnected();

    try {
      const stmt = this.db!.prepare(
        'DELETE FROM documents WHERE collection = ? AND id = ?',
      );

      for (const id of ids) {
        stmt.run(_collection, id);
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
  async transaction<T>(callback: (tx: Transaction) => Promise<T>, options?: TransactionOptions): Promise<T> {
    this.ensureConnected();

    if (!this.db) {
      throw new Error('Database not connected');
    }

    // 创建增强的事务实例
    const tx = await createSQLiteTransaction(this.db, options);

    try {
      const result = await callback(tx);
      if (!tx.isCompleted()) {
        await tx.commit();
      }
      return result;
    } catch (error) {
      if (!tx.isCompleted()) {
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
      // 获取总文档数
      const countStmt = this.db!.prepare('SELECT COUNT(*) as count FROM documents');
      const countRow = countStmt.get() as { count: number };

      // 获取集合列表
      const collectionsStmt = this.db!.prepare(
        'SELECT DISTINCT collection FROM documents',
      );
      const collectionRows = collectionsStmt.all() as { collection: string }[];
      const collections = collectionRows.map(r => r.collection);

      // 获取数据库文件大小
      const stats = await this.getDatabaseSize();

      // 检查健康状态
      const healthy = await this.healthCheck();

      return {
        type: 'sqlite',
        totalDocuments: countRow.count,
        collections,
        size: stats,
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
   * 初始化数据库结构
   */
  private async initializeSchema(): Promise<void> {
    if (!this.db) {
      throw new Error('Database not connected');
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        collection TEXT NOT NULL,
        id TEXT NOT NULL,
        data JSON NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (collection, id)
      );

      CREATE INDEX IF NOT EXISTS idx_collection ON documents(collection);
      CREATE INDEX IF NOT EXISTS idx_updated_at ON documents(updated_at);
    `);
  }

  /**
   * 获取数据库文件大小
   */
  private async getDatabaseSize(): Promise<number> {
    try {
      const { readFile } = await import('node:fs/promises');
      const data = await readFile(this.dataDir);
      return data.length;
    } catch {
      return 0;
    }
  }

  /**
   * 确保数据库已连接
   */
  private ensureConnected(): void {
    if (!this._connected || !this.db) {
      throw new Error('Database not connected');
    }
  }
}
