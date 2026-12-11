/**
 * Transaction Integration Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { rmSync } from 'node:fs';
import { SQLiteAdapter } from '../../../src/platform/services/storage/adapters/sqlite_adapter.js';
import { TransactionManager } from '../../../src/platform/services/storage/transaction/transaction_manager.js';
import { Propagation, IsolationLevel } from '../../../src/platform/services/storage/transaction/types.js';
import type { ITransaction } from '../../../src/platform/services/storage/transaction/transaction.js';

const DB_PATH = './test/data/test_transaction.db';

describe('Transaction Integration', () => {
  let adapter: SQLiteAdapter;

  beforeEach(async () => {
    // Clean up before test
    try {
      rmSync(DB_PATH, { force: true });
    } catch {
      // Ignore
    }

    // Create adapter
    adapter = new SQLiteAdapter({
      type: 'sqlite',
      connection: { path: DB_PATH },
    });

    await adapter.connect();
  });

  afterEach(async () => {
    await adapter.disconnect();

    // Clean up after test
    try {
      rmSync(DB_PATH, { force: true });
    } catch {
      // Ignore
    }
  });

  describe('basic transaction operations', () => {
    it('should commit transaction successfully', async () => {
      await adapter.transaction(async (tx) => {
        await tx.set('test', 'doc1', { name: 'Alice' });
        await tx.set('test', 'doc2', { name: 'Bob' });
      });

      // Verify data was committed
      const doc1 = await adapter.get('test', 'doc1');
      const doc2 = await adapter.get('test', 'doc2');

      expect(doc1).toEqual({ name: 'Alice' });
      expect(doc2).toEqual({ name: 'Bob' });
    });

    it('should rollback transaction on error', async () => {
      try {
        await adapter.transaction(async (tx) => {
          await tx.set('test', 'doc1', { name: 'Alice' });
          throw new Error('Intentional error');
        });
      } catch {
        // Expected error
      }

      // Verify data was rolled back
      const doc1 = await adapter.get('test', 'doc1');
      expect(doc1).toBeNull();
    });

    it('should support savepoints', async () => {
      await adapter.transaction(async (tx) => {
        await tx.set('test', 'doc1', { name: 'Alice' });
        await tx.createSavepoint('sp1');

        await tx.set('test', 'doc2', { name: 'Bob' });
        await tx.rollbackToSavepoint('sp1');

        const count = await tx.count('test', {});
        expect(count).toBe(1); // Only doc1 should exist
      });
    });
  });

  describe('transaction manager integration', () => {
    it('should work with transaction manager', async () => {
      const manager = new TransactionManager(adapter, {
        isolationLevel: IsolationLevel.SERIALIZABLE,
        timeout: 30000,
      });

      await manager.transaction(async (tx) => {
        await tx.set('test', 'doc1', { name: 'Alice' });
        await tx.set('test', 'doc2', { name: 'Bob' });
      });

      const count = await adapter.count('test', {});
      expect(count).toBe(2);
    });

    it('should support nested transactions', async () => {
      const manager = new TransactionManager(adapter);

      await manager.transaction(async (tx1) => {
        await tx1.set('test', 'doc1', { name: 'Alice' });

        await manager.transaction(async (tx2) => {
          await tx2.set('test', 'doc2', { name: 'Bob' });
        }, { propagation: Propagation.NESTED });
      });

      const count = await adapter.count('test', {});
      expect(count).toBe(2);
    });

    it('should support REQUIRES_NEW propagation', async () => {
      const manager = new TransactionManager(adapter);

      await manager.transaction(async (tx1) => {
        await tx1.set('test', 'doc1', { name: 'Alice' });

        await manager.transaction(async (tx2) => {
          await tx2.set('test', 'doc2', { name: 'Bob' });
        }, { propagation: Propagation.REQUIRES_NEW });
      });

      const count = await adapter.count('test', {});
      expect(count).toBe(2);
    });
  });

  describe('ACID properties', () => {
    it('should maintain atomicity', async () => {
      try {
        await adapter.transaction(async (tx) => {
          await tx.set('test', 'doc1', { name: 'Alice' });
          await tx.set('test', 'doc2', { name: 'Bob' });
          throw new Error('Rollback');
        });
      } catch {
        // Expected
      }

      const count = await adapter.count('test', {});
      expect(count).toBe(0); // All operations rolled back
    });

    it('should maintain consistency', async () => {
      await adapter.transaction(async (tx) => {
        await tx.set('test', 'doc1', { name: 'Alice', balance: 100 });
        await tx.set('test', 'doc2', { name: 'Bob', balance: 100 });

        // Transfer funds
        const alice = await tx.get('test', 'doc1') as any;
        const bob = await tx.get('test', 'doc2') as any;

        await tx.set('test', 'doc1', { ...alice, balance: alice.balance - 50 });
        await tx.set('test', 'doc2', { ...bob, balance: bob.balance + 50 });
      });

      const alice = await adapter.get('test', 'doc1');
      const bob = await adapter.get('test', 'doc2');

      expect((alice as any).balance + (bob as any).balance).toBe(200);
    });

    it('should maintain isolation', async () => {
      // Note: SQLite uses SERIALIZABLE isolation by default
      // This test verifies concurrent transactions are isolated
      let result1: any;
      let result2: any;

      const tx1Promise = adapter.transaction(async (tx) => {
        await tx.set('test', 'doc1', { name: 'Alice' });
        result1 = await tx.get('test', 'doc1');
      });

      const tx2Promise = adapter.transaction(async (tx) => {
        await tx.set('test', 'doc2', { name: 'Bob' });
        result2 = await tx.get('test', 'doc2');
      });

      await Promise.all([tx1Promise, tx2Promise]);

      expect(result1).toEqual({ name: 'Alice' });
      expect(result2).toEqual({ name: 'Bob' });
    });

    it('should maintain durability', async () => {
      await adapter.transaction(async (tx) => {
        await tx.set('test', 'doc1', { name: 'Alice' });
        await tx.set('test', 'doc2', { name: 'Bob' });
      });

      // Disconnect and reconnect
      await adapter.disconnect();
      await adapter.connect();

      const doc1 = await adapter.get('test', 'doc1');
      const doc2 = await adapter.get('test', 'doc2');

      expect(doc1).toEqual({ name: 'Alice' });
      expect(doc2).toEqual({ name: 'Bob' });
    });
  });

  describe('error handling', () => {
    it('should handle timeout errors', async () => {
      const manager = new TransactionManager(adapter, {
        timeout: 100, // 100ms timeout
      });

      try {
        await manager.transaction(async () => {
          // Sleep longer than timeout
          await new Promise(resolve => setTimeout(resolve, 200));
        });
        expect(true).toBe(false); // Should not reach here
      } catch (error: any) {
        expect(error.message).toContain('timeout');
      }
    });

    it('should handle readonly transactions', async () => {
      const manager = new TransactionManager(adapter);

      await manager.transaction(
        async (tx) => {
          const result = await tx.get('test', 'doc1');
          expect(result).toBeNull();
        },
        { readonly: true },
      );
    });

    it('should reject writes in readonly transaction', async () => {
      const manager = new TransactionManager(adapter);

      try {
        await manager.transaction(
          async (tx) => {
            await tx.set('test', 'doc1', { name: 'Alice' });
          },
          { readonly: true },
        );
        expect(true).toBe(false); // Should not reach here
      } catch (error: any) {
        expect(error.message).toContain('readonly');
      }
    });
  });

  describe('batch operations', () => {
    it('should perform batch operations in transaction', async () => {
      await adapter.transaction(async (tx) => {
        await tx.batchSet('test', [
          { id: 'doc1', value: { name: 'Alice' } },
          { id: 'doc2', value: { name: 'Bob' } },
          { id: 'doc3', value: { name: 'Charlie' } },
        ]);
      });

      const count = await adapter.count('test', {});
      expect(count).toBe(3);
    });

    it('should rollback batch operations on error', async () => {
      try {
        await adapter.transaction(async (tx) => {
          await tx.batchSet('test', [
            { id: 'doc1', value: { name: 'Alice' } },
            { id: 'doc2', value: { name: 'Bob' } },
          ]);
          throw new Error('Rollback');
        });
      } catch {
        // Expected
      }

      const count = await adapter.count('test', {});
      expect(count).toBe(0);
    });
  });

  describe('query operations', () => {
    it('should support find operations in transaction', async () => {
      await adapter.transaction(async (tx) => {
        await tx.batchSet('test', [
          { id: 'doc1', value: { name: 'Alice', age: 30 } },
          { id: 'doc2', value: { name: 'Bob', age: 25 } },
          { id: 'doc3', value: { name: 'Charlie', age: 30 } },
        ]);

        const results = await tx.find('test', {
          filter: { age: 30 },
        });

        expect(results).toHaveLength(2);
      });
    });

    it('should support count operations in transaction', async () => {
      await adapter.transaction(async (tx) => {
        await tx.batchSet('test', [
          { id: 'doc1', value: { name: 'Alice' } },
          { id: 'doc2', value: { name: 'Bob' } },
        ]);

        const count = await tx.count('test', {});
        expect(count).toBe(2);
      });
    });
  });
});
