/**
 * T-036-05: 错误响应系统
 *
 * 统一错误响应格式、错误码规范、错误提示和错误日志。
 */

import { BaseError, ErrorCategory, ErrorSeverity } from './base_error.js';

/**
 * 错误响应接口
 */
export interface ErrorResponse {
  /** 是否成功 */
  success: false;
  /** 错误信息 */
  error: {
    /** 错误码 */
    code: string;
    /** 错误消息 */
    message: string;
    /** 错误详情（开发环境） */
    details?: any;
    /** 错误ID */
    errorId: string;
    /** 错误时间戳 */
    timestamp: string;
    /** 请求ID（用于追踪） */
    requestId?: string;
  };
  /** 错误堆栈（仅开发环境） */
  stack?: string;
}

/**
 * 成功响应接口
 */
export interface SuccessResponse<T = any> {
  /** 是否成功 */
  success: true;
  /** 数据 */
  data: T;
  /** 消息 */
  message?: string;
  /** 请求ID */
  requestId?: string;
}

/**
 * 统一响应类型
 */
export type ApiResponse<T = any> = SuccessResponse<T> | ErrorResponse;

/**
 * 错误码规范
 */
export enum ErrorCode {
  // 通用错误 (1xxx)
  UNKNOWN_ERROR = '1000',
  INTERNAL_ERROR = '1001',
  NOT_IMPLEMENTED = '1002',
  SERVICE_UNAVAILABLE = '1003',

  // 验证错误 (2xxx)
  VALIDATION_ERROR = '2000',
  INVALID_INPUT = '2001',
  MISSING_PARAMETER = '2002',
  INVALID_FORMAT = '2003',
  CONSTRAINT_VIOLATION = '2004',

  // 认证授权错误 (3xxx)
  AUTHENTICATION_ERROR = '3000',
  INVALID_CREDENTIALS = '3001',
  TOKEN_EXPIRED = '3002',
  TOKEN_INVALID = '3003',
  AUTHORIZATION_ERROR = '3004',
  ACCESS_DENIED = '3005',
  INSUFFICIENT_PERMISSIONS = '3006',

  // 资源错误 (4xxx)
  NOT_FOUND = '4000',
  RESOURCE_NOT_FOUND = '4001',
  ALREADY_EXISTS = '4002',
  RESOURCE_LOCKED = '4003',
  CONFLICT_ERROR = '4004',

  // 业务逻辑错误 (5xxx)
  BUSINESS_LOGIC_ERROR = '5000',
  OPERATION_NOT_ALLOWED = '5001',
  INVALID_STATE = '5002',
  QUOTA_EXCEEDED = '5003',

  // 网络错误 (6xxx)
  NETWORK_ERROR = '6000',
  CONNECTION_FAILED = '6001',
  TIMEOUT_ERROR = '6002',
  SERVICE_UNREACHABLE = '6003',

  // 数据库错误 (7xxx)
  DATABASE_ERROR = '7000',
  QUERY_FAILED = '7001',
  CONNECTION_ERROR = '7002',
  TRANSACTION_ERROR = '7003',

  // 依赖服务错误 (8xxx)
  DEPENDENCY_ERROR = '8000',
  EXTERNAL_SERVICE_ERROR = '8001',
  UPSTREAM_TIMEOUT = '8002',

  // 配置错误 (9xxx)
  CONFIGURATION_ERROR = '9000',
  MISSING_CONFIG = '9001',
  INVALID_CONFIG = '9002'
}

/**
 * 错误消息模板
 */
export const ErrorMessages: Record<ErrorCode, string> = {
  [ErrorCode.UNKNOWN_ERROR]: 'An unknown error occurred',
  [ErrorCode.INTERNAL_ERROR]: 'Internal server error',
  [ErrorCode.NOT_IMPLEMENTED]: 'Feature not implemented',
  [ErrorCode.SERVICE_UNAVAILABLE]: 'Service temporarily unavailable',

  [ErrorCode.VALIDATION_ERROR]: 'Validation failed',
  [ErrorCode.INVALID_INPUT]: 'Invalid input provided',
  [ErrorCode.MISSING_PARAMETER]: 'Required parameter is missing',
  [ErrorCode.INVALID_FORMAT]: 'Invalid format',
  [ErrorCode.CONSTRAINT_VIOLATION]: 'Constraint violation',

  [ErrorCode.AUTHENTICATION_ERROR]: 'Authentication failed',
  [ErrorCode.INVALID_CREDENTIALS]: 'Invalid credentials',
  [ErrorCode.TOKEN_EXPIRED]: 'Token has expired',
  [ErrorCode.TOKEN_INVALID]: 'Invalid token',
  [ErrorCode.AUTHORIZATION_ERROR]: 'Authorization failed',
  [ErrorCode.ACCESS_DENIED]: 'Access denied',
  [ErrorCode.INSUFFICIENT_PERMISSIONS]: 'Insufficient permissions',

  [ErrorCode.NOT_FOUND]: 'Resource not found',
  [ErrorCode.RESOURCE_NOT_FOUND]: 'Resource not found',
  [ErrorCode.ALREADY_EXISTS]: 'Resource already exists',
  [ErrorCode.RESOURCE_LOCKED]: 'Resource is locked',
  [ErrorCode.CONFLICT_ERROR]: 'Resource conflict',

  [ErrorCode.BUSINESS_LOGIC_ERROR]: 'Business logic error',
  [ErrorCode.OPERATION_NOT_ALLOWED]: 'Operation not allowed',
  [ErrorCode.INVALID_STATE]: 'Invalid state',
  [ErrorCode.QUOTA_EXCEEDED]: 'Quota exceeded',

  [ErrorCode.NETWORK_ERROR]: 'Network error',
  [ErrorCode.CONNECTION_FAILED]: 'Connection failed',
  [ErrorCode.TIMEOUT_ERROR]: 'Request timeout',
  [ErrorCode.SERVICE_UNREACHABLE]: 'Service unreachable',

  [ErrorCode.DATABASE_ERROR]: 'Database error',
  [ErrorCode.QUERY_FAILED]: 'Query failed',
  [ErrorCode.CONNECTION_ERROR]: 'Database connection error',
  [ErrorCode.TRANSACTION_ERROR]: 'Transaction error',

  [ErrorCode.DEPENDENCY_ERROR]: 'Dependency error',
  [ErrorCode.EXTERNAL_SERVICE_ERROR]: 'External service error',
  [ErrorCode.UPSTREAM_TIMEOUT]: 'Upstream service timeout',

  [ErrorCode.CONFIGURATION_ERROR]: 'Configuration error',
  [ErrorCode.MISSING_CONFIG]: 'Missing configuration',
  [ErrorCode.INVALID_CONFIG]: 'Invalid configuration'
};

/**
 * HTTP状态码映射
 */
export const StatusCodeMap: Record<ErrorCode, number> = {
  [ErrorCode.UNKNOWN_ERROR]: 500,
  [ErrorCode.INTERNAL_ERROR]: 500,
  [ErrorCode.NOT_IMPLEMENTED]: 501,
  [ErrorCode.SERVICE_UNAVAILABLE]: 503,

  [ErrorCode.VALIDATION_ERROR]: 400,
  [ErrorCode.INVALID_INPUT]: 400,
  [ErrorCode.MISSING_PARAMETER]: 400,
  [ErrorCode.INVALID_FORMAT]: 400,
  [ErrorCode.CONSTRAINT_VIOLATION]: 400,

  [ErrorCode.AUTHENTICATION_ERROR]: 401,
  [ErrorCode.INVALID_CREDENTIALS]: 401,
  [ErrorCode.TOKEN_EXPIRED]: 401,
  [ErrorCode.TOKEN_INVALID]: 401,
  [ErrorCode.AUTHORIZATION_ERROR]: 403,
  [ErrorCode.ACCESS_DENIED]: 403,
  [ErrorCode.INSUFFICIENT_PERMISSIONS]: 403,

  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.RESOURCE_NOT_FOUND]: 404,
  [ErrorCode.ALREADY_EXISTS]: 409,
  [ErrorCode.RESOURCE_LOCKED]: 423,
  [ErrorCode.CONFLICT_ERROR]: 409,

  [ErrorCode.BUSINESS_LOGIC_ERROR]: 400,
  [ErrorCode.OPERATION_NOT_ALLOWED]: 403,
  [ErrorCode.INVALID_STATE]: 400,
  [ErrorCode.QUOTA_EXCEEDED]: 429,

  [ErrorCode.NETWORK_ERROR]: 503,
  [ErrorCode.CONNECTION_FAILED]: 503,
  [ErrorCode.TIMEOUT_ERROR]: 408,
  [ErrorCode.SERVICE_UNREACHABLE]: 503,

  [ErrorCode.DATABASE_ERROR]: 500,
  [ErrorCode.QUERY_FAILED]: 500,
  [ErrorCode.CONNECTION_ERROR]: 503,
  [ErrorCode.TRANSACTION_ERROR]: 500,

  [ErrorCode.DEPENDENCY_ERROR]: 502,
  [ErrorCode.EXTERNAL_SERVICE_ERROR]: 502,
  [ErrorCode.UPSTREAM_TIMEOUT]: 504,

  [ErrorCode.CONFIGURATION_ERROR]: 500,
  [ErrorCode.MISSING_CONFIG]: 500,
  [ErrorCode.INVALID_CONFIG]: 500
};

/**
 * 响应格式化选项
 */
export interface ResponseFormatterOptions {
  /** 是否包含堆栈跟踪（开发环境） */
  includeStackTrace?: boolean;
  /** 是否包含错误详情 */
  includeDetails?: boolean;
  /** 是否包含上下文 */
  includeContext?: boolean;
  /** 环境类型 */
  environment?: 'development' | 'production' | 'test';
}

/**
 * 响应格式化器
 *
 * 统一错误响应格式。
 *
 * @example
 * ```typescript
 * const formatter = new ResponseFormatter({
 *   environment: 'production'
 * });
 *
 * const response = formatter.formatError(error);
 * ```
 */
export class ResponseFormatter {
  private options: Required<ResponseFormatterOptions>;

  constructor(options: ResponseFormatterOptions = {}) {
    this.options = {
      includeStackTrace: options.includeStackTrace ?? false,
      includeDetails: options.includeDetails ?? false,
      includeContext: options.includeContext ?? false,
      environment: options.environment ?? 'production'
    };
  }

  /**
   * 格式化错误响应
   */
  formatError(error: Error | BaseError, requestId?: string): ErrorResponse {
    const isBaseError = error instanceof BaseError;
    const isDevelopment = this.options.environment === 'development';

    const errorResponse: ErrorResponse = {
      success: false,
      error: {
        code: isBaseError ? error.code : ErrorCode.UNKNOWN_ERROR,
        message: this.getUserMessage(error),
        errorId: isBaseError ? error.errorId : this.generateErrorId(),
        timestamp: isBaseError ? error.timestamp : new Date().toISOString(),
        requestId
      }
    };

    // 开发环境包含详细信息
    if (isDevelopment || this.options.includeDetails) {
      if (isBaseError && error.context) {
        errorResponse.error.details = {
          category: error.category,
          severity: error.severity,
          context: this.options.includeContext ? error.context : undefined
        };
      }
    }

    // 开发环境包含堆栈跟踪
    if (isDevelopment && this.options.includeStackTrace && error.stack) {
      errorResponse.stack = error.stack;
    }

    return errorResponse;
  }

  /**
   * 格式化成功响应
   */
  formatSuccess<T>(data: T, message?: string, requestId?: string): SuccessResponse<T> {
    const response: SuccessResponse<T> = {
      success: true,
      data
    };

    if (message) {
      response.message = message;
    }

    if (requestId) {
      response.requestId = requestId;
    }

    return response;
  }

  /**
   * 获取用户友好的错误消息
   */
  private getUserMessage(error: Error | BaseError): string {
    if (error instanceof BaseError) {
      // 如果有自定义消息，使用自定义消息
      if (error.message && !error.message.includes('Error')) {
        return error.message;
      }

      // 否则使用预定义的消息
      const code = error.code as ErrorCode;
      return ErrorMessages[code] || error.message;
    }

    // 普通Error
    return error.message || 'An unexpected error occurred';
  }

  /**
   * 生成错误ID
   */
  private generateErrorId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 9);
    return `error-${timestamp}-${random}`;
  }
}

/**
 * 错误日志记录器
 *
 * 统一的错误日志记录接口。
 *
 * @example
 * ```typescript
 * const logger = new ErrorLogger();
 *
 * await logger.logError(error, {
 *   userId: '123',
 *   action: 'createUser'
 * });
 * ```
 */
export class ErrorLogger {
  private logs: Array<{
    error: BaseError;
    context?: Record<string, any>;
    timestamp: string;
  }> = [];

  /**
   * 记录错误
   */
  async logError(
    error: Error | BaseError,
    context?: Record<string, any>
  ): Promise<void> {
    const logEntry = {
      error: error instanceof BaseError ? error : this.toBaseError(error),
      context,
      timestamp: new Date().toISOString()
    };

    this.logs.push(logEntry);

    // 限制日志大小
    if (this.logs.length > 10000) {
      this.logs = this.logs.slice(-10000);
    }

    // 异步写入日志系统
    await this.writeToLogSystem(logEntry);
  }

  /**
   * 获取日志
   */
  getLogs(limit?: number): Array<{
    error: BaseError;
    context?: Record<string, any>;
    timestamp: string;
  }> {
    return limit ? this.logs.slice(-limit) : [...this.logs];
  }

  /**
   * 清空日志
   */
  clearLogs(): void {
    this.logs = [];
  }

  /**
   * 转换为BaseError
   */
  private toBaseError(error: Error): BaseError {
    // 简化处理，实际应该使用toBaseError工具函数
    return error as any;
  }

  /**
   * 写入日志系统
   */
  private async writeToLogSystem(logEntry: {
    error: BaseError;
    context?: Record<string, any>;
    timestamp: string;
  }): Promise<void> {
    // 这里可以集成实际的日志系统
    // 例如：写入文件、发送到日志服务等

    const logLevel = this.getLogLevel(logEntry.error.severity);
    const logMessage = this.formatLogMessage(logEntry);

    // 输出到控制台（开发环境）
    if (process.env.NODE_ENV === 'development') {
      console[logLevel](logMessage);
    }

    // TODO: 集成实际日志系统
  }

  /**
   * 获取日志级别
   */
  private getLogLevel(severity: ErrorSeverity): 'error' | 'warn' | 'info' {
    switch (severity) {
      case ErrorSeverity.CRITICAL:
      case ErrorSeverity.HIGH:
        return 'error';
      case ErrorSeverity.MEDIUM:
        return 'warn';
      case ErrorSeverity.LOW:
        return 'info';
      default:
        return 'error';
    }
  }

  /**
   * 格式化日志消息
   */
  private formatLogMessage(logEntry: {
    error: BaseError;
    context?: Record<string, any>;
    timestamp: string;
  }): string {
    const { error, context, timestamp } = logEntry;
    return JSON.stringify({
      timestamp,
      level: this.getLogLevel(error.severity),
      errorId: error.errorId,
      code: error.code,
      message: error.message,
      category: error.category,
      severity: error.severity,
      context: context || error.context,
      stack: error.stack
    }, null, 2);
  }
}

/**
 * HTTP响应助手
 *
 * 用于HTTP API的错误响应处理。
 *
 * @example
 * ```typescript
 * import { express } from 'express';
 * const app = express();
 *
 * app.use((err, req, res, next) => {
 *   HTTPResponse.sendError(res, err);
 * });
 * ```
 */
export class HTTPResponse {
  private static formatter = new ResponseFormatter({
    environment: (process.env.NODE_ENV as any) || 'production'
  });

  /**
   * 发送错误响应
   */
  static sendError(res: any, error: Error | BaseError, requestId?: string): void {
    const errorResponse = this.formatter.formatError(error, requestId);
    const statusCode = this.getStatusCode(error);

    res.status(statusCode).json(errorResponse);
  }

  /**
   * 发送成功响应
   */
  static sendSuccess<T>(res: any, data: T, message?: string, requestId?: string): void {
    const successResponse = this.formatter.formatSuccess(data, message, requestId);
    res.status(200).json(successResponse);
  }

  /**
   * 获取HTTP状态码
   */
  private static getStatusCode(error: Error | BaseError): number {
    if (error instanceof BaseError) {
      return error.statusCode;
    }

    // 普通Error默认返回500
    return 500;
  }
}

/**
 * 全局响应格式化器实例
 */
export const globalFormatter = new ResponseFormatter({
  environment: (process.env.NODE_ENV as any) || 'production'
});

/**
 * 全局错误日志记录器实例
 */
export const globalErrorLogger = new ErrorLogger();

/**
 * 快捷函数：格式化错误
 */
export function formatError(error: Error | BaseError, requestId?: string): ErrorResponse {
  return globalFormatter.formatError(error, requestId);
}

/**
 * 快捷函数：格式化成功响应
 */
export function formatSuccess<T>(data: T, message?: string, requestId?: string): SuccessResponse<T> {
  return globalFormatter.formatSuccess(data, message, requestId);
}

/**
 * 快捷函数：记录错误
 */
export async function logError(error: Error | BaseError, context?: Record<string, any>): Promise<void> {
  return globalErrorLogger.logError(error, context);
}

/**
 * 快捷函数：获取错误消息
 */
export function getErrorMessage(code: ErrorCode): string {
  return ErrorMessages[code];
}

/**
 * 快捷函数：获取状态码
 */
export function getStatusCode(code: ErrorCode): number {
  return StatusCodeMap[code];
}
