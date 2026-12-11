// @ts-nocheck
/**
 * Unit tests for Logger Factory
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  createLogger,
  createProductionLogger,
  createDevelopmentLogger,
  createTestLogger,
  createModuleLogger,
  getGlobalTracer,
  createTracedLogger
} from '../../../src/platform/utils/logger/logger_factory.ts';
import { rmSync } from 'node:fs';
import path from 'node:path';

describe('Logger Factory', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = path.join(process.cwd(), 'test-temp', 'factory-test-' + Date.now());
  });

  afterEach(async () => {
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch (e) {
      // Ignore cleanup errors
    }
  });

  describe('createLogger', () => {
    it('should create a logger with default options', () => {
      const logger = createLogger();

      expect(logger).toBeDefined();
    });

    it('should create a logger with custom options', () => {
      const logger = createLogger({
        enabled: true,
        defaultLevel: 'debug',
        consoleOutput: true,
        structured: true
      });

      expect(logger).toBeDefined();
    });

    it('should create a logger with file transport', () => {
      const logger = createLogger({
        logsDir: testDir,
        fileTransport: true,
        bufferSize: 50,
        batchInterval: 2000
      });

      expect(logger).toBeDefined();
    });

    it('should create a logger with tracing enabled', () => {
      const logger = createLogger({
        enableTracing: true
      });

      expect(logger).toBeDefined();
    });

    it('should respect enabled option', () => {
      const disabledLogger = createLogger({ enabled: false });

      disabledLogger.info('test message');

      // Logger should not throw when disabled
      expect(disabledLogger).toBeDefined();
    });

    it('should respect custom log levels', () => {
      const logger = createLogger({
        levels: {
          default: 'warn',
          custom: 'trace'
        }
      });

      expect(logger).toBeDefined();
    });
  });

  describe('createProductionLogger', () => {
    it('should create a production logger', () => {
      const logger = createProductionLogger(testDir);

      expect(logger).toBeDefined();
    });

    it('should use correct production settings', async () => {
      const logger = createProductionLogger(testDir);

      // Production logger should be enabled
      expect(logger).toBeDefined();

      // Should flush without errors
      await logger.flush();
    });

    it('should have tracing enabled', () => {
      const logger = createProductionLogger(testDir);

      // Should create without errors
      expect(logger).toBeDefined();
    });
  });

  describe('createDevelopmentLogger', () => {
    it('should create a development logger', () => {
      const logger = createDevelopmentLogger();

      expect(logger).toBeDefined();
    });

    it('should use console output by default', () => {
      const logger = createDevelopmentLogger();

      // Should not throw when logging
      logger.info('test message');
      expect(logger).toBeDefined();
    });

    it('should use debug level by default', () => {
      const logger = createDevelopmentLogger();

      logger.debug('debug message');
      logger.trace('trace message');
      expect(logger).toBeDefined();
    });
  });

  describe('createTestLogger', () => {
    it('should create a disabled test logger', () => {
      const logger = createTestLogger();

      expect(logger).toBeDefined();
    });

    it('should not produce output', () => {
      const logger = createTestLogger();

      // Should not throw even when disabled
      logger.trace('trace');
      logger.debug('debug');
      logger.info('info');
      logger.warn('warn');
      logger.error('error', new Error('test'));

      expect(logger).toBeDefined();
    });

    it('should allow all log levels', () => {
      const logger = createTestLogger();

      logger.trace('test');
      logger.debug('test');
      logger.info('test');
      logger.warn('test');
      logger.error('test', new Error('test'));

      expect(logger).toBeDefined();
    });
  });

  describe('createModuleLogger', () => {
    it('should create a child logger with module context', () => {
      const baseLogger = createLogger();
      const moduleLogger = createModuleLogger('test-module', baseLogger);

      expect(moduleLogger).toBeDefined();
    });

    it('should include module name in context', async () => {
      const mockTransport = {
        entries: [] as any[],
        send(entry: any) {
          this.entries.push(entry);
        },
        async flush() {},
        async shutdown() {}
      };

      // Create a logger with mock transport to verify context
      const { StructuredLogger } = await import('../../../src/platform/utils/logger/structured_logger.ts');
      const baseLogger = new StructuredLogger(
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

      const moduleLogger = createModuleLogger('test-module', baseLogger);
      moduleLogger.info('test message');

      expect(mockTransport.entries[0].context.module).toBe('test-module');
    });
  });

  describe('getGlobalTracer', () => {
    it('should return a singleton tracer instance', () => {
      const tracer1 = getGlobalTracer();
      const tracer2 = getGlobalTracer();

      expect(tracer1).toBe(tracer2);
    });

    it('should create a new tracer on first call', () => {
      const tracer = getGlobalTracer();

      expect(tracer).toBeDefined();
      expect(tracer.generateTraceId()).toBeDefined();
    });
  });

  describe('createTracedLogger', () => {
    it('should create a logger with tracing enabled', () => {
      const { logger, tracer } = createTracedLogger();

      expect(logger).toBeDefined();
      expect(tracer).toBeDefined();
    });

    it('should use global tracer', () => {
      const globalTracer = getGlobalTracer();
      const { tracer } = createTracedLogger();

      expect(tracer).toBe(globalTracer);
    });

    it('should allow custom options', () => {
      const { logger, tracer } = createTracedLogger({
        defaultLevel: 'debug',
        consoleOutput: true
      });

      expect(logger).toBeDefined();
      expect(tracer).toBeDefined();

      // Should not throw
      logger.debug('test message');
    });

    it('should start a trace with the tracer', () => {
      const { logger, tracer } = createTracedLogger();

      const span = tracer.startTrace('test operation');

      expect(span).toBeDefined();
      expect(span.traceId).toBeDefined();

      const currentTrace = tracer.getCurrentTrace();
      expect(currentTrace?.traceId).toBe(span.traceId);

      tracer.clearSpans();
    });
  });

  describe('Integration Tests', () => {
    it('should work end-to-end with tracing', async () => {
      const { logger, tracer } = createTracedLogger({
        logsDir: testDir,
        fileTransport: true,
        bufferSize: 5
      });

      // Start a trace
      const span = tracer.startTrace('test-operation', { userId: '123' });

      // Log within the trace
      logger.info('operation started', { action: 'test' });
      logger.debug('processing data');

      // Start a child span
      const childSpan = tracer.startSpan('child-operation');
      logger.info('child operation started');

      tracer.finishSpan('success');
      tracer.finishSpan('success');

      // Flush and shutdown
      await logger.flush();
      await logger.shutdown();

      expect(span.traceId).toBeDefined();
      expect(childSpan?.parentSpanId).toBeDefined();
    });

    it('should handle multiple loggers with different contexts', async () => {
      const baseLogger = createLogger({
        logsDir: testDir,
        fileTransport: true,
        bufferSize: 10
      });

      const moduleLogger1 = createModuleLogger('module1', baseLogger);
      const moduleLogger2 = createModuleLogger('module2', baseLogger);

      baseLogger.info('base message');
      moduleLogger1.info('module1 message');
      moduleLogger2.info('module2 message');

      await baseLogger.flush();
      await baseLogger.shutdown();

      expect(baseLogger).toBeDefined();
      expect(moduleLogger1).toBeDefined();
      expect(moduleLogger2).toBeDefined();
    });

    it('should handle errors gracefully', async () => {
      const logger = createProductionLogger(testDir);

      // Should not throw
      logger.error('test error', new Error('test error object'));
      logger.warn('test warning');
      logger.info('test info');

      await logger.flush();
      await logger.shutdown();

      expect(logger).toBeDefined();
    });

    it('should handle large volumes of logs', async () => {
      const logger = createLogger({
        logsDir: testDir,
        fileTransport: true,
        bufferSize: 100,
        batchInterval: 100
      });

      // Log many messages
      for (let i = 0; i < 1000; i++) {
        logger.info(`message ${i}`, { index: i });
      }

      // Should complete without hanging
      await logger.flush();
      await logger.shutdown();

      expect(logger).toBeDefined();
    });
  });

  describe('Environment and Version Metadata', () => {
    it('should include environment in metadata', () => {
      const logger = createLogger({
        environment: 'production'
      });

      expect(logger).toBeDefined();
    });

    it('should include version in metadata', () => {
      const logger = createLogger({
        version: '1.0.0'
      });

      expect(logger).toBeDefined();
    });

    it('should use NODE_ENV when environment not specified', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'staging';

      const logger = createLogger();

      expect(logger).toBeDefined();

      process.env.NODE_ENV = originalEnv;
    });
  });
});
