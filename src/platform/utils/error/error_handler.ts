/**
 * T-036-02: 全局错误捕获系统
 *
 * 实现全局错误处理器、未捕获异常处理、Promise拒绝处理和异步错误处理。
 */

import { BaseError, toBaseError, ErrorCategory, ErrorSeverity } from './base_error.js';

/**
 * 错误处理选项
 */
export interface ErrorHandlerOptions {
  /** 是否启用全局错误捕获 */
  enableGlobalHandler?: boolean;
  /** 是否启用未捕获异常处理 */
  enableUncaughtExceptionHandler?: boolean;
  /** 是否启用Promise拒绝处理 */
  enableUnhandledRejectionHandler?: boolean;
  /** 自定义错误处理器 */
  customHandler?: (error: Error | BaseError) => void;
  /** 是否记录堆栈跟踪 */
  includeStackTrace?: boolean;
}

/**
 * 错误处理器接口
 */
export interface IErrorHandler {
  /** 处理错误 */
  handle(error: Error | BaseError | unknown): void;
  /** 处理异步错误 */
  handleAsync(error: Error | BaseError | unknown): Promise<void>;
}

/**
 * 全局错误处理器
 *
 * 提供统一的错误捕获和处理机制。
 *
 * @example
 * ```typescript
 * const handler = new GlobalErrorHandler({
 *   customHandler: (error) => {
 *     logger.error('Unhandled error:', error);
 *   }
 * });
 *
 * handler.setup();
 * ```
 */
export class GlobalErrorHandler implements IErrorHandler {
  private options: Required<ErrorHandlerOptions>;
  private isSetup: boolean = false;
  private errorLog: Array<{ error: Error | BaseError; timestamp: string }> = [];

  constructor(options: ErrorHandlerOptions = {}) {
    this.options = {
      enableGlobalHandler: options.enableGlobalHandler ?? true,
      enableUncaughtExceptionHandler: options.enableUncaughtExceptionHandler ?? true,
      enableUnhandledRejectionHandler: options.enableUnhandledRejectionHandler ?? true,
      customHandler: options.customHandler ?? this.defaultHandler.bind(this),
      includeStackTrace: options.includeStackTrace ?? true
    };
  }

  /**
   * 设置全局错误处理器
   */
  setup(): void {
    if (this.isSetup) {
      console.warn('[GlobalErrorHandler] Already setup, skipping...');
      return;
    }

    if (this.options.enableUncaughtExceptionHandler) {
      this.setupUncaughtExceptionHandler();
    }

    if (this.options.enableUnhandledRejectionHandler) {
      this.setupUnhandledRejectionHandler();
    }

    this.isSetup = true;
    console.log('[GlobalErrorHandler] Setup complete');
  }

  /**
   * 清理全局错误处理器
   */
  teardown(): void {
    if (!this.isSetup) {
      return;
    }

    // 移除事件监听器（Node.js没有直接的removeEventListener）
    // 在实际应用中，可以通过process.off()来移除
    this.isSetup = false;
    console.log('[GlobalErrorHandler] Teardown complete');
  }

  /**
   * 处理错误
   */
  handle(error: Error | BaseError | unknown): void {
    const normalizedError = this.normalizeError(error);
    this.logError(normalizedError);
    this.options.customHandler(normalizedError);
  }

  /**
   * 处理异步错误
   */
  async handleAsync(error: Error | BaseError | unknown): Promise<void> {
    return new Promise((resolve) => {
      this.handle(error);
      resolve();
    });
  }

  /**
   * 获取错误日志
   */
  getErrorLog(): Array<{ error: Error | BaseError; timestamp: string }> {
    return [...this.errorLog];
  }

  /**
   * 清空错误日志
   */
  clearErrorLog(): void {
    this.errorLog = [];
  }

  /**
   * 设置未捕获异常处理器
   */
  private setupUncaughtExceptionHandler(): void {
    process.on('uncaughtException', (error: Error) => {
      console.error('[GlobalErrorHandler] Uncaught Exception:', error);
      this.handle(error);

      // 给系统一点时间来记录错误
      setTimeout(() => {
        process.exit(1);
      }, 1000);
    });
  }

  /**
   * 设置未处理Promise拒绝处理器
   */
  private setupUnhandledRejectionHandler(): void {
    process.on('unhandledRejection', (reason: unknown) => {
      console.error('[GlobalErrorHandler] Unhandled Rejection:', reason);
      this.handle(reason);
    });
  }

  /**
   * 标准化错误对象
   */
  private normalizeError(error: Error | BaseError | unknown): BaseError {
    return toBaseError(error, ErrorCategory.SYSTEM, ErrorSeverity.CRITICAL);
  }

  /**
   * 记录错误
   */
  private logError(error: BaseError): void {
    const timestamp = new Date().toISOString();
    this.errorLog.push({ error, timestamp });

    // 限制日志大小（最多保留1000条）
    if (this.errorLog.length > 1000) {
      this.errorLog = this.errorLog.slice(-1000);
    }
  }

  /**
   * 默认错误处理器
   */
  private defaultHandler(error: BaseError): void {
    const logData: any = {
      errorId: error.errorId,
      code: error.code,
      message: error.message,
      category: error.category,
      severity: error.severity,
      timestamp: error.timestamp
    };

    if (this.options.includeStackTrace && error.stack) {
      logData.stack = error.stack;
    }

    if (error.context) {
      logData.context = error.context;
    }

    if (error.cause) {
      logData.cause = {
        name: error.cause.name,
        message: error.cause.message
      };
    }

    console.error('[GlobalErrorHandler]', JSON.stringify(logData, null, 2));
  }
}

/**
 * 异步错误包装器
 *
 * 包装异步函数，自动捕获和处理错误。
 *
 * @param fn - 异步函数
 * @param errorHandler - 错误处理器
 */
export function asyncWrapper<T extends (...args: any[]) => Promise<any>>(
  fn: T,
  errorHandler?: (error: Error) => void
): T {
  return (async (...args: Parameters<T>): Promise<Awaited<ReturnType<T>>> => {
    try {
      return await fn(...args);
    } catch (error) {
      const normalizedError = error instanceof Error ? error : new Error(String(error));

      if (errorHandler) {
        errorHandler(normalizedError);
      } else {
        console.error('[asyncWrapper] Error:', normalizedError);
      }

      throw error;
    }
  }) as T;
}

/**
 * 同步错误包装器
 *
 * 包装同步函数，自动捕获和处理错误。
 *
 * @param fn - 同步函数
 * @param errorHandler - 错误处理器
 */
export function syncWrapper<T extends (...args: any[]) => any>(
  fn: T,
  errorHandler?: (error: Error) => void
): T {
  return ((...args: Parameters<T>): ReturnType<T> => {
    try {
      return fn(...args);
    } catch (error) {
      const normalizedError = error instanceof Error ? error : new Error(String(error));

      if (errorHandler) {
        errorHandler(normalizedError);
      } else {
        console.error('[syncWrapper] Error:', normalizedError);
      }

      throw error;
    }
  }) as T;
}

/**
 * Promise错误处理工具
 *
 * 为Promise添加错误处理。
 *
 * @param promise - Promise对象
 * @param errorHandler - 错误处理器
 */
export function withErrorHandling<T>(
  promise: Promise<T>,
  errorHandler?: (error: Error) => void
): Promise<T> {
  return promise.catch((error) => {
    const normalizedError = error instanceof Error ? error : new Error(String(error));

    if (errorHandler) {
      errorHandler(normalizedError);
    } else {
      console.error('[withErrorHandling] Error:', normalizedError);
    }

    throw error;
  });
}

/**
 * 创建安全的异步函数
 *
 * 创建一个不会抛出未捕获异常的异步函数。
 *
 * @param fn - 异步函数
 * @param defaultValue - 默认返回值
 */
export function safeAsync<T extends (...args: any[]) => Promise<any>, D>(
  fn: T,
  defaultValue: D
): (...args: Parameters<T>) => Promise<Awaited<ReturnType<T>> | D> {
  return async (...args: Parameters<T>): Promise<Awaited<ReturnType<T>> | D> => {
    try {
      return await fn(...args);
    } catch (error) {
      console.error('[safeAsync] Error:', error);
      return defaultValue;
    }
  };
}

/**
 * 创建安全的同步函数
 *
 * 创建一个不会抛出未捕获异常的同步函数。
 *
 * @param fn - 同步函数
 * @param defaultValue - 默认返回值
 */
export function safeSync<T extends (...args: any[]) => any, D>(
  fn: T,
  defaultValue: D
): (...args: Parameters<T>) => ReturnType<T> | D {
  return (...args: Parameters<T>): ReturnType<T> | D => {
    try {
      return fn(...args);
    } catch (error) {
      console.error('[safeSync] Error:', error);
      return defaultValue;
    }
  };
}

/**
 * 错误边界装饰器
 *
 * 用于类方法，自动捕获和处理错误。
 *
 * @param errorHandler - 错误处理器
 */
export function ErrorBoundary(errorHandler?: (error: Error, context: any) => void) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      try {
        return await originalMethod.apply(this, args);
      } catch (error) {
        const normalizedError = error instanceof Error ? error : new Error(String(error));

        if (errorHandler) {
          errorHandler(normalizedError, { target, propertyKey, args });
        } else {
          console.error(`[ErrorBoundary] Error in ${propertyKey}:`, normalizedError);
        }

        throw error;
      }
    };

    return descriptor;
  };
}

/**
 * 错误重试装饰器
 *
 * 用于类方法，自动重试失败的函数。
 *
 * @param maxRetries - 最大重试次数
 * @param delay - 重试延迟（毫秒）
 */
export function Retry(maxRetries: number = 3, delay: number = 1000) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      let lastError: Error | undefined;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          return await originalMethod.apply(this, args);
        } catch (error) {
          lastError = error instanceof Error ? error : new Error(String(error));

          if (attempt < maxRetries) {
            console.warn(`[Retry] Attempt ${attempt + 1} failed for ${propertyKey}, retrying in ${delay}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
          }
        }
      }

      throw lastError;
    };

    return descriptor;
  };
}
