/**
 * T-036-03: 错误恢复策略单元测试
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  RetryExecutor,
  FallbackExecutor,
  CircuitBreaker,
  RecoveryStrategy,
  RetryStrategy,
  CircuitBreakerState,
  withRetry,
  withFallback,
  withCircuitBreaker,
  withRecovery,
  NetworkError,
  ValidationError,
  isRetryable
} from '../../src/platform/utils/error/index.js';

describe('RetryExecutor', () => {
  it('should succeed on first attempt', async () => {
    const retry = new RetryExecutor({ maxRetries: 3 });
    let attempts = 0;

    const fn = async () => {
      attempts++;
      return 'success';
    };

    const result = await retry.execute(fn);

    expect(result).toBe('success');
    expect(attempts).toBe(1);
  });

  it('should retry on retryable error', async () => {
    const retry = new RetryExecutor({ maxRetries: 3, initialDelay: 10 });
    let attempts = 0;

    const fn = async () => {
      attempts++;
      if (attempts < 3) {
        throw new NetworkError('Network error');
      }
      return 'success';
    };

    const result = await retry.execute(fn);

    expect(result).toBe('success');
    expect(attempts).toBe(3);
  });

  it('should not retry on non-retryable error', async () => {
    const retry = new RetryExecutor({ maxRetries: 3 });
    let attempts = 0;

    const fn = async () => {
      attempts++;
      throw new ValidationError('Validation error');
    };

    await expect(retry.execute(fn)).rejects.toThrow('Validation error');
    expect(attempts).toBe(1);
  });

  it('should exhaust retries', async () => {
    const retry = new RetryExecutor({ maxRetries: 2, initialDelay: 10 });
    let attempts = 0;

    const fn = async () => {
      attempts++;
      throw new NetworkError('Network error');
    };

    await expect(retry.execute(fn)).rejects.toThrow('Network error');
    expect(attempts).toBe(3); // initial + 2 retries
  });

  it('should use exponential backoff', async () => {
    const retry = new RetryExecutor({
      maxRetries: 3,
      strategy: RetryStrategy.EXPONENTIAL,
      initialDelay: 10,
      backoffMultiplier: 2
    });

    const delays: number[] = [];
    const originalSleep = retry['sleep'];
    retry['sleep'] = async (ms: number) => {
      delays.push(ms);
      await originalSleep.call(retry, ms);
    };

    let attempts = 0;
    const fn = async () => {
      attempts++;
      if (attempts < 4) {
        throw new NetworkError('Network error');
      }
      return 'success';
    };

    await retry.execute(fn);

    // Verify exponential backoff: 10, 20, 40
    expect(delays[0]).toBeGreaterThanOrEqual(10);
    expect(delays[1]).toBeGreaterThanOrEqual(20);
    expect(delays[2]).toBeGreaterThanOrEqual(40);
  });

  it('should call onRetry callback', async () => {
    let onRetryCalled = false;
    const retry = new RetryExecutor({
      maxRetries: 2,
      initialDelay: 10,
      onRetry: (error, attempt) => {
        onRetryCalled = true;
        expect(error).toBeInstanceOf(NetworkError);
        expect(attempt).toBeLessThan(2);
      }
    });

    const fn = async () => {
      throw new NetworkError('Network error');
    };

    await expect(retry.execute(fn)).rejects.toThrow();
    expect(onRetryCalled).toBe(true);
  });
});

describe('FallbackExecutor', () => {
  it('should use fallback on error', async () => {
    const fallback = new FallbackExecutor();
    let primaryCalled = false;
    let fallbackCalled = false;

    const primaryFn = async () => {
      primaryCalled = true;
      throw new Error('Primary failed');
    };

    const fallbackFn = async (error: Error) => {
      fallbackCalled = true;
      expect(error.message).toBe('Primary failed');
      return 'fallback result';
    };

    const result = await fallback.execute(primaryFn, fallbackFn);

    expect(result).toBe('fallback result');
    expect(primaryCalled).toBe(true);
    expect(fallbackCalled).toBe(true);
  });

  it('should not use fallback on success', async () => {
    const fallback = new FallbackExecutor();
    let fallbackCalled = false;

    const primaryFn = async () => {
      return 'primary result';
    };

    const fallbackFn = async () => {
      fallbackCalled = true;
      return 'fallback result';
    };

    const result = await fallback.execute(primaryFn, fallbackFn);

    expect(result).toBe('primary result');
    expect(fallbackCalled).toBe(false);
  });

  it('should execute sync functions', () => {
    const fallback = new FallbackExecutor();

    const primaryFn = () => {
      throw new Error('Primary failed');
    };

    const fallbackFn = (error: Error) => {
      return 'fallback result';
    };

    const result = fallback.executeSync(primaryFn, fallbackFn);

    expect(result).toBe('fallback result');
  });

  it('should create wrapped function', async () => {
    const fallback = new FallbackExecutor();

    const primaryFn = async () => {
      throw new Error('Primary failed');
    };

    const fallbackFn = async () => 'fallback result';

    const wrapped = fallback.create(primaryFn, fallbackFn);
    const result = await wrapped();

    expect(result).toBe('fallback result');
  });
});

describe('CircuitBreaker', () => {
  let breaker: CircuitBreaker;

  beforeEach(() => {
    breaker = new CircuitBreaker({
      errorThreshold: 3,
      resetTimeout: 100,
      halfOpenMaxCalls: 2,
      successThreshold: 2
    });
  });

  it('should start in closed state', () => {
    expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
  });

  it('should open after error threshold', async () => {
    const fn = async () => {
      throw new Error('Service error');
    };

    // Trigger failures
    for (let i = 0; i < 3; i++) {
      try {
        await breaker.execute(fn);
      } catch (error) {
        // Expected to fail
      }
    }

    expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);
  });

  it('should reject requests when open', async () => {
    const fn = async () => 'result';

    // Force open
    for (let i = 0; i < 3; i++) {
      try {
        await breaker.execute(async () => {
          throw new Error('Error');
        });
      } catch (error) {
        // Expected
      }
    }

    await expect(breaker.execute(fn)).rejects.toThrow('Circuit breaker is OPEN');
  });

  it('should transition to half-open after timeout', async () => {
    // Force open
    for (let i = 0; i < 3; i++) {
      try {
        await breaker.execute(async () => {
          throw new Error('Error');
        });
      } catch (error) {
        // Expected
      }
    }

    expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

    // Wait for reset timeout
    await new Promise(resolve => setTimeout(resolve, 150));

    // Trigger a request to check timeout
    try {
      await breaker.execute(async () => 'result');
    } catch (error) {
      // Expected
    }

    expect(breaker.getState()).toBe(CircuitBreakerState.HALF_OPEN);
  });

  it('should close after successful recovery', async () => {
    // Force open
    for (let i = 0; i < 3; i++) {
      try {
        await breaker.execute(async () => {
          throw new Error('Error');
        });
      } catch (error) {
        // Expected
      }
    }

    expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

    // Wait for reset timeout
    await new Promise(resolve => setTimeout(resolve, 150));

    // Successful requests
    for (let i = 0; i < 2; i++) {
      const result = await breaker.execute(async () => 'result');
      expect(result).toBe('result');
    }

    expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
  });

  it('should reset manually', async () => {
    // Force open
    for (let i = 0; i < 3; i++) {
      try {
        await breaker.execute(async () => {
          throw new Error('Error');
        });
      } catch (error) {
        // Expected
      }
    }

    expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

    breaker.reset();

    expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
    expect(breaker.getStats().failureCount).toBe(0);
  });

  it('should get stats', async () => {
    breaker['onSuccess'](); // Direct call for testing

    const stats = breaker.getStats();
    expect(stats.state).toBe(CircuitBreakerState.CLOSED);
    expect(stats.failureCount).toBe(0);
    expect(stats.successCount).toBe(1);
  });
});

describe('RecoveryStrategy', () => {
  it('should combine retry and circuit breaker', async () => {
    const strategy = new RecoveryStrategy({
      retry: { maxRetries: 2, initialDelay: 10 },
      circuitBreaker: { errorThreshold: 5 }
    });

    let attempts = 0;
    const fn = async () => {
      attempts++;
      if (attempts < 2) {
        throw new NetworkError('Network error');
      }
      return 'success';
    };

    const result = await strategy.execute(fn);

    expect(result).toBe('success');
    expect(attempts).toBe(2);
  });

  it('should use fallback on final failure', async () => {
    const strategy = new RecoveryStrategy({
      retry: { maxRetries: 1, initialDelay: 10 },
      fallback: async (error) => {
        return 'fallback result';
      }
    });

    const fn = async () => {
      throw new NetworkError('Network error');
    };

    const result = await strategy.execute(fn);

    expect(result).toBe('fallback result');
  });

  it('should get circuit breaker stats', () => {
    const strategy = new RecoveryStrategy();

    const stats = strategy.getCircuitBreakerStats();
    expect(stats.state).toBe(CircuitBreakerState.CLOSED);
  });

  it('should reset circuit breaker', () => {
    const strategy = new RecoveryStrategy();

    strategy.resetCircuitBreaker();

    const stats = strategy.getCircuitBreakerStats();
    expect(stats.failureCount).toBe(0);
  });
});

describe('Shortcut Functions', () => {
  it('withRetry should work', async () => {
    let attempts = 0;
    const fn = async () => {
      attempts++;
      if (attempts < 2) {
        throw new NetworkError('Network error');
      }
      return 'success';
    };

    const result = await withRetry(fn, { maxRetries: 2, initialDelay: 10 });

    expect(result).toBe('success');
    expect(attempts).toBe(2);
  });

  it('withFallback should work', async () => {
    const primaryFn = async () => {
      throw new Error('Primary failed');
    };

    const fallbackFn = async () => 'fallback result';

    const result = await withFallback(primaryFn, fallbackFn);

    expect(result).toBe('fallback result');
  });

  it('withCircuitBreaker should work', async () => {
    const fn = async () => 'success';

    const result = await withCircuitBreaker(fn);

    expect(result).toBe('success');
  });

  it('withRecovery should work', async () => {
    const fn = async () => 'success';

    const result = await withRecovery(fn);

    expect(result).toBe('success');
  });
});
