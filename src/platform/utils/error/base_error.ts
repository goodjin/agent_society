/**
 * T-036-01: 错误类型系统
 *
 * 实现统一的错误基类、错误分类、错误链和错误上下文管理。
 */

/**
 * 错误严重级别
 */
export enum ErrorSeverity {
  /** 低级别：不影响核心功能，可以继续运行 */
  LOW = 'low',
  /** 中级别：影响部分功能，需要关注 */
  MEDIUM = 'medium',
  /** 高级别：影响核心功能，需要立即处理 */
  HIGH = 'high',
  /** 严重级别：系统无法继续运行 */
  CRITICAL = 'critical'
}

/**
 * 错误类别
 */
export enum ErrorCategory {
  /** 验证错误：输入验证失败、参数错误等 */
  VALIDATION = 'VALIDATION',
  /** 认证错误：身份认证失败 */
  AUTHENTICATION = 'AUTHENTICATION',
  /** 授权错误：权限不足 */
  AUTHORIZATION = 'AUTHORIZATION',
  /** 网络错误：网络连接、超时等 */
  NETWORK = 'NETWORK',
  /** 数据库错误：数据库操作失败 */
  DATABASE = 'DATABASE',
  /** 业务逻辑错误：业务规则违反 */
  BUSINESS_LOGIC = 'BUSINESS_LOGIC',
  /** 资源错误：资源不足或不可用 */
  RESOURCE = 'RESOURCE',
  /** 依赖服务错误：外部服务调用失败 */
  DEPENDENCY = 'DEPENDENCY',
  /** 配置错误：配置项缺失或无效 */
  CONFIGURATION = 'CONFIGURATION',
  /** 系统错误：系统级异常 */
  SYSTEM = 'SYSTEM',
  /** 未知错误：无法分类的错误 */
  UNKNOWN = 'UNKNOWN'
}

/**
 * 错误上下文信息
 */
export interface ErrorContext {
  /** 错误发生时的相关数据 */
  [key: string]: any;
}

/**
 * 错误堆栈帧
 */
export interface StackFrame {
  /** 文件名 */
  file: string;
  /** 函数名 */
  functionName?: string;
  /** 行号 */
  lineNumber?: number;
  /** 列号 */
  columnNumber?: number;
}

/**
 * 错误详情接口
 */
export interface ErrorDetails {
  /** 错误名称 */
  name: string;
  /** 错误码 */
  code: string;
  /** 错误消息 */
  message: string;
  /** HTTP状态码 */
  statusCode: number;
  /** 错误类别 */
  category: ErrorCategory;
  /** 错误严重级别 */
  severity: ErrorSeverity;
  /** 错误上下文 */
  context?: ErrorContext;
  /** 原始错误 */
  cause?: Error;
  /** 错误堆栈 */
  stack?: string;
  /** 时间戳 */
  timestamp: string;
  /** 错误ID */
  errorId: string;
}

/**
 * 基础错误类
 *
 * 所有自定义错误的基类，提供统一的错误处理接口。
 *
 * @example
 * ```typescript
 * // 创建自定义错误类
 * class ValidationError extends BaseError {
 *   constructor(message: string, context?: ErrorContext) {
 *     super(message, 'VALIDATION_ERROR', 400, ErrorCategory.VALIDATION, ErrorSeverity.LOW, context);
 *   }
 * }
 *
 * // 使用自定义错误
 * throw new ValidationError('Invalid email format', { email: 'invalid' });
 * ```
 */
export class BaseError extends Error {
  /**
   * 错误码
   */
  public readonly code: string;

  /**
   * HTTP状态码
   */
  public readonly statusCode: number;

  /**
   * 错误类别
   */
  public readonly category: ErrorCategory;

  /**
   * 错误严重级别
   */
  public readonly severity: ErrorSeverity;

  /**
   * 错误上下文
   */
  public readonly context?: ErrorContext;

  /**
   * 原始错误（错误链）
   */
  public readonly cause?: Error;

  /**
   * 错误ID（用于追踪和日志）
   */
  public readonly errorId: string;

  /**
   * 错误发生时间
   */
  public readonly timestamp: string;

  /**
   * 是否可重试
   */
  public readonly retryable: boolean;

  /**
   * 构造函数
   *
   * @param message - 错误消息
   * @param code - 错误码
   * @param statusCode - HTTP状态码
   * @param category - 错误类别
   * @param severity - 错误严重级别
   * @param context - 错误上下文
   * @param cause - 原始错误（用于错误链）
   * @param retryable - 是否可重试
   */
  constructor(
    message: string,
    code: string,
    statusCode: number = 500,
    category: ErrorCategory = ErrorCategory.UNKNOWN,
    severity: ErrorSeverity = ErrorSeverity.MEDIUM,
    context?: ErrorContext,
    cause?: Error,
    retryable: boolean = false
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.category = category;
    this.severity = severity;
    this.context = context;
    this.cause = cause;
    this.retryable = retryable;
    this.timestamp = new Date().toISOString();
    this.errorId = this.generateErrorId();

    // 捕获堆栈跟踪
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }

    // 设置原型链（用于 instanceof 检查）
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * 生成错误ID
   */
  private generateErrorId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 9);
    return `${timestamp}-${random}`;
  }

  /**
   * 将错误转换为JSON对象
   */
  toJSON(): ErrorDetails {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      statusCode: this.statusCode,
      category: this.category,
      severity: this.severity,
      context: this.context,
      cause: this.cause ? {
        name: this.cause.name,
        message: this.cause.message,
        stack: this.cause.stack
      } : undefined,
      stack: this.stack,
      timestamp: this.timestamp,
      errorId: this.errorId
    };
  }

  /**
   * 获取完整的错误链信息
   */
  getErrorChain(): Error[] {
    const chain: Error[] = [this];
    let current = this.cause;

    while (current) {
      chain.push(current);
      current = current instanceof BaseError ? current.cause : undefined;
    }

    return chain;
  }

  /**
   * 获取根因错误
   */
  getRootCause(): Error {
    let root: Error = this;
    let current = this.cause;

    while (current) {
      root = current;
      current = current instanceof BaseError ? current.cause : undefined;
    }

    return root;
  }

  /**
   * 检查是否是特定类型的错误
   */
  isCategory(category: ErrorCategory): boolean {
    return this.category === category;
  }

  /**
   * 检查是否是特定错误码
   */
  isCode(code: string): boolean {
    return this.code === code;
  }
}

/**
 * 验证错误
 *
 * 用于输入验证失败、参数错误等情况。
 */
export class ValidationError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'VALIDATION_ERROR',
      400,
      ErrorCategory.VALIDATION,
      ErrorSeverity.LOW,
      context,
      cause,
      false // 验证错误通常不可重试
    );
  }
}

/**
 * 认证错误
 *
 * 用于身份认证失败的情况。
 */
export class AuthenticationError extends BaseError {
  constructor(message: string = 'Authentication failed', context?: ErrorContext, cause?: Error) {
    super(
      message,
      'AUTHENTICATION_ERROR',
      401,
      ErrorCategory.AUTHENTICATION,
      ErrorSeverity.MEDIUM,
      context,
      cause,
      false
    );
  }
}

/**
 * 授权错误
 *
 * 用于权限不足的情况。
 */
export class AuthorizationError extends BaseError {
  constructor(message: string = 'Access denied', context?: ErrorContext, cause?: Error) {
    super(
      message,
      'AUTHORIZATION_ERROR',
      403,
      ErrorCategory.AUTHORIZATION,
      ErrorSeverity.MEDIUM,
      context,
      cause,
      false
    );
  }
}

/**
 * 网络错误
 *
 * 用于网络连接、超时等情况。
 */
export class NetworkError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'NETWORK_ERROR',
      503,
      ErrorCategory.NETWORK,
      ErrorSeverity.MEDIUM,
      context,
      cause,
      true // 网络错误可以重试
    );
  }
}

/**
 * 数据库错误
 *
 * 用于数据库操作失败的情况。
 */
export class DatabaseError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'DATABASE_ERROR',
      500,
      ErrorCategory.DATABASE,
      ErrorSeverity.HIGH,
      context,
      cause,
      true // 数据库错误可以重试
    );
  }
}

/**
 * 业务逻辑错误
 *
 * 用于业务规则违反的情况。
 */
export class BusinessLogicError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'BUSINESS_LOGIC_ERROR',
      400,
      ErrorCategory.BUSINESS_LOGIC,
      ErrorSeverity.LOW,
      context,
      cause,
      false
    );
  }
}

/**
 * 资源错误
 *
 * 用于资源不足或不可用的情况。
 */
export class ResourceError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'RESOURCE_ERROR',
      503,
      ErrorCategory.RESOURCE,
      ErrorSeverity.HIGH,
      context,
      cause,
      true // 资源错误可以重试
    );
  }
}

/**
 * 依赖服务错误
 *
 * 用于外部服务调用失败的情况。
 */
export class DependencyError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'DEPENDENCY_ERROR',
      502,
      ErrorCategory.DEPENDENCY,
      ErrorSeverity.MEDIUM,
      context,
      cause,
      true // 依赖服务错误可以重试
    );
  }
}

/**
 * 配置错误
 *
 * 用于配置项缺失或无效的情况。
 */
export class ConfigurationError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'CONFIGURATION_ERROR',
      500,
      ErrorCategory.CONFIGURATION,
      ErrorSeverity.CRITICAL,
      context,
      cause,
      false // 配置错误不可重试
    );
  }
}

/**
 * 系统错误
 *
 * 用于系统级异常的情况。
 */
export class SystemError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'SYSTEM_ERROR',
      500,
      ErrorCategory.SYSTEM,
      ErrorSeverity.CRITICAL,
      context,
      cause,
      false // 系统错误通常不可重试
    );
  }
}

/**
 * 未找到错误
 *
 * 用于资源未找到的情况。
 */
export class NotFoundError extends BaseError {
  constructor(message: string = 'Resource not found', context?: ErrorContext, cause?: Error) {
    super(
      message,
      'NOT_FOUND',
      404,
      ErrorCategory.BUSINESS_LOGIC,
      ErrorSeverity.LOW,
      context,
      cause,
      false
    );
  }
}

/**
 * 超时错误
 *
 * 用于操作超时的情况。
 */
export class TimeoutError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'TIMEOUT_ERROR',
      408,
      ErrorCategory.NETWORK,
      ErrorSeverity.MEDIUM,
      context,
      cause,
      true // 超时可以重试
    );
  }
}

/**
 * 冲突错误
 *
 * 用于资源冲突的情况（如并发修改）。
 */
export class ConflictError extends BaseError {
  constructor(message: string, context?: ErrorContext, cause?: Error) {
    super(
      message,
      'CONFLICT_ERROR',
      409,
      ErrorCategory.BUSINESS_LOGIC,
      ErrorSeverity.LOW,
      context,
      cause,
      true // 冲突可以重试
    );
  }
}

/**
 * 将普通Error转换为BaseError
 *
 * @param error - 原始错误
 * @param defaultCategory - 默认错误类别
 * @param defaultSeverity - 默认错误严重级别
 */
export function toBaseError(
  error: Error | unknown,
  defaultCategory: ErrorCategory = ErrorCategory.UNKNOWN,
  defaultSeverity: ErrorSeverity = ErrorSeverity.MEDIUM
): BaseError {
  if (error instanceof BaseError) {
    return error;
  }

  if (error instanceof Error) {
    return new BaseError(
      error.message,
      'UNKNOWN_ERROR',
      500,
      defaultCategory,
      defaultSeverity,
      undefined,
      error,
      false
    );
  }

  return new BaseError(
    String(error),
    'UNKNOWN_ERROR',
    500,
    defaultCategory,
    defaultSeverity,
    { originalError: error }
  );
}

/**
 * 判断错误是否是可重试的
 *
 * @param error - 错误对象
 */
export function isRetryable(error: Error | unknown): boolean {
  if (error instanceof BaseError) {
    return error.retryable;
  }
  return false;
}

/**
 * 获取错误码
 *
 * @param error - 错误对象
 */
export function getErrorCode(error: Error | unknown): string {
  if (error instanceof BaseError) {
    return error.code;
  }
  return 'UNKNOWN_ERROR';
}

/**
 * 获取HTTP状态码
 *
 * @param error - 错误对象
 */
export function getStatusCode(error: Error | unknown): number {
  if (error instanceof BaseError) {
    return error.statusCode;
  }
  return 500;
}
