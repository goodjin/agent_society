/**
 * Logger Factory
 * Provides easy creation of configured loggers
 */

import {
  StructuredLogger,
  LogTransport,
  ConsoleTransport,
  FileTransport,
  CompositeTransport,
  DistributedTracer,
  LoggerConfig,
  LogLevel,
} from './structured_logger.js';

export interface LoggerFactoryOptions {
  enabled?: boolean;
  logsDir?: string | null;
  defaultLevel?: LogLevel;
  levels?: Record<string, LogLevel>;
  consoleOutput?: boolean;
  structured?: boolean;
  fileTransport?: boolean;
  bufferSize?: number;
  batchInterval?: number;
  environment?: string;
  version?: string;
  enableTracing?: boolean;
}

/**
 * Create a configured structured logger
 */
export function createLogger(options: LoggerFactoryOptions = {}): StructuredLogger {
  const config: LoggerConfig = {
    enabled: options.enabled !== false,
    logsDir: options.logsDir || null,
    defaultLevel: options.defaultLevel || 'info',
    levels: options.levels || {},
    consoleOutput: options.consoleOutput !== false,
    structured: options.structured || false,
    metadata: {
      environment: options.environment || process.env.NODE_ENV || 'development',
      version: options.version,
    },
  };

  const transports: LogTransport[] = [];

  // Add console transport
  if (config.consoleOutput) {
    transports.push(new ConsoleTransport(config.structured));
  }

  // Add file transport if logs dir is specified
  if (options.fileTransport && config.logsDir) {
    transports.push(
      new FileTransport(config.logsDir, {
        bufferSize: options.bufferSize,
        batchInterval: options.batchInterval,
      })
    );
  }

  const transport = transports.length === 1 ? transports[0] : new CompositeTransport(transports);

  const tracer = options.enableTracing ? new DistributedTracer() : undefined;

  return new StructuredLogger(config, transport, tracer);
}

/**
 * Create a logger with default production settings
 */
export function createProductionLogger(logsDir: string): StructuredLogger {
  return createLogger({
    enabled: true,
    logsDir,
    defaultLevel: 'info',
    consoleOutput: false,
    structured: true,
    fileTransport: true,
    bufferSize: 100,
    batchInterval: 5000,
    environment: 'production',
    enableTracing: true,
  });
}

/**
 * Create a logger with default development settings
 */
export function createDevelopmentLogger(): StructuredLogger {
  return createLogger({
    enabled: true,
    logsDir: null,
    defaultLevel: 'debug',
    consoleOutput: true,
    structured: false,
    fileTransport: false,
    environment: 'development',
    enableTracing: false,
  });
}

/**
 * Create a logger for testing (no output)
 */
export function createTestLogger(): StructuredLogger {
  return createLogger({
    enabled: false,
    defaultLevel: 'trace',
    consoleOutput: false,
    fileTransport: false,
  });
}

/**
 * Create a logger for a specific module
 */
export function createModuleLogger(
  moduleName: string,
  baseLogger: StructuredLogger
): StructuredLogger {
  return baseLogger.child({ module: moduleName });
}

/**
 * Get or create global tracer
 */
let globalTracer: DistributedTracer | undefined;

export function getGlobalTracer(): DistributedTracer {
  if (!globalTracer) {
    globalTracer = new DistributedTracer();
  }
  return globalTracer;
}

/**
 * Create a logger with tracing enabled
 */
export function createTracedLogger(options: LoggerFactoryOptions = {}): {
  logger: StructuredLogger;
  tracer: DistributedTracer;
} {
  const tracer = getGlobalTracer();
  const logger = createLogger({
    ...options,
    enableTracing: true,
  });

  return { logger, tracer };
}
