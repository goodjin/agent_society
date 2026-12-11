/**
 * Retry Policy Unit Tests
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { RetryPolicy, DeadlockHandler, TransactionErrorHandler } from '../../../src/platform/services/storage/transaction/retry_policy.js';

describe('RetryPolicy', () => {
  describe('execute', () => {
    it('should succeed on first attempt', async () => {
      const policy = new RetryPolicy({
        maxRetries: 3,
        initialDelay: 10,
        backoffMultiplier: 2,
        maxDelay: 100,
        jitterFactor: 0.1,
      });

      const result = await policy.execute(async () => {
        return 'success';
      });

      expect(result.success).toBe(true);
      expect(result.value).toBe('success');
      expect(result.attempts).toBe(1);
    });

    it('should retry on failure', async () => {
      let attempts = 0;

      const policy = new RetryPolicy({
        maxRetries: 3,
        initialDelay: 10,
        backoffMultiplier: 2,
        maxDelay: 100,
        jitterFactor: 0,
      });

      const result = await policy.execute(async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Temporary failure');
        }
        return 'success';
      });

      expect(result.success).toBe(true);
      expect(result.value).toBe('success');
      expect(result.attempts).toBe(3);
    });

    it('should fail after max retries', async () => {
      const policy = new RetryPolicy({
        maxRetries: 2,
        initialDelay: 10,
        backoffMultiplier: 2,
        maxDelay: 100,
        jitterFactor: 0,
      });

      const result = await policy.execute(async () => {
        throw new Error('Permanent failure');
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error!.message).toBe('Permanent failure');
      expect(result.attempts).toBe(3); // 1 initial + 2 retries
    });

    it('should apply exponential backoff', async () => {
      const delays: number[] = [];
      const startTimes: number[] = [];

      const policy = new RetryPolicy({
        maxRetries: 3,
        initialDelay: 50,
        backoffMultiplier: 2,
        maxDelay: 200,
        jitterFactor: 0,
      });

      const result = await policy.execute(async () => {
        startTimes.push(Date.now());
        throw new Error('Fail');
      });

      expect(result.success).toBe(false);
      expect(startTimes).toHaveLength(4); // 1 initial + 3 retries

      // Verify exponential backoff (approximately)
      const delay1 = startTimes[1] - startTimes[0];
      const delay2 = startTimes[2] - startTimes[1];
      const delay3 = startTimes[3] - startTimes[2];

      expect(delay2).toBeGreaterThan(delay1);
      expect(delay3).toBeGreaterThan(delay2);
    });
  });
});

describe('DeadlockHandler', () => {
  let handler: DeadlockHandler;

  beforeEach(() => {
    handler = new DeadlockHandler(5);
  });

  describe('isDeadlockError', () => {
    it('should detect database locked error', () => {
      const error = new Error('database is locked');
      expect(handler.isDeadlockError(error)).toBe(true);
    });

    it('should detect table locked error', () => {
      const error = new Error('database table is locked');
      expect(handler.isDeadlockError(error)).toBe(true);
    });

    it('should detect sqlite busy error', () => {
      const error = new Error('sqlite_busy');
      expect(handler.isDeadlockError(error)).toBe(true);
    });

    it('should not detect non-deadlock errors', () => {
      const error = new Error('some other error');
      expect(handler.isDeadlockError(error)).toBe(false);
    });
  });

  describe('handleDeadlock', () => {
    it('should retry on deadlock', async () => {
      let attempts = 0;

      const result = await handler.handleDeadlock(async () => {
        attempts++;
        if (attempts < 2) {
          throw new Error('database is locked');
        }
        return 'success';
      });

      expect(result.success).toBe(true);
      expect(result.value).toBe('success');
      expect(result.attempts).toBe(2);
    });

    it('should track deadlock count', async () => {
      await handler.handleDeadlock(async () => {
        throw new Error('database is locked');
      });

      expect(handler.getDeadlockCount()).toBeGreaterThan(0);

      handler.resetDeadlockCount();
      expect(handler.getDeadlockCount()).toBe(0);
    });
  });
});

describe('TransactionErrorHandler', () => {
  let handler: TransactionErrorHandler;

  beforeEach(() => {
    handler = new TransactionErrorHandler({
      maxRetries: 3,
      initialDelay: 10,
      backoffMultiplier: 2,
      maxDelay: 100,
      jitterFactor: 0,
    });
  });

  describe('executeWithRetry', () => {
    it('should execute without retry on success', async () => {
      const result = await handler.executeWithRetry(async () => 'success');

      expect(result.success).toBe(true);
      expect(result.value).toBe('success');
    });

    it('should retry on deadlock error', async () => {
      let attempts = 0;

      const result = await handler.executeWithRetry(
        async () => {
          attempts++;
          if (attempts < 2) {
            throw new Error('database is locked');
          }
          return 'success';
        },
        { detectDeadlock: true },
      );

      expect(result.success).toBe(true);
      expect(result.attempts).toBe(2);
    });
  });

  describe('isRetryableError', () => {
    it('should identify deadlock as retryable', () => {
      const error = new Error('database is locked');
      expect(handler.isRetryableError(error)).toBe(true);
    });

    it('should identify connection error as retryable', () => {
      const error = new Error('connection lost');
      expect(handler.isRetryableError(error)).toBe(true);
    });

    it('should identify timeout error as retryable', () => {
      const error = new Error('operation timeout');
      expect(handler.isRetryableError(error)).toBe(true);
    });

    it('should not identify non-retryable errors', () => {
      const error = new Error('validation failed');
      expect(handler.isRetryableError(error)).toBe(false);
    });
  });

  describe('getErrorType', () => {
    it('should identify timeout errors', () => {
      const error = new Error('operation timeout');
      expect(handler.getErrorType(error)).toBe('timeout');
    });

    it('should identify deadlock errors', () => {
      const error = new Error('database is locked');
      expect(handler.getErrorType(error)).toBe('deadlock');
    });

    it('should identify constraint errors', () => {
      const error = new Error('UNIQUE constraint failed');
      expect(handler.getErrorType(error)).toBe('constraint');
    });

    it('should identify connection errors', () => {
      const error = new Error('connection lost');
      expect(handler.getErrorType(error)).toBe('connection_lost');
    });

    it('should identify unknown errors', () => {
      const error = new Error('unknown error');
      expect(handler.getErrorType(error)).toBe('unknown');
    });
  });

  describe('stats', () => {
    it('should track deadlock count', async () => {
      await handler.executeWithRetry(
        async () => {
          throw new Error('database is locked');
        },
        { detectDeadlock: true },
      );

      const stats = handler.getStats();
      expect(stats.deadlockCount).toBeGreaterThan(0);
    });

    it('should reset stats', async () => {
      await handler.executeWithRetry(
        async () => {
          throw new Error('database is locked');
        },
        { detectDeadlock: true },
      );

      handler.resetStats();
      const stats = handler.getStats();
      expect(stats.deadlockCount).toBe(0);
    });
  });
});
