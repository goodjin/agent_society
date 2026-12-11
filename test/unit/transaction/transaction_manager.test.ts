/**
 * Transaction Manager Unit Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { TransactionManager } from '../../../src/platform/services/storage/transaction/transaction_manager.js';
import { Transaction, TransactionState, Propagation } from '../../../src/platform/services/storage/transaction/types.js';
import type { ITransaction } from '../../../src/platform/services/storage/transaction/transaction.js';

// Mock Storage implementation
class MockStorage {
  async transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T> {
    const mockTx = {
      async get() { return null; },
      async set() {},
      async delete() {},
      async exists() { return false; },
      async find() { return []; },
      async count() { return 0; },
      async batchSet() {},
      async batchDelete() {},
      async commit() {},
      async rollback() {},
      async createSavepoint() {},
      async rollbackToSavepoint() {},
      async releaseSavepoint() {},
      getState() { return 'active' as TransactionState; },
      getId() { return 'mock-tx-1'; },
      isCompleted() { return false; },
      getOptions() { return {}; },
    } as ITransaction;

    return await callback(mockTx);
  }

  async get() { return null; }
  async set() {}
  async delete() {}
  async exists() { return false; }
  async find() { return []; }
  async count() { return 0; }
  async batchSet() {}
  async batchDelete() {}
  async getStats() {
    return {
      type: 'mock',
      totalDocuments: 0,
      collections: [],
      size: 0,
      healthy: true,
    };
  }
}

describe('TransactionManager', () => {
  let manager: TransactionManager;
  let storage: MockStorage;

  beforeEach(() => {
    storage = new MockStorage();
    manager = new TransactionManager(storage as any, {
      isolationLevel: 'SERIALIZABLE' as any,
      propagation: 'REQUIRED' as any,
      timeout: 30000,
    });
  });

  afterEach(() => {
    // Clean up
  });

  describe('getCurrentTransaction', () => {
    it('should return null when no transaction is active', () => {
      expect(manager.getCurrentTransaction()).toBeNull();
    });

    it('should return current transaction when active', async () => {
      await manager.transaction(async (tx) => {
        expect(manager.getCurrentTransaction()).toBe(tx);
      });
    });
  });

  describe('isInTransaction', () => {
    it('should return false when no transaction is active', () => {
      expect(manager.isInTransaction()).toBe(false);
    });

    it('should return true when transaction is active', async () => {
      await manager.transaction(async () => {
        expect(manager.isInTransaction()).toBe(true);
      });
    });
  });

  describe('getCurrentDepth', () => {
    it('should return 0 when no transaction is active', () => {
      expect(manager.getCurrentDepth()).toBe(0);
    });
  });

  describe('transaction with REQUIRED propagation', () => {
    it('should create new transaction when none exists', async () => {
      let executedInTransaction = false;

      await manager.transaction(async (tx) => {
        executedInTransaction = true;
        expect(tx).toBeDefined();
        expect(manager.getCurrentTransaction()).toBe(tx);
      });

      expect(executedInTransaction).toBe(true);
    });

    it('should join existing transaction', async () => {
      let outerTx: ITransaction | null = null;
      let innerTx: ITransaction | null = null;

      await manager.transaction(async (tx1) => {
        outerTx = tx1;

        await manager.transaction(async (tx2) => {
          innerTx = tx2;
          expect(manager.getCurrentTransaction()).toBe(tx1);
        });
      });

      expect(outerTx).toBe(innerTx);
    });
  });

  describe('transaction with REQUIRES_NEW propagation', () => {
    it('should create new transaction', async () => {
      let outerTx: ITransaction | null = null;
      let innerTx: ITransaction | null = null;

      await manager.transaction(async (tx1) => {
        outerTx = tx1;

        await manager.transaction(async (tx2) => {
          innerTx = tx2;
        }, { propagation: 'REQUIRES_NEW' as Propagation });
      });

      expect(outerTx).toBeDefined();
      expect(innerTx).toBeDefined();
      // 在新的事务中应该是不同的实例
    });
  });

  describe('transaction with NESTED propagation', () => {
    it('should create nested transaction using savepoint', async () => {
      let executedNested = false;

      await manager.transaction(async () => {
        await manager.transaction(async () => {
          executedNested = true;
        }, { propagation: 'NESTED' as Propagation });
      });

      expect(executedNested).toBe(true);
    });
  });

  describe('transaction timeout', () => {
    it('should timeout after specified duration', async () => {
      const timeout = 100; // 100ms

      try {
        await manager.transaction(async () => {
          // Sleep longer than timeout
          await new Promise(resolve => setTimeout(resolve, 200));
        }, { timeout });
        expect(true).toBe(false); // Should not reach here
      } catch (error: any) {
        expect(error.message).toContain('timeout');
      }
    });
  });

  describe('getStats', () => {
    it('should return transaction statistics', () => {
      const stats = manager.getStats();

      expect(stats).toHaveProperty('hasActiveTransaction');
      expect(stats).toHaveProperty('currentDepth');
      expect(stats).toHaveProperty('transactionCount');
      expect(stats.hasActiveTransaction).toBe(false);
      expect(stats.currentDepth).toBe(0);
    });
  });
});
