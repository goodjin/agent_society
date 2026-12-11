/**
 * SQLite Transaction Implementation
 *
 * 增强的 SQLite 事务实现，支持保存点、隔离级别等特性
 *
 * @module platform/services/storage/transaction/sqlite_transaction
 */

import Database from 'better-sqlite3';
import type { Query } from '../storage_interface.js';
import type { TransactionOptions, TransactionState, IsolationLevel } from './types.js';
import { AbstractTransaction } from './transaction.js';
import { TransactionError, TransactionErrorType } from './types.js';

/**
 * SQLite 事务实现类
 */
export class SQLiteTransaction extends AbstractTransaction {
  private savepointCounter = 0;

  constructor(
    private readonly db: Database.Database,
    options: TransactionOptions = {},
  ) {
    super(options);
  }

  /**
   * 获取单个文档
   */
  async get<T>(collection: string, id: string): Promise<T | null> {
    this.ensureActive();
    this.checkTimeout();

    try {
      const stmt = this.db.prepare(
        'SELECT data FROM documents WHERE collection = ? AND id = ?',
      );
      const row = stmt.get(collection, id) as { data: string } | undefined;

      if (!row) {
        return null;
      }

      return JSON.parse(row.data) as T;
    } catch (error) {
      throw new TransactionError(
        `Failed to get document: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 设置单个文档
   */
  async set<T>(collection: string, id: string, value: T): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    if (this.options.readonly) {
      throw new TransactionError(
        'Cannot write in readonly transaction',
        TransactionErrorType.CONSTRAINT,
      );
    }

    try {
      const now = Date.now();
      const data = JSON.stringify(value);

      const existsStmt = this.db.prepare(
        'SELECT version FROM documents WHERE collection = ? AND id = ?',
      );
      const existing = existsStmt.get(collection, id) as { version: number } | undefined;

      if (existing) {
        const updateStmt = this.db.prepare(
          'UPDATE documents SET data = ?, updated_at = ?, version = version + 1 WHERE collection = ? AND id = ?',
        );
        updateStmt.run(data, now, collection, id);
      } else {
        const insertStmt = this.db.prepare(
          'INSERT INTO documents (collection, id, data, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)',
        );
        insertStmt.run(collection, id, data, now, now);
      }
    } catch (error) {
      throw new TransactionError(
        `Failed to set document: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 删除单个文档
   */
  async delete(collection: string, id: string): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    if (this.options.readonly) {
      throw new TransactionError(
        'Cannot write in readonly transaction',
        TransactionErrorType.CONSTRAINT,
      );
    }

    try {
      const stmt = this.db.prepare(
        'DELETE FROM documents WHERE collection = ? AND id = ?',
      );
      stmt.run(collection, id);
    } catch (error) {
      throw new TransactionError(
        `Failed to delete document: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 检查文档是否存在
   */
  async exists(collection: string, id: string): Promise<boolean> {
    this.ensureActive();
    this.checkTimeout();

    try {
      const stmt = this.db.prepare(
        'SELECT 1 FROM documents WHERE collection = ? AND id = ?',
      );
      const row = stmt.get(collection, id);
      return row !== undefined;
    } catch (error) {
      throw new TransactionError(
        `Failed to check document existence: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 查询文档列表
   */
  async find<T>(collection: string, query: Query): Promise<T[]> {
    this.ensureActive();
    this.checkTimeout();

    try {
      let sql = 'SELECT data FROM documents WHERE collection = ?';
      const params: unknown[] = [collection];

      if (query.filter && Object.keys(query.filter).length > 0) {
        const conditions: string[] = [];
        for (const [key, value] of Object.entries(query.filter)) {
          conditions.push(`JSON_EXTRACT(data, ?) = ?`);
          params.push(`$.${key}`, value);
        }
        sql += ` AND ${conditions.join(' AND ')}`;
      }

      if (query.sort) {
        sql += ` ORDER BY JSON_EXTRACT(data, ?) ${query.sort.order.toUpperCase()}`;
        params.push(`$.${query.sort.field}`);
      }

      if (query.limit) {
        sql += ' LIMIT ?';
        params.push(query.limit);
      }

      if (query.offset) {
        sql += ' OFFSET ?';
        params.push(query.offset);
      }

      const stmt = this.db.prepare(sql);
      const rows = stmt.all(...params) as { data: string }[];

      return rows.map(row => JSON.parse(row.data) as T);
    } catch (error) {
      throw new TransactionError(
        `Failed to find documents: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 统计文档数量
   */
  async count(collection: string, query: Query): Promise<number> {
    this.ensureActive();
    this.checkTimeout();

    try {
      let sql = 'SELECT COUNT(*) as count FROM documents WHERE collection = ?';
      const params: unknown[] = [collection];

      if (query.filter && Object.keys(query.filter).length > 0) {
        const conditions: string[] = [];
        for (const [key, value] of Object.entries(query.filter)) {
          conditions.push(`JSON_EXTRACT(data, ?) = ?`);
          params.push(`$.${key}`, value);
        }
        sql += ` AND ${conditions.join(' AND ')}`;
      }

      const stmt = this.db.prepare(sql);
      const row = stmt.get(...params) as { count: number };
      return row.count;
    } catch (error) {
      throw new TransactionError(
        `Failed to count documents: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 批量设置文档
   */
  async batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    if (this.options.readonly) {
      throw new TransactionError(
        'Cannot write in readonly transaction',
        TransactionErrorType.CONSTRAINT,
      );
    }

    try {
      const now = Date.now();
      const insertStmt = this.db.prepare(
        'INSERT INTO documents (collection, id, data, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)',
      );
      const updateStmt = this.db.prepare(
        'UPDATE documents SET data = ?, updated_at = ?, version = version + 1 WHERE collection = ? AND id = ?',
      );

      for (const item of items) {
        const data = JSON.stringify(item.value);
        const existsStmt = this.db.prepare(
          'SELECT 1 FROM documents WHERE collection = ? AND id = ?',
        );
        const exists = existsStmt.get(collection, item.id);

        if (exists) {
          updateStmt.run(data, now, collection, item.id);
        } else {
          insertStmt.run(collection, item.id, data, now, now);
        }
      }
    } catch (error) {
      throw new TransactionError(
        `Failed to batch set documents: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 批量删除文档
   */
  async batchDelete(collection: string, ids: string[]): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    if (this.options.readonly) {
      throw new TransactionError(
        'Cannot write in readonly transaction',
        TransactionErrorType.CONSTRAINT,
      );
    }

    try {
      const stmt = this.db.prepare(
        'DELETE FROM documents WHERE collection = ? AND id = ?',
      );

      for (const id of ids) {
        stmt.run(collection, id);
      }
    } catch (error) {
      throw new TransactionError(
        `Failed to batch delete documents: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 提交事务
   */
  async commit(): Promise<void> {
    this.ensureActive();

    try {
      this.db.exec('COMMIT');
      this.state = 'committed' as TransactionState;
    } catch (error) {
      this.state = 'failed' as TransactionState;
      throw new TransactionError(
        `Failed to commit transaction: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 回滚事务
   */
  async rollback(): Promise<void> {
    try {
      this.db.exec('ROLLBACK');
      this.state = 'rolled_back' as TransactionState;
    } catch (error) {
      this.state = 'failed' as TransactionState;
      throw new TransactionError(
        `Failed to rollback transaction: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 创建保存点
   */
  async createSavepoint(name?: string): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    const savepointName = name || `sp_${this.savepointCounter++}`;

    try {
      this.db.exec(`SAVEPOINT ${savepointName}`);
      this.addSavepoint(savepointName);
    } catch (error) {
      throw new TransactionError(
        `Failed to create savepoint: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 回滚到保存点
   */
  async rollbackToSavepoint(name: string): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    if (!this.isSavepoint(name)) {
      throw new TransactionError(
        `Savepoint '${name}' does not exist`,
        TransactionErrorType.UNKNOWN,
      );
    }

    try {
      this.db.exec(`ROLLBACK TO SAVEPOINT ${name}`);
    } catch (error) {
      throw new TransactionError(
        `Failed to rollback to savepoint: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 释放保存点
   */
  async releaseSavepoint(name: string): Promise<void> {
    this.ensureActive();
    this.checkTimeout();

    if (!this.isSavepoint(name)) {
      throw new TransactionError(
        `Savepoint '${name}' does not exist`,
        TransactionErrorType.UNKNOWN,
      );
    }

    try {
      this.db.exec(`RELEASE SAVEPOINT ${name}`);
      this.removeSavepoint(name);
    } catch (error) {
      throw new TransactionError(
        `Failed to release savepoint: ${error instanceof Error ? error.message : String(error)}`,
        TransactionErrorType.UNKNOWN,
        error instanceof Error ? error : undefined,
      );
    }
  }

  /**
   * 检查事务是否超时
   */
  private checkTimeout(): void {
    if (this.isTimeout()) {
      throw new TransactionError(
        `Transaction timeout after ${this.options.timeout}ms`,
        TransactionErrorType.TIMEOUT,
      );
    }
  }
}

/**
 * 创建 SQLite 事务
 */
export async function createSQLiteTransaction(
  db: Database.Database,
  options: TransactionOptions = {},
): Promise<SQLiteTransaction> {
  // 设置隔离级别
  const isolationLevel = options.isolationLevel || 'SERIALIZABLE' as IsolationLevel;

  try {
    // 开始事务
    if (isolationLevel === 'READ UNCOMMITTED') {
      db.exec('BEGIN TRANSACTION');
    } else {
      // SQLite 默认是 SERIALIZABLE
      db.exec('BEGIN IMMEDIATE TRANSACTION');
    }

    return new SQLiteTransaction(db, options);
  } catch (error) {
    throw new TransactionError(
      `Failed to begin transaction: ${error instanceof Error ? error.message : String(error)}`,
      TransactionErrorType.UNKNOWN,
      error instanceof Error ? error : undefined,
    );
  }
}
