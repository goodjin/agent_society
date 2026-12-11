/**
 * Logger System - T-035
 * Enhanced logging system with structured logging, distributed tracing, and analytics
 */

// Core structured logger
export {
  StructuredLogger,
  ConsoleTransport,
  FileTransport,
  CompositeTransport,
  DistributedTracer,
  LogAnalyticsEngine,
} from './structured_logger.js';

export type {
  LogLevel,
  LogContext,
  LogContext as LogMetadata,
  ErrorInfo,
  TraceInfo,
  StructuredLogEntry,
  LoggerConfig,
  LogTransport,
  TransportConfig,
} from './structured_logger.js';

// Log storage with rotation and compression
export { LogStorageManager, LogStreamReader } from './log_storage.js';

export type { StorageConfig, LogFileInfo } from './log_storage.js';

// Logger factory functions
export {
  createLogger,
  createProductionLogger,
  createDevelopmentLogger,
  createTestLogger,
  createModuleLogger,
  getGlobalTracer,
  createTracedLogger,
} from './logger_factory.js';

export type { LoggerFactoryOptions } from './logger_factory.js';

// Legacy logger compatibility (existing logger.ts)
export {
  Logger,
  ModuleLogger,
  createNoopModuleLogger,
  normalizeLoggingConfig,
  formatLocalTime,
  UNIFIED_LOG_FILE_NAME,
} from './logger.js';
