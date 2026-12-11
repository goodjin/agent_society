/**
 * Concurrent Transaction Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { rmSync } from 'node:fs';
import { SQLiteAdapter } from '../../../src/platform/services/storage/adapters/sqlite_adapter.js';
import { TransactionManager } from '../../../src/platform/services/storage/transaction/transaction_manager.js';
import { IsolationLevel } from '../../../src/platform/services/storage/transaction/types.js';

const DB_PATH = './test/data/test_concurrent.db';

describe('Concurrent Transaction Tests', () => {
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

  describe('concurrent reads', () => {
    it('should allow multiple concurrent read transactions', async () => {
      // Seed some data
      await adapter.set('test', 'doc1', { name: 'Alice' });
      await adapter.set('test', 'doc2', { name: 'Bob' });

      // Execute concurrent reads
      const results = await Promise.all([
        adapter.transaction(async (tx) => {
          return await tx.get('test', 'doc1');
        }),
        adapter.transaction(async (tx) => {
          return await tx.get('test', 'doc2');
        }),
        adapter.transaction(async (tx) => {
          return await tx.count('test', {});
        }),
      ]);

      expect(results[0]).toEqual({ name: 'Alice' });
      expect(results[1]).toEqual({ name: 'Bob' });
      expect(results[2]).toBe(2);
    });
  });

  describe('concurrent writes', () => {
    it('should serialize concurrent write transactions', async () => {
      const promises = [];

      for (let i = 0; i < 10; i++) {
        promises.push(
          adapter.transaction(async (tx) => {
            await tx.set('test', `doc${i}`, { index: i });
          }),
        );
      }

      await Promise.all(promises);

      const count = await adapter.count('test', {});
      expect(count).toBe(10);
    });

    it('should handle write conflicts gracefully', async () => {
      let attempts = 0;
      const maxAttempts = 3;

      while (attempts < maxAttempts) {
        try {
          // Try to perform concurrent writes
          await Promise.all([
            adapter.transaction(async (tx) => {
              await tx.set('test', 'doc1', { value: 1 });
            }),
            adapter.transaction(async (tx) => {
              await tx.set('test', 'doc2', { value: 2 });
            }),
          ]);

          // Success
          break;
        } catch (error) {
          attempts++;
          if (attempts >= maxAttempts) {
            throw error;
          }
          // Wait a bit before retrying
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }

      const count = await adapter.count('test', {});
      expect(count).toBe(2);
    });
  });

  describe('read-write conflicts', () => {
    it('should handle read during write', async () => {
      // Seed data
      await adapter.set('test', 'doc1', { value: 1 });

      const results = await Promise.all([
        adapter.transaction(async (tx) => {
          // Write transaction
          await tx.set('test', 'doc1', { value: 2 });
        }),
        adapter.transaction(async (tx) => {
          // Read transaction
          return await tx.get('test', 'doc1');
        }),
      ]);

      // Both should complete successfully
      const doc = await adapter.get('test', 'doc1');
      expect(doc).toBeDefined();
    });
  });

  describe('stress tests', () => {
    it('should handle many concurrent transactions', async () => {
      const promiseCount = 50;
      const promises = [];

      for (let i = 0; i < promiseCount; i++) {
        promises.push(
          adapter.transaction(async (tx) => {
            const id = `doc${i % 10}`; // Use 10 different documents
            await tx.set('test', id, { index: i });
            return await tx.get('test', id);
          }),
        );
      }

      const results = await Promise.all(promises);

      // All transactions should complete
      expect(results).toHaveLength(promiseCount);
      expect(results.every(r => r !== null)).toBe(true);

      const count = await adapter.count('test', {});
      expect(count).toBe(10);
    });

    it('should maintain consistency under load', async () => {
      const accountBalance = 1000;
      const transferCount = 20;
      const transferAmount = 10;

      // Initialize account
      await adapter.set('accounts', 'main', { balance: accountBalance });

      // Perform concurrent transfers
      const promises = [];
      for (let i = 0; i < transferCount; i++) {
        promises.push(
          adapter.transaction(async (tx) => {
            const account = await tx.get('accounts', 'main') as any;
            const newBalance = account.balance + transferAmount;
            await tx.set('accounts', 'main', { balance: newBalance });
          }),
        );
      }

      await Promise.all(promises);

      // Verify final balance
      const account = await adapter.get('accounts', 'main') as any;
      expect(account.balance).toBe(accountBalance + transferCount * transferAmount);
    });
  });

  describe('WAL mode performance', () => {
    it('should benefit from WAL mode for concurrent reads', async () => {
      // Seed data
      for (let i = 0; i < 100; i++) {
        await adapter.set('test', `doc${i}`, { index: i });
      }

      const startTime = Date.now();

      // Perform concurrent reads
      const promises = [];
      for (let i = 0; i < 20; i++) {
        promises.push(
          adapter.transaction(async (tx) => {
            return await tx.find('test', {});
          }),
        );
      }

      await Promise.all(promises);

      const duration = Date.now() - startTime;

      // Should complete in reasonable time (< 5 seconds)
      expect(duration).toBeLessThan(5000);
    });
  });

  describe('transaction manager with concurrency', () => {
    it('should handle concurrent transactions with manager', async () => {
      const manager = new TransactionManager(adapter, {
        isolationLevel: IsolationLevel.SERIALIZABLE,
        timeout: 30000,
      });

      const promises = [];
      for (let i = 0; i < 10; i++) {
        promises.push(
          manager.transaction(async (tx) => {
            await tx.set('test', `doc${i}`, { index: i });
          }),
        );
      }

      await Promise.all(promises);

      const count = await adapter.count('test', {});
      expect(count).toBe(10);
    });
  });

  describe('nested transactions with concurrency', () => {
    it('should handle nested transactions concurrently', async () => {
      const manager = new TransactionManager(adapter);

      await Promise.all([
        manager.transaction(async (tx) => {
          await tx.set('test', 'doc1', { value: 1 });
          await manager.transaction(async (tx) => {
            await tx.set('test', 'doc2', { value: 2 });
          });
        }),
        manager.transaction(async (tx) => {
          await tx.set('test', 'doc3', { value: 3 });
        }),
      ]);

      const count = await adapter.count('test', {});
      expect(count).toBe(3);
    });
  });
});
