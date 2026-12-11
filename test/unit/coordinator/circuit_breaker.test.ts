/**
 * 熔断器单元测试
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  CircuitBreaker,
  CircuitBreakerManager,
  CircuitBreakerState,
  CircuitBreakerOpenError
} from '../../../src/platform/runtime/coordinator/circuit_breaker.js';

describe('CircuitBreaker', () => {
  let mockRuntime: any;
  let breaker: CircuitBreaker;

  beforeEach(() => {
    mockRuntime = {
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    };

    breaker = new CircuitBreaker('agent1', mockRuntime, {
      failureThreshold: 3,
      successThreshold: 2,
      timeout: 1000,
      slidingWindowSize: 10,
      failureRateThreshold: 0.5,
      minimumRequests: 5,
      enabled: true
    });
  });

  describe('execute', () => {
    it('should execute function successfully when closed', async () => {
      const fn = vi.fn().mockResolvedValue('result');
      const result = await breaker.execute(fn);

      expect(result).toBe('result');
      expect(fn).toHaveBeenCalledTimes(1);
      expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
    });

    it('should track failures', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('test error'));

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(fn);
        } catch (error) {
          // Expected to fail
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);
    });

    it('should open after failure threshold', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('test error'));

      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(fn);
        } catch (error) {
          // Expected to fail
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      // Next call should be rejected
      await expect(breaker.execute(vi.fn())).rejects.toThrow(CircuitBreakerOpenError);
    });

    it('should use fallback when open', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('test error'));
      const fallback = vi.fn().mockResolvedValue('fallback result');

      // Trigger failures
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(fn);
        } catch (error) {
          // Expected to fail
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      // Call with fallback
      const result = await breaker.execute(vi.fn(), fallback);
      expect(result).toBe('fallback result');
      expect(fallback).toHaveBeenCalledTimes(1);
    });

    it('should transition to half-open after timeout', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('test error'));

      // Trigger failures
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(fn);
        } catch (error) {
          // Expected to fail
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      // Wait for timeout
      await new Promise(resolve => setTimeout(resolve, 1100));

      // Next call should trigger state check
      const successFn = vi.fn().mockResolvedValue('success');
      await breaker.execute(successFn);

      // Should be in half-open state
      expect(breaker.getState()).toBe(CircuitBreakerState.HALF_OPEN);
    });

    it('should close after success threshold in half-open', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('test error'));
      const successFn = vi.fn().mockResolvedValue('success');

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      // Wait for timeout
      await new Promise(resolve => setTimeout(resolve, 1100));

      // Execute successful calls to close the breaker
      await breaker.execute(successFn);
      await breaker.execute(successFn);

      expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
    });

    it('should reopen on failure in half-open', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('test error'));
      const successFn = vi.fn().mockResolvedValue('success');

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      // Wait for timeout
      await new Promise(resolve => setTimeout(resolve, 1100));

      // One success
      await breaker.execute(successFn);

      // Then failure
      try {
        await breaker.execute(failFn);
      } catch (error) {
        // Expected
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);
    });
  });

  describe('stats', () => {
    it('should track statistics correctly', async () => {
      const successFn = vi.fn().mockResolvedValue('success');
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Successful calls
      await breaker.execute(successFn);
      await breaker.execute(successFn);

      // Failed calls
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      const stats = breaker.getStats();
      expect(stats.totalRequests).toBe(5);
      expect(stats.successfulRequests).toBe(2);
      expect(stats.failedRequests).toBe(3);
    });

    it('should track rejected requests', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      // Try to execute while open
      try {
        await breaker.execute(vi.fn());
      } catch (error) {
        // Expected rejection
      }

      const stats = breaker.getStats();
      expect(stats.rejectedRequests).toBeGreaterThan(0);
    });

    it('should track state transitions', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Initial state
      let stats = breaker.getStats();
      expect(stats.stateTransitions).toBe(0);

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      stats = breaker.getStats();
      expect(stats.stateTransitions).toBe(1);
    });
  });

  describe('event history', () => {
    it('should record state change events', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      const events = breaker.getEventHistory();
      const stateChangeEvents = events.filter(e => e.type === 'state_changed');

      expect(stateChangeEvents.length).toBeGreaterThan(0);
      expect(stateChangeEvents[0]).toHaveProperty('oldState');
      expect(stateChangeEvents[0]).toHaveProperty('newState');
    });

    it('should record failure detected events', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      try {
        await breaker.execute(failFn);
      } catch (error) {
        // Expected
      }

      const events = breaker.getEventHistory();
      const failureEvents = events.filter(e => e.type === 'failure_detected');

      expect(failureEvents.length).toBeGreaterThan(0);
    });

    it('should limit event history size', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Generate many events
      for (let i = 0; i < 2000; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      const events = breaker.getEventHistory();
      expect(events.length).toBeLessThanOrEqual(1000);
    });
  });

  describe('reset', () => {
    it('should reset to closed state', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      expect(breaker.getState()).toBe(CircuitBreakerState.OPEN);

      breaker.reset();

      expect(breaker.getState()).toBe(CircuitBreakerState.CLOSED);
    });

    it('should reset to specified state', () => {
      breaker.reset(CircuitBreakerState.HALF_OPEN);

      expect(breaker.getState()).toBe(CircuitBreakerState.HALF_OPEN);
    });
  });

  describe('fallback functions', () => {
    it('should set and use fallback', async () => {
      const fallback = vi.fn().mockResolvedValue('fallback');
      breaker.setFallback('test', fallback);

      await breaker.executeWithFallback('test', vi.fn().mockResolvedValue('result'));

      // Fallback should not be called if function succeeds
      expect(fallback).not.toHaveBeenCalled();
    });

    it('should remove fallback', async () => {
      const fallback = vi.fn().mockResolvedValue('fallback');
      breaker.setFallback('test', fallback);
      breaker.removeFallback('test');

      const fn = vi.fn().mockRejectedValue(new Error('error'));

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(fn);
        } catch (error) {
          // Expected
        }
      }

      // Should reject without fallback
      await expect(breaker.executeWithFallback('test', vi.fn())).rejects.toThrow(
        CircuitBreakerOpenError
      );
    });
  });

  describe('allowRequest', () => {
    it('should allow requests when closed', () => {
      expect(breaker.allowRequest()).toBe(true);
    });

    it('should deny requests when open', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      expect(breaker.allowRequest()).toBe(false);
    });

    it('should allow requests in half-open', async () => {
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Open the breaker
      for (let i = 0; i < 3; i++) {
        try {
          await breaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      // Wait for timeout
      await new Promise(resolve => setTimeout(resolve, 1100));

      // Check state transitions to half-open
      breaker.allowRequest();
      expect(breaker.getState()).toBe(CircuitBreakerState.HALF_OPEN);
      expect(breaker.allowRequest()).toBe(true);
    });
  });

  describe('config update', () => {
    it('should update configuration', () => {
      breaker.updateConfig({
        failureThreshold: 5,
        successThreshold: 3
      });

      const config = breaker.getConfig();
      expect(config.failureThreshold).toBe(5);
      expect(config.successThreshold).toBe(3);
    });
  });

  describe('disabled state', () => {
    it('should always execute when disabled', async () => {
      const disabledBreaker = new CircuitBreaker('agent1', mockRuntime, {
        enabled: false
      });

      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Should not open even after many failures
      for (let i = 0; i < 10; i++) {
        try {
          await disabledBreaker.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      expect(disabledBreaker.getState()).toBe(CircuitBreakerState.CLOSED);
    });
  });
});

describe('CircuitBreakerManager', () => {
  let mockRuntime: any;
  let manager: CircuitBreakerManager;

  beforeEach(() => {
    mockRuntime = {
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    };

    manager = new CircuitBreakerManager(mockRuntime, {
      failureThreshold: 3,
      enabled: true
    });
  });

  describe('getOrCreateCircuitBreaker', () => {
    it('should create new circuit breaker', () => {
      const breaker = manager.getOrCreateCircuitBreaker('agent1');

      expect(breaker).toBeInstanceOf(CircuitBreaker);
    });

    it('should reuse existing circuit breaker', () => {
      const breaker1 = manager.getOrCreateCircuitBreaker('agent1');
      const breaker2 = manager.getOrCreateCircuitBreaker('agent1');

      expect(breaker1).toBe(breaker2);
    });

    it('should create multiple breakers for different agents', () => {
      const breaker1 = manager.getOrCreateCircuitBreaker('agent1');
      const breaker2 = manager.getOrCreateCircuitBreaker('agent2');

      expect(breaker1).not.toBe(breaker2);
    });

    it('should override default config', () => {
      const breaker = manager.getOrCreateCircuitBreaker('agent1', {
        failureThreshold: 10
      });

      const config = breaker.getConfig();
      expect(config.failureThreshold).toBe(10);
    });
  });

  describe('removeCircuitBreaker', () => {
    it('should remove circuit breaker', () => {
      manager.getOrCreateCircuitBreaker('agent1');
      manager.removeCircuitBreaker('agent1');

      const allBreakers = manager.getAllCircuitBreakers();
      expect(allBreakers.has('agent1')).toBe(false);
    });
  });

  describe('getAllStates', () => {
    it('should return states for all breakers', async () => {
      const breaker1 = manager.getOrCreateCircuitBreaker('agent1');
      const breaker2 = manager.getOrCreateCircuitBreaker('agent2');

      // Open breaker1
      const failFn = vi.fn().mockRejectedValue(new Error('error'));
      for (let i = 0; i < 3; i++) {
        try {
          await breaker1.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      const states = manager.getAllStates();

      expect(states.length).toBe(2);
      expect(states[0]).toHaveProperty('agentId');
      expect(states[0]).toHaveProperty('state');
      expect(states[0]).toHaveProperty('stats');
    });
  });

  describe('resetAll', () => {
    it('should reset all breakers', async () => {
      const breaker1 = manager.getOrCreateCircuitBreaker('agent1');
      const breaker2 = manager.getOrCreateCircuitBreaker('agent2');

      // Open both breakers
      const failFn = vi.fn().mockRejectedValue(new Error('error'));
      for (const breaker of [breaker1, breaker2]) {
        for (let i = 0; i < 3; i++) {
          try {
            await breaker.execute(failFn);
          } catch (error) {
            // Expected
          }
        }
      }

      manager.resetAll();

      const states = manager.getAllStates();
      for (const state of states) {
        expect(state.state).toBe(CircuitBreakerState.CLOSED);
      }
    });
  });

  describe('generateReport', () => {
    it('should generate comprehensive report', async () => {
      const breaker1 = manager.getOrCreateCircuitBreaker('agent1');
      const breaker2 = manager.getOrCreateCircuitBreaker('agent2');

      const successFn = vi.fn().mockResolvedValue('success');
      const failFn = vi.fn().mockRejectedValue(new Error('error'));

      // Generate some activity
      await breaker1.execute(successFn);
      for (let i = 0; i < 3; i++) {
        try {
          await breaker2.execute(failFn);
        } catch (error) {
          // Expected
        }
      }

      const report = manager.generateReport();

      expect(report).toHaveProperty('timestamp');
      expect(report).toHaveProperty('totalBreakers', 2);
      expect(report).toHaveProperty('openBreakers');
      expect(report).toHaveProperty('halfOpenBreakers');
      expect(report).toHaveProperty('closedBreakers');
      expect(report).toHaveProperty('totalRequests');
      expect(report).toHaveProperty('totalRejectedRequests');
      expect(report).toHaveProperty('overallFailureRate');
      expect(report).toHaveProperty('breakerDetails');
      expect(Array.isArray(report.breakerDetails)).toBe(true);
      expect(report.breakerDetails.length).toBe(2);
    });
  });
});
