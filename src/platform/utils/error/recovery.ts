/**
 * T-036-03: 错误恢复策略
 *
 * 实现重试策略、降级逻辑、熔断机制和恢复流程。
 */

import { BaseError, isRetryable } from './base_error.js';

/**
 * 重试策略类型
 */
export enum RetryStrategy {
  /** 固定延迟 */
  FIXED = 'fixed',
  /** 指数退避 */
  EXPONENTIAL = 'exponential',
  /** 线性退避 */
  LINEAR = 'linear',
  /** 随机抖动 */
  RANDOM = 'random'
}

/**
 * 重试配置
 */
export interface RetryOptions {
  /** 最大重试次数 */
  maxRetries?: number;
  /** 初始延迟（毫秒） */
  initialDelay?: number;
  /** 最大延迟（毫秒） */
  maxDelay?: number;
  /** 重试策略 */
  strategy?: RetryStrategy;
  /** 重试条件函数 */
  shouldRetry?: (error: Error) => boolean;
  /** 指数退避倍数 */
  backoffMultiplier?: number;
  /** 抖动因子（0-1） */
  jitterFactor?: number;
  /** onRetry回调 */
  onRetry?: (error: Error, attempt: number) => void;
}

/**
 * 降级函数类型
 */
export type FallbackFunction<T> = (error: Error) => T | Promise<T>;

/**
 * 熔断器状态
 */
export enum CircuitBreakerState {
  /** 关闭：正常工作 */
  CLOSED = 'closed',
  /** 打开：熔断触发，拒绝请求 */
  OPEN = 'open',
  /** 半开：尝试恢复 */
  HALF_OPEN = 'half_open'
}

/**
 * 熔断器配置
 */
export interface CircuitBreakerOptions {
  /** 错误阈值（连续失败多少次后打开） */
  errorThreshold?: number;
  /** 重置超时（毫秒） */
  resetTimeout?: number;
  /** 半开状态下的最大请求数 */
  halfOpenMaxCalls?: number;
  /** 成功阈值（多少次成功后关闭） */
  successThreshold?: number;
  /** 判断错误是否应该计数 */
  shouldCountError?: (error: Error) => boolean;
  /** 状态变化回调 */
  onStateChange?: (oldState: CircuitBreakerState, newState: CircuitBreakerState) => void;
}

/**
 * 重试器
 *
 * 提供灵活的重试策略。
 *
 * @example
 * ```typescript
 * const retry = new RetryExecutor({
 *   maxRetries: 3,
 *   strategy: RetryStrategy.EXPONENTIAL,
 *   initialDelay: 1000
 * });
 *
 * const result = await retry.execute(async () => {
 *   return await fetchData();
 * });
 * ```
 */
export class RetryExecutor {
  private options: Required<RetryOptions>;

  constructor(options: RetryOptions = {}) {
    this.options = {
      maxRetries: options.maxRetries ?? 3,
      initialDelay: options.initialDelay ?? 1000,
      maxDelay: options.maxDelay ?? 30000,
      strategy: options.strategy ?? RetryStrategy.EXPONENTIAL,
      shouldRetry: options.shouldRetry ?? this.defaultShouldRetry.bind(this),
      backoffMultiplier: options.backoffMultiplier ?? 2,
      jitterFactor: options.jitterFactor ?? 0.1,
      onRetry: options.onRetry ?? (() => {})
    };
  }

  /**
   * 执行带重试的异步函数
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.options.maxRetries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // 检查是否应该重试
        if (attempt < this.options.maxRetries && this.options.shouldRetry(lastError)) {
          const delay = this.calculateDelay(attempt);

          if (this.options.onRetry) {
            this.options.onRetry(lastError, attempt);
          }

          await this.sleep(delay);
        } else {
          throw lastError;
        }
      }
    }

    throw lastError!;
  }

  /**
   * 执行带重试的同步函数
   */
  executeSync<T>(fn: () => T): T {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.options.maxRetries; attempt++) {
      try {
        return fn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (attempt < this.options.maxRetries && this.options.shouldRetry(lastError)) {
          // 同步重试不延迟
          continue;
        } else {
          throw lastError;
        }
      }
    }

    throw lastError!;
  }

  /**
   * 计算延迟时间
   */
  private calculateDelay(attempt: number): number {
    let delay: number;

    switch (this.options.strategy) {
      case RetryStrategy.FIXED:
        delay = this.options.initialDelay;
        break;

      case RetryStrategy.EXPONENTIAL:
        delay = this.options.initialDelay * Math.pow(this.options.backoffMultiplier, attempt);
        break;

      case RetryStrategy.LINEAR:
        delay = this.options.initialDelay * (attempt + 1);
        break;

      case RetryStrategy.RANDOM:
        delay = this.options.initialDelay * (1 + Math.random());
        break;

      default:
        delay = this.options.initialDelay;
    }

    // 添加抖动
    if (this.options.jitterFactor > 0) {
      const jitter = delay * this.options.jitterFactor * (Math.random() * 2 - 1);
      delay += jitter;
    }

    // 限制最大延迟
    return Math.min(Math.max(delay, 0), this.options.maxDelay);
  }

  /**
   * 延迟函数
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 默认的重试条件
   */
  private defaultShouldRetry(error: Error): boolean {
    return isRetryable(error);
  }
}

/**
 * 降级器
 *
 * 提供降级逻辑，当主逻辑失败时使用备用方案。
 *
 * @example
 * ```typescript
 * const fallback = new FallbackExecutor({
 *   fallback: async (error) => {
 *     return await getCachedData();
 *   }
 * });
 *
 * const result = await fallback.execute(
 *   async () => await fetchData(),
 *   async (error) => await getCachedData()
 * );
 * ```
 */
export class FallbackExecutor {
  /**
   * 执行带降级的异步函数
   */
  async execute<T>(
    primaryFn: () => Promise<T>,
    fallbackFn: FallbackFunction<Promise<T>>
  ): Promise<T> {
    try {
      return await primaryFn();
    } catch (error) {
      const normalizedError = error instanceof Error ? error : new Error(String(error));
      return await fallbackFn(normalizedError);
    }
  }

  /**
   * 执行带降级的同步函数
   */
  executeSync<T>(
    primaryFn: () => T,
    fallbackFn: (error: Error) => T
  ): T {
    try {
      return primaryFn();
    } catch (error) {
      const normalizedError = error instanceof Error ? error : new Error(String(error));
      return fallbackFn(normalizedError);
    }
  }

  /**
   * 创建带降级的函数
   */
  create<T>(
    primaryFn: () => Promise<T>,
    fallbackFn: FallbackFunction<Promise<T>>
  ): () => Promise<T> {
    return () => this.execute(primaryFn, fallbackFn);
  }
}

/**
 * 熔断器
 *
 * 实现熔断模式，防止级联故障。
 *
 * @example
 * ```typescript
 * const breaker = new CircuitBreaker({
 *   errorThreshold: 5,
 *   resetTimeout: 60000
 * });
 *
 * const result = await breaker.execute(async () => {
 *   return await callExternalService();
 * });
 * ```
 */
export class CircuitBreaker {
  private state: CircuitBreakerState = CircuitBreakerState.CLOSED;
  private failureCount: number = 0;
  private successCount: number = 0;
  private lastFailureTime?: number;
  private halfOpenCallCount: number = 0;
  private options: Required<CircuitBreakerOptions>;

  constructor(options: CircuitBreakerOptions = {}) {
    this.options = {
      errorThreshold: options.errorThreshold ?? 5,
      resetTimeout: options.resetTimeout ?? 60000,
      halfOpenMaxCalls: options.halfOpenMaxCalls ?? 3,
      successThreshold: options.successThreshold ?? 2,
      shouldCountError: options.shouldCountError ?? (() => true),
      onStateChange: options.onStateChange ?? (() => {})
    };
  }

  /**
   * 执行带熔断保护的函数
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    // 检查是否应该尝试重置
    this.checkResetTimeout();

    // 如果熔断器打开，拒绝请求
    if (this.state === CircuitBreakerState.OPEN) {
      throw new Error('Circuit breaker is OPEN, rejecting request');
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 获取当前状态
   */
  getState(): CircuitBreakerState {
    return this.state;
  }

  /**
   * 重置熔断器
   */
  reset(): void {
    const oldState = this.state;
    this.state = CircuitBreakerState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.halfOpenCallCount = 0;
    this.lastFailureTime = undefined;

    if (oldState !== this.state) {
      this.options.onStateChange(oldState, this.state);
    }
  }

  /**
   * 成功处理
   */
  private onSuccess(): void {
    if (this.state === CircuitBreakerState.HALF_OPEN) {
      this.successCount++;
      this.halfOpenCallCount++;

      // 如果半开状态下达到成功阈值，关闭熔断器
      if (this.successCount >= this.options.successThreshold) {
        this.setState(CircuitBreakerState.CLOSED);
        this.failureCount = 0;
        this.successCount = 0;
        this.halfOpenCallCount = 0;
      }
    } else {
      this.failureCount = 0;
    }
  }

  /**
   * 错误处理
   */
  private onError(error: Error): void {
    // 检查是否应该计数
    if (!this.options.shouldCountError(error)) {
      return;
    }

    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.state === CircuitBreakerState.HALF_OPEN) {
      // 半开状态下失败，重新打开熔断器
      this.setState(CircuitBreakerState.OPEN);
      this.successCount = 0;
      this.halfOpenCallCount = 0;
    } else if (this.failureCount >= this.options.errorThreshold) {
      // 达到失败阈值，打开熔断器
      this.setState(CircuitBreakerState.OPEN);
    }
  }

  /**
   * 检查是否应该重置
   */
  private checkResetTimeout(): void {
    if (
      this.state === CircuitBreakerState.OPEN &&
      this.lastFailureTime &&
      Date.now() - this.lastFailureTime >= this.options.resetTimeout
    ) {
      this.setState(CircuitBreakerState.HALF_OPEN);
      this.halfOpenCallCount = 0;
      this.successCount = 0;
    }
  }

  /**
   * 设置状态
   */
  private setState(newState: CircuitBreakerState): void {
    const oldState = this.state;
    this.state = newState;
    this.options.onStateChange(oldState, newState);
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      halfOpenCallCount: this.halfOpenCallCount,
      lastFailureTime: this.lastFailureTime
    };
  }
}

/**
 * 组合策略：重试 + 降级 + 熔断
 *
 * @example
 * ```typescript
 * const strategy = new RecoveryStrategy({
 *   retry: { maxRetries: 3 },
 *   circuitBreaker: { errorThreshold: 5 },
 *   fallback: async (error) => await getCachedData()
 * });
 *
 * const result = await strategy.execute(async () => {
 *   return await fetchData();
 * });
 * ```
 */
export class RecoveryStrategy {
  private retry: RetryExecutor;
  private circuitBreaker: CircuitBreaker;
  private fallback?: FallbackFunction<Promise<any>>;

  constructor(options: {
    retry?: RetryOptions;
    circuitBreaker?: CircuitBreakerOptions;
    fallback?: FallbackFunction<Promise<any>>;
  }) {
    this.retry = new RetryExecutor(options.retry);
    this.circuitBreaker = new CircuitBreaker(options.circuitBreaker);
    this.fallback = options.fallback;
  }

  /**
   * 执行带完整恢复策略的函数
   */
  async execute<T>(
    fn: () => Promise<T>,
    fallbackFn?: FallbackFunction<Promise<T>>
  ): Promise<T> {
    const primary = async () => {
      return await this.circuitBreaker.execute(async () => {
        return await this.retry.execute(fn);
      });
    };

    if (fallbackFn || this.fallback) {
      const fallback = fallbackFn || this.fallback!;
      const fallbackExecutor = new FallbackExecutor();
      return await fallbackExecutor.execute(primary, fallback);
    }

    return await primary();
  }

  /**
   * 获取熔断器统计信息
   */
  getCircuitBreakerStats() {
    return this.circuitBreaker.getStats();
  }

  /**
   * 重置熔断器
   */
  resetCircuitBreaker(): void {
    this.circuitBreaker.reset();
  }
}

/**
 * 快捷函数：带重试执行
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: RetryOptions
): Promise<T> {
  const retry = new RetryExecutor(options);
  return await retry.execute(fn);
}

/**
 * 快捷函数：带降级执行
 */
export async function withFallback<T>(
  primaryFn: () => Promise<T>,
  fallbackFn: FallbackFunction<Promise<T>>
): Promise<T> {
  const fallback = new FallbackExecutor();
  return await fallback.execute(primaryFn, fallbackFn);
}

/**
 * 快捷函数：带熔断执行
 */
export async function withCircuitBreaker<T>(
  fn: () => Promise<T>,
  options?: CircuitBreakerOptions
): Promise<T> {
  const breaker = new CircuitBreaker(options);
  return await breaker.execute(fn);
}

/**
 * 快捷函数：带完整恢复策略执行
 */
export async function withRecovery<T>(
  fn: () => Promise<T>,
  options?: {
    retry?: RetryOptions;
    circuitBreaker?: CircuitBreakerOptions;
    fallback?: FallbackFunction<Promise<T>>;
  }
): Promise<T> {
  const strategy = new RecoveryStrategy(options || {});
  return await strategy.execute(fn);
}
