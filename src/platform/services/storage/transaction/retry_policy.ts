/**
 * Retry Policy and Error Handling
 *
 * 事务重试策略和错误处理机制
 *
 * @module platform/services/storage/transaction/retry_policy
 */

import type { TransactionError, TransactionErrorType } from './types.js';

/**
 * 重试策略配置
 */
export interface RetryPolicyConfig {
  /** 最大重试次数 */
  maxRetries: number;
  /** 初始延迟（毫秒） */
  initialDelay: number;
  /** 退避乘数 */
  backoffMultiplier: number;
  /** 最大延迟（毫秒） */
  maxDelay: number;
  /** 抖动因子 (0-1) */
  jitterFactor: number;
}

/**
 * 重试结果
 */
export interface RetryResult<T> {
  /** 是否成功 */
  success: boolean;
  /** 结果值 */
  value?: T;
  /** 错误信息 */
  error?: Error;
  /** 尝试次数 */
  attempts: number;
  /** 总耗时（毫秒） */
  duration: number;
}

/**
 * 重试策略类
 * 实现指数退避和抖动
 */
export class RetryPolicy {
  constructor(private readonly config: RetryPolicyConfig) {}

  /**
   * 执行带重试的操作
   */
  async execute<T>(fn: () => Promise<T>): Promise<RetryResult<T>> {
    const startTime = Date.now();
    let delay = this.config.initialDelay;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      try {
        const value = await fn();
        return {
          success: true,
          value,
          attempts: attempt + 1,
          duration: Date.now() - startTime,
        };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // 最后一次尝试失败，不再重试
        if (attempt === this.config.maxRetries) {
          break;
        }

        // 计算延迟时间（带抖动）
        const actualDelay = this.calculateDelay(delay);
        await this.sleep(actualDelay);

        // 计算下一次延迟
        delay = Math.min(
          delay * this.config.backoffMultiplier,
          this.config.maxDelay,
        );
      }
    }

    return {
      success: false,
      error: lastError,
      attempts: this.config.maxRetries + 1,
      duration: Date.now() - startTime,
    };
  }

  /**
   * 计算带抖动的延迟
   */
  private calculateDelay(baseDelay: number): number {
    const jitter = baseDelay * this.config.jitterFactor * (Math.random() * 2 - 1);
    return Math.max(0, baseDelay + jitter);
  }

  /**
   * 休眠指定时间
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * 默认重试策略
 */
export const DEFAULT_RETRY_POLICY: RetryPolicyConfig = {
  maxRetries: 3,
  initialDelay: 100,
  backoffMultiplier: 2,
  maxDelay: 5000,
  jitterFactor: 0.1,
};

/**
 * 死锁检测和重试策略
 */
export class DeadlockHandler {
  private deadlockCount = 0;
  private readonly maxDeadlockRetries: number;

  constructor(maxDeadlockRetries = 5) {
    this.maxDeadlockRetries = maxDeadlockRetries;
  }

  /**
   * 判断是否是死锁错误
   */
  isDeadlockError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return (
      message.includes('database is locked') ||
      message.includes('database table is locked') ||
      message.includes('sqlite_busy') ||
      message.includes('busy')
    );
  }

  /**
   * 处理死锁错误
   */
  async handleDeadlock<T>(
    fn: () => Promise<T>,
    retryPolicy?: RetryPolicyConfig,
  ): Promise<RetryResult<T>> {
    const policy = new RetryPolicy(
      retryPolicy || {
        ...DEFAULT_RETRY_POLICY,
        maxRetries: this.maxDeadlockRetries,
        initialDelay: 50, // 死锁重试使用更短的初始延迟
      },
    );

    const result = await policy.execute(async () => {
      try {
        return await fn();
      } catch (error) {
        if (error instanceof Error && this.isDeadlockError(error)) {
          this.deadlockCount++;
          throw error;
        }
        throw error;
      }
    });

    return result;
  }

  /**
   * 获取死锁计数
   */
  getDeadlockCount(): number {
    return this.deadlockCount;
  }

  /**
   * 重置死锁计数
   */
  resetDeadlockCount(): void {
    this.deadlockCount = 0;
  }
}

/**
 * 事务错误处理器
 */
export class TransactionErrorHandler {
  private retryPolicy: RetryPolicy;
  private deadlockHandler: DeadlockHandler;

  constructor(
    retryConfig?: Partial<RetryPolicyConfig>,
    maxDeadlockRetries?: number,
  ) {
    this.retryPolicy = new RetryPolicy({
      ...DEFAULT_RETRY_POLICY,
      ...retryConfig,
    });
    this.deadlockHandler = new DeadlockHandler(maxDeadlockRetries);
  }

  /**
   * 执行带错误处理的事务
   */
  async executeWithRetry<T>(
    fn: () => Promise<T>,
    options?: {
      /** 是否启用死锁检测 */
      detectDeadlock?: boolean;
      /** 自定义重试策略 */
      retryPolicy?: RetryPolicyConfig;
    },
  ): Promise<RetryResult<T>> {
    const detectDeadlock = options?.detectDeadlock ?? true;

    if (detectDeadlock) {
      // 使用死锁处理器
      return await this.deadlockHandler.handleDeadlock(fn, options?.retryPolicy);
    } else {
      // 使用普通重试策略
      return await this.retryPolicy.execute(fn);
    }
  }

  /**
   * 判断错误是否可重试
   */
  isRetryableError(error: Error): boolean {
    // 死锁错误可重试
    if (this.deadlockHandler.isDeadlockError(error)) {
      return true;
    }

    // 连接错误可重试
    const message = error.message.toLowerCase();
    if (
      message.includes('connection') ||
      message.includes('timeout') ||
      message.includes('network')
    ) {
      return true;
    }

    return false;
  }

  /**
   * 获取错误类型
   */
  getErrorType(error: Error): TransactionErrorType {
    const message = error.message.toLowerCase();

    if (message.includes('timeout')) {
      return 'timeout' as TransactionErrorType;
    }

    if (this.deadlockHandler.isDeadlockError(error)) {
      return 'deadlock' as TransactionErrorType;
    }

    if (message.includes('constraint') || message.includes('unique')) {
      return 'constraint' as TransactionErrorType;
    }

    if (message.includes('connection')) {
      return 'connection_lost' as TransactionErrorType;
    }

    return 'unknown' as TransactionErrorType;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      deadlockCount: this.deadlockHandler.getDeadlockCount(),
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.deadlockHandler.resetDeadlockCount();
  }
}

/**
 * 创建事务装饰器（带重试）
 */
export function createRetryableDecorator(errorHandler: TransactionErrorHandler) {
  return function Retryable(options?: { detectDeadlock?: boolean; retryPolicy?: RetryPolicyConfig }) {
    return function (
      target: any,
      propertyKey: string,
      descriptor: PropertyDescriptor,
    ) {
      const originalMethod = descriptor.value;

      descriptor.value = async function (...args: any[]) {
        const result = await errorHandler.executeWithRetry(
          () => originalMethod.apply(this, args),
          options,
        );

        if (!result.success) {
          throw result.error;
        }

        return result.value;
      };

      return descriptor;
    };
  };
}
