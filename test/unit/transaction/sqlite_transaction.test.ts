/**
 * SQLite Transaction Unit Tests
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import Database from 'better-sqlite3';
import { SQLiteTransaction, createSQLiteTransaction } from '../../../src/platform/services/storage/transaction/sqlite_transaction.js';
import { TransactionState } from '../../../src/platform/services/storage/transaction/types.js';

describe('SQLiteTransaction', () => {
  let db: Database.Database;

  beforeEach(() => {
    // Create in-memory database for testing
    db = new Database(':memory:');

    // Initialize schema
    db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        collection TEXT NOT NULL,
        id TEXT NOT NULL,
        data JSON NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (collection, id)
      );
    `);

    // Begin transaction
    db.exec('BEGIN TRANSACTION');
  });

  describe('basic operations', () => {
    it('should get and set documents', async () => {
      const tx = new SQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      const result = await tx.get<{ name: string }>('test', 'doc1');

      expect(result).toEqual({ name: 'test' });
    });

    it('should return null for non-existent documents', async () => {
      const tx = new SQLiteTransaction(db);

      const result = await tx.get('test', 'nonexistent');

      expect(result).toBeNull();
    });

    it('should delete documents', async () => {
      const tx = new SQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.delete('test', 'doc1');

      const result = await tx.get('test', 'doc1');
      expect(result).toBeNull();
    });

    it('should check document existence', async () => {
      const tx = new SQLiteTransaction(db);

      expect(await tx.exists('test', 'doc1')).toBe(false);

      await tx.set('test', 'doc1', { name: 'test' });

      expect(await tx.exists('test', 'doc1')).toBe(true);
    });

    it('should find documents with query', async () => {
      const tx = new SQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'Alice', age: 30 });
      await tx.set('test', 'doc2', { name: 'Bob', age: 25 });

      const results = await tx.find('test', {
        filter: { age: 30 },
      });

      expect(results).toHaveLength(1);
      expect(results[0]).toEqual({ name: 'Alice', age: 30 });
    });

    it('should count documents', async () => {
      const tx = new SQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'Alice' });
      await tx.set('test', 'doc2', { name: 'Bob' });

      const count = await tx.count('test', {});

      expect(count).toBe(2);
    });

    it('should batch set documents', async () => {
      const tx = new SQLiteTransaction(db);

      await tx.batchSet('test', [
        { id: 'doc1', value: { name: 'Alice' } },
        { id: 'doc2', value: { name: 'Bob' } },
      ]);

      const count = await tx.count('test', {});
      expect(count).toBe(2);
    });

    it('should batch delete documents', async () => {
      const tx = new SQLiteTransaction(db);

      await tx.batchSet('test', [
        { id: 'doc1', value: { name: 'Alice' } },
        { id: 'doc2', value: { name: 'Bob' } },
      ]);

      await tx.batchDelete('test', ['doc1', 'doc2']);

      const count = await tx.count('test', {});
      expect(count).toBe(0);
    });
  });

  describe('transaction lifecycle', () => {
    it('should commit transaction', async () => {
      const tx = await createSQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.commit();

      expect(tx.getState()).toBe(TransactionState.COMMITTED);
      expect(tx.isCompleted()).toBe(true);
    });

    it('should rollback transaction', async () => {
      const tx = await createSQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.rollback();

      expect(tx.getState()).toBe(TransactionState.ROLLED_BACK);
      expect(tx.isCompleted()).toBe(true);
    });

    it('should reject operations after commit', async () => {
      const tx = await createSQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.commit();

      await expect(tx.set('test', 'doc2', { name: 'test' })).rejects.toThrow();
    });

    it('should reject operations after rollback', async () => {
      const tx = await createSQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.rollback();

      await expect(tx.set('test', 'doc2', { name: 'test' })).rejects.toThrow();
    });
  });

  describe('savepoints', () => {
    it('should create and release savepoint', async () => {
      const tx = await createSQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.createSavepoint('sp1');

      await tx.set('test', 'doc2', { name: 'test2' });
      await tx.releaseSavepoint('sp1');

      await tx.commit();

      expect(tx.isCompleted()).toBe(true);
    });

    it('should rollback to savepoint', async () => {
      const tx = await createSQLiteTransaction(db);

      await tx.set('test', 'doc1', { name: 'test' });
      await tx.createSavepoint('sp1');

      await tx.set('test', 'doc2', { name: 'test2' });
      await tx.rollbackToSavepoint('sp1');

      const count = await tx.count('test', {});
      expect(count).toBe(1); // Only doc1 should exist
    });

    it('should reject invalid savepoint operations', async () => {
      const tx = await createSQLiteTransaction(db);

      await expect(tx.rollbackToSavepoint('invalid')).rejects.toThrow();
      await expect(tx.releaseSavepoint('invalid')).rejects.toThrow();
    });
  });

  describe('readonly transaction', () => {
    it('should reject writes in readonly transaction', async () => {
      const tx = new SQLiteTransaction(db, { readonly: true });

      await expect(tx.set('test', 'doc1', { name: 'test' })).rejects.toThrow('readonly');
      await expect(tx.delete('test', 'doc1')).rejects.toThrow('readonly');
      await expect(tx.batchSet('test', [])).rejects.toThrow('readonly');
      await expect(tx.batchDelete('test', [])).rejects.toThrow('readonly');
    });

    it('should allow reads in readonly transaction', async () => {
      const tx = new SQLiteTransaction(db, { readonly: true });

      const result = await tx.get('test', 'doc1');
      expect(result).toBeNull();

      const count = await tx.count('test', {});
      expect(count).toBe(0);
    });
  });

  describe('transaction timeout', () => {
    it('should detect timeout', async () => {
      const tx = new SQLiteTransaction(db, { timeout: 100 });

      // Wait for timeout
      await new Promise(resolve => setTimeout(resolve, 150));

      await expect(tx.set('test', 'doc1', { name: 'test' })).rejects.toThrow('timeout');
    });
  });

  describe('transaction options', () => {
    it('should store and return transaction options', async () => {
      const options = {
        isolationLevel: 'SERIALIZABLE' as const,
        timeout: 30000,
        readonly: false,
        name: 'test-transaction',
      };

      const tx = new SQLiteTransaction(db, options);

      expect(tx.getOptions()).toEqual(options);
      expect(tx.getId()).toMatch(/^tx_/);
      expect(tx.getStartTime()).toBeInstanceOf(Date);
    });

    it('should calculate transaction duration', async () => {
      const tx = new SQLiteTransaction(db);

      const duration1 = tx.getDuration();
      expect(duration1).toBeGreaterThanOrEqual(0);

      // Wait a bit
      await new Promise(resolve => setTimeout(resolve, 50));

      const duration2 = tx.getDuration();
      expect(duration2).toBeGreaterThan(duration1);
    });

    it('should check timeout status', async () => {
      const tx = new SQLiteTransaction(db, { timeout: 100 });

      expect(tx.isTimeout()).toBe(false);

      await new Promise(resolve => setTimeout(resolve, 150));

      expect(tx.isTimeout()).toBe(true);
    });
  });
});
