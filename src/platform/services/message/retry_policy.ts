/**
 * 消息重试策略
 * 支持多种重试策略以处理消息传递失败
 *
 * 支持的策略：
 * - 固定间隔：每次重试间隔相同
 * - 线性退避：每次重试间隔线性增加
 * - 指数退避：每次重试间隔指数增加
 * - 自定义：自定义重试间隔
 */
import type { Logger } from "../../../types/global.js";

export type RetryStrategy = 'fixed' | 'linear' | 'exponential' | 'custom';

export interface RetryPolicyOptions {
  logger?: Logger;
  /**
   * 最大重试次数
   */
  maxRetries?: number;
  /**
   * 初始重试间隔（毫秒）
   */
  initialDelayMs?: number;
  /**
   * 最大重试间隔（毫秒）
   */
  maxDelayMs?: number;
  /**
   * 重试策略
   */
  strategy?: RetryStrategy;
  /**
   * 自定义重试间隔计算函数
   */
  customDelayFn?: (attempt: number) => number;
  /**
   * 抖动因子（0-1），用于避免惊群效应
   */
  jitterFactor?: number;
}

export interface RetryAttempt {
  attempt: number;
  delayMs: number;
  executedAt: Date;
  succeeded: boolean;
  error?: string;
}

export class RetryPolicy {
  private _maxRetries: number;
  private _initialDelayMs: number;
  private _maxDelayMs: number;
  private _strategy: RetryStrategy;
  private _customDelayFn: ((attempt: number) => number) | null;
  private _jitterFactor: number;
  private _logger: Logger | null;

  constructor(options: RetryPolicyOptions = {}) {
    const {
      logger = null,
      maxRetries = 3,
      initialDelayMs = 1000,
      maxDelayMs = 60000,
      strategy = 'exponential',
      customDelayFn = null,
      jitterFactor = 0.1
    } = options;

    this._maxRetries = maxRetries;
    this._initialDelayMs = initialDelayMs;
    this._maxDelayMs = maxDelayMs;
    this._strategy = strategy;
    this._customDelayFn = customDelayFn;
    this._jitterFactor = Math.max(0, Math.min(1, jitterFactor));
    this._logger = logger;
  }

  /**
   * 计算下一次重试的延迟时间
   */
  calculateDelay(attempt: number): number {
    let delay: number;

    switch (this._strategy) {
      case 'fixed':
        delay = this._initialDelayMs;
        break;

      case 'linear':
        delay = this._initialDelayMs * attempt;
        break;

      case 'exponential':
        delay = this._initialDelayMs * Math.pow(2, attempt - 1);
        break;

      case 'custom':
        if (this._customDelayFn) {
          delay = this._customDelayFn(attempt);
        } else {
          delay = this._initialDelayMs;
        }
        break;

      default:
        delay = this._initialDelayMs;
    }

    // 限制最大延迟
    delay = Math.min(delay, this._maxDelayMs);

    // 添加抖动
    if (this._jitterFactor > 0) {
      const jitter = delay * this._jitterFactor * (Math.random() * 2 - 1);
      delay = Math.max(0, delay + jitter);
    }

    return Math.round(delay);
  }

  /**
   * 判断是否应该重试
   */
  shouldRetry(attempt: number): boolean {
    return attempt < this._maxRetries;
  }

  /**
   * 执行带重试的操作
   */
  async execute<T>(
    operation: () => Promise<T>,
    onRetry?: (attempt: number, error: Error) => void
  ): Promise<T> {
    let lastError: Error | null = null;
    let attempt = 0;

    while (attempt <= this._maxRetries) {
      try {
        return await operation();
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        // 如果是最后一次尝试，抛出错误
        if (attempt >= this._maxRetries) {
          this._logger?.warn?.("操作失败，已达最大重试次数", {
            attempt: attempt + 1,
            maxRetries: this._maxRetries,
            error: lastError.message
          });
          throw lastError;
        }

        // 计算延迟并等待
        const delay = this.calculateDelay(attempt + 1);
        this._logger?.info?.("操作失败，等待重试", {
          attempt: attempt + 1,
          delayMs: delay,
          error: lastError.message
        });

        // 调用重试回调
        if (onRetry) {
          onRetry(attempt + 1, lastError);
        }

        // 等待延迟
        await this._delay(delay);
      }

      attempt++;
    }

    // 理论上不会到达这里
    throw lastError;
  }

  /**
   * 延迟函数
   * @private
   */
  private _delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 获取策略信息
   */
  getStrategyInfo() {
    return {
      maxRetries: this._maxRetries,
      initialDelayMs: this._initialDelayMs,
      maxDelayMs: this._maxDelayMs,
      strategy: this._strategy,
      jitterFactor: this._jitterFactor
    };
  }

  /**
   * 预计算所有重试延迟
   */
  calculateAllDelays(): number[] {
    const delays: number[] = [];
    for (let i = 1; i <= this._maxRetries; i++) {
      delays.push(this.calculateDelay(i));
    }
    return delays;
  }
}

/**
 * 重试策略工厂
 */
export class RetryPolicyFactory {
  /**
   * 创建固定间隔重试策略
   */
  static fixed(options: Omit<RetryPolicyOptions, 'strategy'> = {}): RetryPolicy {
    return new RetryPolicy({ ...options, strategy: 'fixed' });
  }

  /**
   * 创建线性退避重试策略
   */
  static linear(options: Omit<RetryPolicyOptions, 'strategy'> = {}): RetryPolicy {
    return new RetryPolicy({ ...options, strategy: 'linear' });
  }

  /**
   * 创建指数退避重试策略
   */
  static exponential(options: Omit<RetryPolicyOptions, 'strategy'> = {}): RetryPolicy {
    return new RetryPolicy({ ...options, strategy: 'exponential' });
  }

  /**
   * 创建自定义重试策略
   */
  static custom(
    delayFn: (attempt: number) => number,
    options: Omit<RetryPolicyOptions, 'strategy' | 'customDelayFn'> = {}
  ): RetryPolicy {
    return new RetryPolicy({ ...options, strategy: 'custom', customDelayFn: delayFn });
  }
}
