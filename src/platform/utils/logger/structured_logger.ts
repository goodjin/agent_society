/**
 * Structured Logger Implementation for AI Society
 * Implements T-035-01: Structured Logging
 */

import os from 'node:os';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface LogContext {
  [key: string]: any;
  agentId?: string;
  roleId?: string;
  roleName?: string;
  taskId?: string;
  messageId?: string;
  workspaceId?: string;
  userId?: string;
  sessionId?: string;
}

export interface ErrorInfo {
  name: string;
  message: string;
  stack?: string;
  code?: string;
  metadata?: Record<string, any>;
}

export interface TraceInfo {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  sampled?: boolean;
}

export interface StructuredLogEntry {
  timestamp: Date;
  level: LogLevel;
  message: string;
  context: LogContext;
  trace?: TraceInfo;
  error?: ErrorInfo;
  metadata?: {
    hostname?: string;
    pid?: number;
    environment?: string;
    version?: string;
  };
}

export interface LoggerConfig {
  enabled: boolean;
  logsDir: string | null;
  defaultLevel: LogLevel;
  levels: Record<string, LogLevel>;
  consoleOutput: boolean;
  structured: boolean;
  metadata?: {
    environment?: string;
    version?: string;
  };
}

const LEVEL_VALUE: Record<LogLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50
};

/**
 * Structured Logger class that implements JSON-based logging with context
 */
export class StructuredLogger {
  private config: LoggerConfig;
  private baseContext: LogContext;
  private transport: LogTransport;
  private tracer?: DistributedTracer;
  private metadata: StructuredLogEntry['metadata'];

  constructor(
    config: LoggerConfig,
    transport: LogTransport,
    tracer?: DistributedTracer
  ) {
    this.config = config;
    this.transport = transport;
    this.tracer = tracer;
    this.baseContext = {};
    this.metadata = {
      hostname: os.hostname(),
      pid: process.pid,
      environment: config.metadata?.environment || process.env.NODE_ENV || 'development',
      version: config.metadata?.version
    };
  }

  /**
   * Add base context that will be included in all log entries
   */
  setBaseContext(context: LogContext): void {
    this.baseContext = { ...this.baseContext, ...context };
  }

  /**
   * Create a child logger with additional context
   */
  child(context: LogContext): StructuredLogger {
    const childLogger = new StructuredLogger(
      this.config,
      this.transport,
      this.tracer
    );
    childLogger.baseContext = { ...this.baseContext, ...context };
    childLogger.metadata = this.metadata;
    return childLogger;
  }

  /**
   * Main logging method
   */
  log(
    level: LogLevel,
    message: string,
    context?: LogContext,
    error?: Error
  ): void {
    if (!this.config.enabled) {
      return;
    }

    const effectiveLevel = this.config.levels['default'] || this.config.defaultLevel;
    if (LEVEL_VALUE[level] < LEVEL_VALUE[effectiveLevel]) {
      return;
    }

    const entry: StructuredLogEntry = {
      timestamp: new Date(),
      level,
      message,
      context: { ...this.baseContext, ...context },
      trace: this.tracer?.getCurrentTrace(),
      metadata: this.metadata
    };

    if (error) {
      entry.error = this.serializeError(error);
    }

    this.transport.send(entry);
  }

  trace(message: string, context?: LogContext): void {
    this.log('trace', message, context);
  }

  debug(message: string, context?: LogContext): void {
    this.log('debug', message, context);
  }

  info(message: string, context?: LogContext): void {
    this.log('info', message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.log('warn', message, context);
  }

  error(message: string, error?: Error, context?: LogContext): void {
    this.log('error', message, context, error);
  }

  /**
   * Serialize error to ErrorInfo
   */
  private serializeError(error: Error): ErrorInfo {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      code: (error as any).code,
      metadata: (error as any).metadata
    };
  }

  /**
   * Flush any pending logs
   */
  async flush(): Promise<void> {
    await this.transport.flush();
  }

  /**
   * Shutdown the logger
   */
  async shutdown(): Promise<void> {
    await this.flush();
    await this.transport.shutdown();
  }
}

/**
 * Log Transport interface and implementations
 * Implements T-035-02: Log Transport
 */
export interface LogTransport {
  send(entry: StructuredLogEntry): void;
  flush(): Promise<void>;
  shutdown(): Promise<void>;
}

export interface TransportConfig {
  bufferSize?: number;
  batchInterval?: number;
  maxRetries?: number;
  retryDelay?: number;
}

/**
 * Console Transport - outputs to console
 */
export class ConsoleTransport implements LogTransport {
  private structured: boolean;

  constructor(structured = false) {
    this.structured = structured;
  }

  send(entry: StructuredLogEntry): void {
    const output = this.structured
      ? JSON.stringify(entry, this.dateReplacer, 2)
      : this.formatConsole(entry);

    const stream = entry.level === 'error' || entry.level === 'warn'
      ? process.stderr
      : process.stdout;

    stream.write(output + '\n');
  }

  async flush(): Promise<void> {
    // Nothing to flush for console
  }

  async shutdown(): Promise<void> {
    // Nothing to shutdown for console
  }

  private formatConsole(entry: StructuredLogEntry): string {
    const timestamp = entry.timestamp.toISOString();
    const level = entry.level.toUpperCase().padEnd(5);
    const context = Object.keys(entry.context).length > 0
      ? ` ${JSON.stringify(entry.context)}`
      : '';
    const trace = entry.trace ? ` [trace:${entry.trace.traceId}]` : '';
    return `${timestamp} [${level}]${trace} ${entry.message}${context}`;
  }

  private dateReplacer(key: string, value: any): any {
    if (value instanceof Date) {
      return value.toISOString();
    }
    return value;
  }
}

/**
 * File Transport with buffering and batch sending
 */
export class FileTransport implements LogTransport {
  private buffer: StructuredLogEntry[] = [];
  private config: Required<TransportConfig>;
  private timer?: NodeJS.Timeout;
  private logDir: string;
  private runDir: string;
  private systemFilePath: string;
  private ready: boolean = false;
  private readyPromise?: Promise<void>;

  constructor(
    logDir: string,
    config: TransportConfig = {}
  ) {
    this.logDir = logDir;
    this.config = {
      bufferSize: config.bufferSize || 100,
      batchInterval: config.batchInterval || 5000,
      maxRetries: config.maxRetries || 3,
      retryDelay: config.retryDelay || 1000
    };
    const runDirName = this.buildRunDirName();
    this.runDir = path.resolve(this.logDir, runDirName);
    this.systemFilePath = path.resolve(this.runDir, 'structured.log');

    this.initialize();
    this.startBatchTimer();
  }

  private async initialize(): Promise<void> {
    if (this.ready) return;
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = (async () => {
      await fs.mkdir(this.logDir, { recursive: true });
      await fs.mkdir(this.runDir, { recursive: true });
      this.ready = true;
    })();

    await this.readyPromise;
  }

  send(entry: StructuredLogEntry): void {
    this.buffer.push(entry);

    if (this.buffer.length >= this.config.bufferSize) {
      this.flush().catch(err => {
        process.stderr.write(`Failed to flush logs: ${err.message}\n`);
      });
    }
  }

  async flush(): Promise<void> {
    if (this.buffer.length === 0) {
      return;
    }

    await this.initialize();

    const entries = [...this.buffer];
    this.buffer = [];

    const lines = entries.map(entry =>
      JSON.stringify(entry, this.dateReplacer)
    ).join('\n') + '\n';

    await this.writeWithRetry(this.systemFilePath, lines);
  }

  async shutdown(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
    }
    await this.flush();
  }

  private startBatchTimer(): void {
    this.timer = setInterval(() => {
      this.flush().catch(err => {
        process.stderr.write(`Failed to flush logs: ${err.message}\n`);
      });
    }, this.config.batchInterval);
  }

  private async writeWithRetry(filePath: string, data: string): Promise<void> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.config.maxRetries; attempt++) {
      try {
        await fs.appendFile(filePath, data, 'utf8');
        return;
      } catch (error) {
        lastError = error as Error;
        if (attempt < this.config.maxRetries - 1) {
          await this.delay(this.config.retryDelay * (attempt + 1));
        }
      }
    }

    throw lastError;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private buildRunDirName(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
    );
  }

  private dateReplacer(key: string, value: any): any {
    if (value instanceof Date) {
      return value.toISOString();
    }
    return value;
  }
}

/**
 * Composite Transport - sends to multiple transports
 */
export class CompositeTransport implements LogTransport {
  private transports: LogTransport[];

  constructor(transports: LogTransport[]) {
    this.transports = transports;
  }

  send(entry: StructuredLogEntry): void {
    this.transports.forEach(transport => {
      try {
        transport.send(entry);
      } catch (error) {
        process.stderr.write(`Transport error: ${(error as Error).message}\n`);
      }
    });
  }

  async flush(): Promise<void> {
    await Promise.all(
      this.transports.map(transport => transport.flush())
    );
  }

  async shutdown(): Promise<void> {
    await Promise.all(
      this.transports.map(transport => transport.shutdown())
    );
  }
}

/**
 * Distributed Tracing
 * Implements T-035-04: Distributed Tracing
 */

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTime: Date;
  endTime?: Date;
  tags?: Record<string, any>;
  status?: string;
}

export class DistributedTracer {
  private currentTrace: TraceInfo | null = null;
  private currentSpan: Span | null = null;
  private spans: Span[] = [];

  /**
   * Generate a unique trace ID
   */
  generateTraceId(): string {
    return this.generateId('trace');
  }

  /**
   * Generate a unique span ID
   */
  generateSpanId(): string {
    return this.generateId('span');
  }

  /**
   * Start a new trace
   */
  startTrace(name: string, tags?: Record<string, any>): Span {
    const traceId = this.generateTraceId();
    const spanId = this.generateSpanId();

    const span: Span = {
      traceId,
      spanId,
      name,
      startTime: new Date(),
      tags
    };

    this.currentTrace = {
      traceId,
      spanId,
      sampled: true
    };

    this.currentSpan = span;
    this.spans.push(span);

    return span;
  }

  /**
   * Continue an existing trace
   */
  continueTrace(traceInfo: TraceInfo): void {
    this.currentTrace = traceInfo;
  }

  /**
   * Start a new child span
   */
  startSpan(name: string, tags?: Record<string, any>): Span | null {
    if (!this.currentTrace) {
      return null;
    }

    const spanId = this.generateSpanId();
    const span: Span = {
      traceId: this.currentTrace.traceId,
      spanId,
      parentSpanId: this.currentSpan?.spanId,
      name,
      startTime: new Date(),
      tags
    };

    this.currentSpan = span;
    this.spans.push(span);
    this.currentTrace.spanId = spanId;

    return span;
  }

  /**
   * Finish the current span
   */
  finishSpan(status?: string): Span | null {
    if (!this.currentSpan) {
      return null;
    }

    this.currentSpan.endTime = new Date();
    this.currentSpan.status = status;

    const finished = this.currentSpan;

    if (this.currentSpan.parentSpanId) {
      const parent = this.spans.find(
        s => s.spanId === this.currentSpan!.parentSpanId
      );
      this.currentSpan = parent || null;
    } else {
      this.currentSpan = null;
      this.currentTrace = null;
    }

    return finished;
  }

  /**
   * Get current trace info
   */
  getCurrentTrace(): TraceInfo | undefined {
    return this.currentTrace || undefined;
  }

  /**
   * Extract trace info from headers
   */
  extractTrace(headers: Record<string, string>): TraceInfo | null {
    const traceHeader = headers['x-trace-id'] || headers['traceparent'];
    if (!traceHeader) {
      return null;
    }

    const parts = traceHeader.split('-');
    if (parts.length >= 2) {
      return {
        traceId: parts[0],
        spanId: parts[1] || this.generateSpanId(),
        parentSpanId: parts[2],
        sampled: parts[3] === '1'
      };
    }

    return null;
  }

  /**
   * Inject trace info into headers
   */
  injectTrace(headers: Record<string, string>): void {
    if (!this.currentTrace) {
      return;
    }

    const { traceId, spanId, parentSpanId, sampled } = this.currentTrace;
    headers['x-trace-id'] = [
      traceId,
      spanId,
      parentSpanId || '',
      sampled ? '1' : '0'
    ].join('-');
  }

  /**
   * Get all completed spans
   */
  getSpans(): Span[] {
    return [...this.spans];
  }

  /**
   * Clear all spans
   */
  clearSpans(): void {
    this.spans = [];
  }

  private generateId(prefix: string): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 15);
    return `${prefix}-${timestamp}-${random}`;
  }
}

/**
 * Log Analytics
 * Implements T-035-05: Log Analytics
 */

export interface LogFilter {
  level?: LogLevel[];
  startTime?: Date;
  endTime?: Date;
  context?: LogContext;
  traceId?: string;
  messagePattern?: string;
}

export interface LogAggregate {
  level: string;
  count: number;
  percentage: number;
}

export interface LogAnalytics {
  totalLogs: number;
  byLevel: LogAggregate[];
  topMessages: Array<{ message: string; count: number }>;
  errorRate: number;
  avgLogsPerMinute: number;
}

export class LogAnalyticsEngine {
  private logs: StructuredLogEntry[] = [];

  addLog(entry: StructuredLogEntry): void {
    this.logs.push(entry);
  }

  search(filter: LogFilter): StructuredLogEntry[] {
    return this.logs.filter(log => this.matchesFilter(log, filter));
  }

  aggregate(filter?: LogFilter): LogAnalytics {
    const filteredLogs = filter ? this.search(filter) : this.logs;

    const byLevel = this.groupByLevel(filteredLogs);
    const topMessages = this.getTopMessages(filteredLogs, 5);
    const errorRate = this.calculateErrorRate(filteredLogs);
    const avgLogsPerMinute = this.calculateAvgLogsPerMinute(filteredLogs);

    return {
      totalLogs: filteredLogs.length,
      byLevel,
      topMessages,
      errorRate,
      avgLogsPerMinute
    };
  }

  private matchesFilter(log: StructuredLogEntry, filter: LogFilter): boolean {
    if (filter.level && !filter.level.includes(log.level)) {
      return false;
    }

    if (filter.startTime && log.timestamp < filter.startTime) {
      return false;
    }

    if (filter.endTime && log.timestamp > filter.endTime) {
      return false;
    }

    if (filter.traceId && log.trace?.traceId !== filter.traceId) {
      return false;
    }

    if (filter.context) {
      for (const [key, value] of Object.entries(filter.context)) {
        if (log.context[key] !== value) {
          return false;
        }
      }
    }

    if (filter.messagePattern) {
      const pattern = new RegExp(filter.messagePattern, 'i');
      if (!pattern.test(log.message)) {
        return false;
      }
    }

    return true;
  }

  private groupByLevel(logs: StructuredLogEntry[]): LogAggregate[] {
    const groups: Record<string, number> = {};

    logs.forEach(log => {
      groups[log.level] = (groups[log.level] || 0) + 1;
    });

    const total = logs.length;

    return Object.entries(groups).map(([level, count]) => ({
      level,
      count,
      percentage: (count / total) * 100
    }));
  }

  private getTopMessages(logs: StructuredLogEntry[], limit: number): Array<{ message: string; count: number }> {
    const messageCounts: Record<string, number> = {};

    logs.forEach(log => {
      messageCounts[log.message] = (messageCounts[log.message] || 0) + 1;
    });

    return Object.entries(messageCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, limit)
      .map(([message, count]) => ({ message, count }));
  }

  private calculateErrorRate(logs: StructuredLogEntry[]): number {
    if (logs.length === 0) return 0;
    const errorCount = logs.filter(log => log.level === 'error').length;
    return (errorCount / logs.length) * 100;
  }

  private calculateAvgLogsPerMinute(logs: StructuredLogEntry[]): number {
    if (logs.length === 0) return 0;

    const timestamps = logs.map(log => log.timestamp.getTime());
    const minTime = Math.min(...timestamps);
    const maxTime = Math.max(...timestamps);
    const durationMinutes = (maxTime - minTime) / (1000 * 60);

    if (durationMinutes === 0) return logs.length;
    return logs.length / durationMinutes;
  }

  clear(): void {
    this.logs = [];
  }
}
