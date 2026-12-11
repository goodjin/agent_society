/**
 * T-036: 统一错误处理系统
 *
 * 完整的错误处理解决方案，包括：
 * - T-036-01: 错误类型（base_error.ts）
 * - T-036-02: 错误捕获（error_handler.ts）
 * - T-036-03: 错误恢复（recovery.ts）
 * - T-036-04: 错误监控（error_monitor.ts）
 * - T-036-05: 错误响应（error_response.ts）
 */

// ===== T-036-01: 错误类型 =====
export {
  // 基础错误类
  BaseError,
  // 预定义错误类
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NetworkError,
  DatabaseError,
  BusinessLogicError,
  ResourceError,
  DependencyError,
  ConfigurationError,
  SystemError,
  NotFoundError,
  TimeoutError,
  ConflictError,
  // 工具函数
  toBaseError,
  isRetryable,
  getErrorCode,
  getStatusCode
} from './base_error.js';

export {
  ErrorSeverity,
  ErrorCategory,
  type ErrorContext,
  type ErrorDetails,
  type StackFrame
} from './base_error.js';

// ===== T-036-02: 错误捕获 =====
export {
  // 全局错误处理器
  GlobalErrorHandler,
  type IErrorHandler,
  type ErrorHandlerOptions
} from './error_handler.js';

export {
  // 包装器
  asyncWrapper,
  syncWrapper,
  withErrorHandling,
  safeAsync,
  safeSync,
  // 装饰器
  ErrorBoundary,
  Retry
} from './error_handler.js';

// ===== T-036-03: 错误恢复 =====
export {
  // 重试器
  RetryExecutor,
  type RetryOptions,
  RetryStrategy
} from './recovery.js';

export {
  // 降级器
  FallbackExecutor,
  type FallbackFunction
} from './recovery.js';

export {
  // 熔断器
  CircuitBreaker,
  type CircuitBreakerOptions,
  CircuitBreakerState
} from './recovery.js';

export {
  // 组合策略
  RecoveryStrategy,
  // 快捷函数
  withRetry,
  withFallback,
  withCircuitBreaker,
  withRecovery
} from './recovery.js';

// ===== T-036-04: 错误监控 =====
export {
  // 错误监控器
  ErrorMonitor,
  type ErrorStatistics,
  type ErrorRecord,
  type AlertRule,
  type Alert,
  type ErrorReport
} from './error_monitor.js';

export {
  // 预定义告警规则
  PresetAlertRules
} from './error_monitor.js';

export {
  // 全局实例
  globalErrorMonitor
} from './error_monitor.js';

// ===== T-036-05: 错误响应 =====
export {
  // 响应格式化器
  ResponseFormatter,
  type ResponseFormatterOptions,
  type ErrorResponse,
  type SuccessResponse,
  type ApiResponse
} from './error_response.js';

export {
  // 错误日志记录器
  ErrorLogger
} from './error_response.js';

export {
  // HTTP响应助手
  HTTPResponse
} from './error_response.js';

export {
  // 错误码和消息
  ErrorCode,
  ErrorMessages,
  StatusCodeMap
} from './error_response.js';

export {
  // 全局实例和快捷函数
  globalFormatter,
  globalErrorLogger,
  formatError,
  formatSuccess,
  logError,
  getErrorMessage,
  getStatusCode as getHttpStatusCode
} from './error_response.js';
