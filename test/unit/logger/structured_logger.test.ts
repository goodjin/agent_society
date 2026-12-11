// @ts-nocheck
/**
 * Unit tests for Structured Logger
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  StructuredLogger,
  ConsoleTransport,
  FileTransport,
  CompositeTransport,
  DistributedTracer,
  LogAnalyticsEngine,
  LogLevel,
  LogContext,
  TraceInfo
} from '../../../src/platform/utils/logger/structured_logger.ts';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { rmSync } from 'node:fs';

describe('StructuredLogger', () => {
  let testDir: string;
  let mockTransport: any;

  beforeEach(() => {
    testDir = path.join(process.cwd(), 'test-temp', 'logger-test-' + Date.now());
    mockTransport = {
      entries: [],
      send(entry: any) {
        this.entries.push(entry);
      },
      async flush() {},
      async shutdown() {}
    };
  });

  afterEach(async () => {
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch (e) {
      // Ignore cleanup errors
    }
  });

  describe('Construction', () => {
    it('should create a logger with default config', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      expect(logger).toBeDefined();
    });

    it('should create a child logger with additional context', () => {
      const parent = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      parent.setBaseContext({ module: 'parent' });

      const child = parent.child({ submodule: 'child' });

      expect(child).toBeDefined();
    });
  });

  describe('Logging', () => {
    it('should log trace messages', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'trace',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.trace('test message');

      expect(mockTransport.entries.length).toBe(1);
      expect(mockTransport.entries[0].level).toBe('trace');
      expect(mockTransport.entries[0].message).toBe('test message');
    });

    it('should log debug messages', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'debug',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.debug('test message');

      expect(mockTransport.entries.length).toBe(1);
      expect(mockTransport.entries[0].level).toBe('debug');
    });

    it('should log info messages', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.info('test message');

      expect(mockTransport.entries.length).toBe(1);
      expect(mockTransport.entries[0].level).toBe('info');
    });

    it('should log warn messages', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'warn',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.warn('test message');

      expect(mockTransport.entries.length).toBe(1);
      expect(mockTransport.entries[0].level).toBe('warn');
    });

    it('should log error messages', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'error',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      const error = new Error('test error');
      logger.error('test message', error);

      expect(mockTransport.entries.length).toBe(1);
      expect(mockTransport.entries[0].level).toBe('error');
      expect(mockTransport.entries[0].error).toBeDefined();
      expect(mockTransport.entries[0].error?.message).toBe('test error');
    });

    it('should include context in log entries', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      const context: LogContext = { userId: '123', action: 'test' };
      logger.info('test message', context);

      expect(mockTransport.entries[0].context).toMatchObject(context);
    });

    it('should respect log level filtering', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'warn',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.trace('trace');
      logger.debug('debug');
      logger.info('info');
      logger.warn('warn');
      logger.error('error');

      expect(mockTransport.entries.length).toBe(2); // Only warn and error
    });

    it('should not log when disabled', () => {
      const logger = new StructuredLogger(
        {
          enabled: false,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.info('test message');

      expect(mockTransport.entries.length).toBe(0);
    });
  });

  describe('Base Context', () => {
    it('should include base context in all log entries', () => {
      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      logger.setBaseContext({ app: 'test', version: '1.0' });

      logger.info('message 1');
      logger.info('message 2', { extra: 'data' });

      expect(mockTransport.entries[0].context).toMatchObject({ app: 'test', version: '1.0' });
      expect(mockTransport.entries[1].context).toMatchObject({
        app: 'test',
        version: '1.0',
        extra: 'data'
      });
    });
  });

  describe('Child Logger', () => {
    it('should inherit base context from parent', () => {
      const parent = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        mockTransport
      );

      parent.setBaseContext({ app: 'test' });

      const child = parent.child({ module: 'child' });
      child.info('test message');

      expect(mockTransport.entries[0].context).toMatchObject({ app: 'test', module: 'child' });
    });
  });

  describe('Flush and Shutdown', () => {
    it('should flush pending logs', async () => {
      let flushed = false;
      const flushTransport = {
        send() {},
        async flush() {
          flushed = true;
        },
        async shutdown() {}
      };

      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        flushTransport
      );

      await logger.flush();
      expect(flushed).toBe(true);
    });

    it('should shutdown properly', async () => {
      let shutdown = false;
      const shutdownTransport = {
        send() {},
        async flush() {},
        async shutdown() {
          shutdown = true;
        }
      };

      const logger = new StructuredLogger(
        {
          enabled: true,
          logsDir: null,
          defaultLevel: 'info',
          levels: {},
          consoleOutput: false,
          structured: false
        },
        shutdownTransport
      );

      await logger.shutdown();
      expect(shutdown).toBe(true);
    });
  });
});

describe('FileTransport', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = path.join(process.cwd(), 'test-temp', 'file-transport-' + Date.now());
  });

  afterEach(async () => {
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch (e) {
      // Ignore cleanup errors
    }
  });

  it('should buffer and batch log entries', async () => {
    const transport = new FileTransport(testDir, {
      bufferSize: 5,
      batchInterval: 1000
    });

    // Wait for initialization to complete
    await new Promise(resolve => setTimeout(resolve, 100));

    for (let i = 0; i < 3; i++) {
      transport.send({
        timestamp: new Date(),
        level: 'info',
        message: `message ${i}`,
        context: {}
      });
    }

    // Should not flush yet (buffer not full)
    const filesBeforeFlush = await fs.readdir(testDir).catch(() => []);
    expect(filesBeforeFlush.length).toBeGreaterThanOrEqual(1); // Run dir should be created

    await transport.flush();
    await transport.shutdown();

    // After flush, file should be created
    const runDirs = await fs.readdir(testDir);
    expect(runDirs.length).toBeGreaterThan(0);
  });

  it('should flush when buffer is full', async () => {
    let flushCount = 0;

    const transport = new FileTransport(testDir, {
      bufferSize: 3,
      batchInterval: 10000
    });

    // Mock the write method to count flushes
    const originalFlush = transport.flush.bind(transport);
    transport.flush = async () => {
      flushCount++;
      await originalFlush();
    };

    for (let i = 0; i < 5; i++) {
      transport.send({
        timestamp: new Date(),
        level: 'info',
        message: `message ${i}`,
        context: {}
      });
    }

    // Wait for async flush to complete
    await new Promise(resolve => setTimeout(resolve, 100));

    // Should flush when buffer reaches capacity
    expect(flushCount).toBeGreaterThan(0);

    await transport.shutdown();
  });
});

describe('CompositeTransport', () => {
  it('should send to all transports', () => {
    const transport1 = {
      entries: [] as any[],
      send(entry: any) { this.entries.push(entry); },
      async flush() {},
      async shutdown() {}
    };

    const transport2 = {
      entries: [] as any[],
      send(entry: any) { this.entries.push(entry); },
      async flush() {},
      async shutdown() {}
    };

    const composite = new CompositeTransport([transport1, transport2]);

    const entry = {
      timestamp: new Date(),
      level: 'info' as LogLevel,
      message: 'test',
      context: {}
    };

    composite.send(entry);

    expect(transport1.entries).toHaveLength(1);
    expect(transport2.entries).toHaveLength(1);
  });

  it('should flush all transports', async () => {
    let flushed1 = false;
    let flushed2 = false;

    const transport1 = {
      send() {},
      async flush() { flushed1 = true; },
      async shutdown() {}
    };

    const transport2 = {
      send() {},
      async flush() { flushed2 = true; },
      async shutdown() {}
    };

    const composite = new CompositeTransport([transport1, transport2]);

    await composite.flush();

    expect(flushed1).toBe(true);
    expect(flushed2).toBe(true);
  });
});

describe('DistributedTracer', () => {
  let tracer: DistributedTracer;

  beforeEach(() => {
    tracer = new DistributedTracer();
  });

  it('should generate unique trace IDs', () => {
    const traceId1 = tracer.generateTraceId();
    const traceId2 = tracer.generateTraceId();

    expect(traceId1).toBeDefined();
    expect(traceId2).toBeDefined();
    expect(traceId1).not.toBe(traceId2);
  });

  it('should generate unique span IDs', () => {
    const spanId1 = tracer.generateSpanId();
    const spanId2 = tracer.generateSpanId();

    expect(spanId1).toBeDefined();
    expect(spanId2).toBeDefined();
    expect(spanId1).not.toBe(spanId2);
  });

  it('should start a new trace', () => {
    const span = tracer.startTrace('operation', { key: 'value' });

    expect(span).toBeDefined();
    expect(span.traceId).toBeDefined();
    expect(span.spanId).toBeDefined();
    expect(span.name).toBe('operation');
    expect(span.tags).toMatchObject({ key: 'value' });
    expect(span.startTime).toBeDefined();
  });

  it('should create child spans', () => {
    tracer.startTrace('parent');

    const child = tracer.startSpan('child');

    expect(child).toBeDefined();
    expect(child?.parentSpanId).toBeDefined();
    expect(child?.traceId).toBe(tracer.getCurrentTrace()?.traceId);
  });

  it('should finish the current span', () => {
    tracer.startTrace('operation');

    const finished = tracer.finishSpan('success');

    expect(finished).toBeDefined();
    expect(finished?.endTime).toBeDefined();
    expect(finished?.status).toBe('success');
  });

  it('should provide current trace info', () => {
    tracer.startTrace('operation');

    const trace = tracer.getCurrentTrace();

    expect(trace).toBeDefined();
    expect(trace?.traceId).toBeDefined();
    expect(trace?.spanId).toBeDefined();
  });

  it('should extract trace from headers', () => {
    const headers: Record<string, string> = {
      'x-trace-id': 'trace123-span123--1'
    };

    const trace = tracer.extractTrace(headers);

    expect(trace).toBeDefined();
    expect(trace?.traceId).toBe('trace123');
    expect(trace?.spanId).toBe('span123');
  });

  it('should inject trace into headers', () => {
    tracer.startTrace('operation');

    const headers: Record<string, string> = {};
    tracer.injectTrace(headers);

    expect(headers['x-trace-id']).toBeDefined();
  });

  it('should continue an existing trace', () => {
    const traceInfo: TraceInfo = {
      traceId: 'existing-trace',
      spanId: 'existing-span'
    };

    tracer.continueTrace(traceInfo);

    const current = tracer.getCurrentTrace();
    expect(current?.traceId).toBe('existing-trace');
  });

  it('should track all spans', () => {
    tracer.startTrace('parent');
    tracer.startSpan('child1');
    tracer.finishSpan();
    tracer.startSpan('child2');
    tracer.finishSpan();

    const spans = tracer.getSpans();
    expect(spans.length).toBe(3);
  });

  it('should clear spans', () => {
    tracer.startTrace('operation');
    tracer.startSpan('child');

    tracer.clearSpans();

    const spans = tracer.getSpans();
    expect(spans.length).toBe(0);
  });
});

describe('LogAnalyticsEngine', () => {
  let engine: LogAnalyticsEngine;

  beforeEach(() => {
    engine = new LogAnalyticsEngine();
  });

  it('should add and search logs', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'test message',
      context: { userId: '123' }
    });

    const results = engine.search({});

    expect(results).toHaveLength(1);
  });

  it('should filter by log level', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'info message',
      context: {}
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'error',
      message: 'error message',
      context: {}
    });

    const errors = engine.search({ level: ['error'] });

    expect(errors).toHaveLength(1);
    expect(errors[0].level).toBe('error');
  });

  it('should filter by time range', () => {
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    engine.addLog({
      timestamp: yesterday,
      level: 'info',
      message: 'old message',
      context: {}
    });

    engine.addLog({
      timestamp: now,
      level: 'info',
      message: 'new message',
      context: {}
    });

    const recent = engine.search({
      startTime: new Date(now.getTime() - 60 * 60 * 1000)
    });

    expect(recent).toHaveLength(1);
    expect(recent[0].message).toBe('new message');
  });

  it('should filter by context', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'message 1',
      context: { userId: '123' }
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'message 2',
      context: { userId: '456' }
    });

    const results = engine.search({ context: { userId: '123' } });

    expect(results).toHaveLength(1);
    expect(results[0].context.userId).toBe('123');
  });

  it('should filter by trace ID', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'message 1',
      context: {},
      trace: { traceId: 'trace-123', spanId: 'span-123' }
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'message 2',
      context: {},
      trace: { traceId: 'trace-456', spanId: 'span-456' }
    });

    const results = engine.search({ traceId: 'trace-123' });

    expect(results).toHaveLength(1);
    expect(results[0].trace?.traceId).toBe('trace-123');
  });

  it('should aggregate logs', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'message 1',
      context: {}
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'error',
      message: 'error message',
      context: {}
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'error',
      message: 'error message',
      context: {}
    });

    const analytics = engine.aggregate();

    expect(analytics.totalLogs).toBe(3);
    expect(analytics.byLevel).toHaveLength(2);
    expect(analytics.errorRate).toBeCloseTo(66.67, 1);
  });

  it('should calculate error rate', () => {
    for (let i = 0; i < 10; i++) {
      engine.addLog({
        timestamp: new Date(),
        level: i < 2 ? 'error' : 'info',
        message: `message ${i}`,
        context: {}
      });
    }

    const analytics = engine.aggregate();
    expect(analytics.errorRate).toBe(20);
  });

  it('should find top messages', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'common message',
      context: {}
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'common message',
      context: {}
    });

    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'rare message',
      context: {}
    });

    const analytics = engine.aggregate();

    expect(analytics.topMessages).toHaveLength(2);
    expect(analytics.topMessages[0].message).toBe('common message');
    expect(analytics.topMessages[0].count).toBe(2);
  });

  it('should clear logs', () => {
    engine.addLog({
      timestamp: new Date(),
      level: 'info',
      message: 'test',
      context: {}
    });

    engine.clear();

    const results = engine.search({});
    expect(results).toHaveLength(0);
  });
});
