// @ts-nocheck
/**
 * Analytics Data Collectors Tests
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BaseCollector } from '@/platform/services/analytics/collectors/base_collector.js';
import { CollectionScheduler } from '@/platform/services/analytics/collectors/collection_scheduler.js';
import { HttpCollector, WebhookHandler } from '@/platform/services/analytics/collectors/http_collector.js';
import { FileCollector, LogParser } from '@/platform/services/analytics/collectors/file_collector.js';
import { DatabaseCollector } from '@/platform/services/analytics/collectors/database_collector.js';
import { DataBuffer, BatchProcessor, BufferPool } from '@/platform/services/analytics/buffer/data_buffer.js';
import type { CollectedData, DataCollector } from '@/platform/services/analytics/types.js';

describe('Analytics Data Collectors', () => {
  describe('BaseCollector', () => {
    class TestCollector extends BaseCollector {
      readonly name = 'test';
      readonly sourceType = 'http' as const;
      private shouldError = false;

      async collect(): Promise<CollectedData[]> {
        if (this.shouldError) {
          throw new Error('Collection error');
        }
        return [
          {
            source: this.name,
            type: this.sourceType,
            timestamp: new Date().toISOString(),
            data: { test: 'data' },
          },
        ];
      }

      setShouldError(value: boolean): void {
        this.shouldError = value;
      }
    }

    it('should collect data successfully', async () => {
      const collector = new TestCollector({ logger: console });
      const data = await collector.collect();

      expect(data).toHaveLength(1);
      expect(data[0].source).toBe('test');
      expect(data[0].data).toEqual({ test: 'data' });
    });

    it('should validate data correctly', () => {
      const collector = new TestCollector({ logger: console });

      const validResult = collector.validate({ test: 'data' });
      expect(validResult.valid).toBe(true);

      const invalidResult = collector.validate(null);
      expect(invalidResult.valid).toBe(false);
      expect(invalidResult.errors).toBeDefined();
    });

    it('should track statistics', async () => {
      const collector = new TestCollector({ logger: console });
      await collector.collect();

      const stats = collector.getStats();
      expect(stats.totalCollected).toBe(1);
      expect(stats.totalValidated).toBe(1);
    });

    it('should handle collection errors', async () => {
      const collector = new TestCollector({ logger: console });
      collector.setShouldError(true);

      const data = await collector.collect();
      expect(data).toHaveLength(0);

      const stats = collector.getStats();
      expect(stats.totalErrors).toBe(1);
    });

    it('should start and stop collection', async () => {
      const collector = new TestCollector({ logger: console, interval: 100 });

      await collector.start();
      expect(collector.getStats().status).toBe('collecting');

      await collector.stop();
      expect(collector.getStats().status).toBe('idle');
    });
  });

  describe('CollectionScheduler', () => {
    let scheduler: CollectionScheduler;
    let mockCollector: DataCollector;

    beforeEach(() => {
      scheduler = new CollectionScheduler({ logger: console, maxConcurrentCollectors: 5 });
      mockCollector = {
        name: 'mock',
        interval: 1000,
        sourceType: 'http' as const,
        collect: vi.fn().mockResolvedValue([
          {
            source: 'mock',
            type: 'http',
            timestamp: new Date().toISOString(),
            data: {},
          },
        ]),
        validate: vi.fn().mockReturnValue({ valid: true }),
        getStats: vi.fn().mockReturnValue({
          totalCollected: 0,
          totalValidated: 0,
          totalErrors: 0,
          status: 'idle' as const,
        }),
        start: vi.fn().mockResolvedValue(undefined),
        stop: vi.fn().mockResolvedValue(undefined),
      };
    });

    afterEach(async () => {
      await scheduler.cleanup();
    });

    it('should register a collector', () => {
      scheduler.registerCollector(mockCollector);
      const collectors = scheduler.getCollectors();

      expect(collectors).toHaveLength(1);
      expect(collectors[0].name).toBe('mock');
    });

    it('should unregister a collector', () => {
      scheduler.registerCollector(mockCollector);
      const result = scheduler.unregisterCollector('mock');

      expect(result).toBe(true);
      expect(scheduler.getCollectors()).toHaveLength(0);
    });

    it('should start all collectors', async () => {
      scheduler.registerCollector(mockCollector);
      await scheduler.start();

      expect(mockCollector.start).toHaveBeenCalled();
    });

    it('should stop all collectors', async () => {
      scheduler.registerCollector(mockCollector);
      await scheduler.start();
      await scheduler.stop();

      expect(mockCollector.stop).toHaveBeenCalled();
    });

    it('should enable and disable collectors', () => {
      scheduler.registerCollector(mockCollector);

      expect(scheduler.disableCollector('mock')).toBe(true);
      expect(scheduler.getCollectors()[0].enabled).toBe(false);

      expect(scheduler.enableCollector('mock')).toBe(true);
      expect(scheduler.getCollectors()[0].enabled).toBe(true);
    });

    it('should trigger manual collection', async () => {
      scheduler.registerCollector(mockCollector);
      const data = await scheduler.triggerCollection('mock');

      expect(data).toHaveLength(1);
      expect(mockCollector.collect).toHaveBeenCalled();
    });

    it('should attach buffer', () => {
      const buffer = new DataBuffer(
        {
          maxSize: 1024 * 1024,
          maxItems: 1000,
          flushInterval: 5000,
          overflowStrategy: 'flush',
        },
        { logger: console }
      );

      scheduler.setBuffer(buffer);
      // No error means success
    });
  });

  describe('HttpCollector', () => {
    it('should create collector with config', () => {
      const collector = new HttpCollector(
        'test-http',
        {
          url: 'https://api.example.com/data',
          method: 'GET',
          interval: 5000,
        },
        { logger: console }
      );

      expect(collector.id).toBe('test-http');
      expect(collector.name).toBe('http');
      expect(collector.interval).toBe(5000);
    });

    it('should build headers with authentication', () => {
      const collector = new HttpCollector(
        'test-http',
        {
          url: 'https://api.example.com/data',
          auth: {
            type: 'bearer',
            credentials: { token: 'test-token' },
          },
        },
        { logger: console }
      );

      // Test header building through collect which uses _buildHeaders internally
      // This is a simplified test - in real scenario you'd need to mock fetch
      expect(collector.config.auth?.type).toBe('bearer');
    });

    it('should validate response data', () => {
      const collector = new HttpCollector(
        'test-http',
        { url: 'https://api.example.com/data' },
        { logger: console }
      );

      const validResult = collector.validate({ data: 'test' });
      expect(validResult.valid).toBe(true);

      const invalidResult = collector.validate(null);
      expect(invalidResult.valid).toBe(false);
    });
  });

  describe('WebhookHandler', () => {
    let handler: WebhookHandler;

    beforeEach(() => {
      handler = new WebhookHandler({ logger: console });
    });

    afterEach(() => {
      handler.cleanup();
    });

    it('should register webhook endpoint', () => {
      handler.registerEndpoint('test-webhook', { path: '/webhook/test' });
      const endpoints = handler.getAllEndpoints();

      expect(endpoints).toHaveLength(1);
      expect(endpoints[0].webhookId).toBe('test-webhook');
    });

    it('should unregister webhook endpoint', () => {
      handler.registerEndpoint('test-webhook');
      const result = handler.unregisterEndpoint('test-webhook');

      expect(result).toBe(true);
      expect(handler.getAllEndpoints()).toHaveLength(0);
    });

    it('should handle webhook data', async () => {
      handler.registerEndpoint('test-webhook');

      const data = await handler.handleWebhook('test-webhook', { test: 'data' });
      expect(data.source).toBe('webhook:test-webhook');
      expect(data.data).toEqual({ test: 'data' });
    });

    it('should get endpoint statistics', () => {
      handler.registerEndpoint('test-webhook');
      const stats = handler.getEndpointStats('test-webhook');

      expect(stats).toBeDefined();
      expect(stats?.receiveCount).toBe(0);
    });

    it('should get pending data', async () => {
      handler.registerEndpoint('test-webhook');
      await handler.handleWebhook('test-webhook', { test: 'data' });

      const pending = handler.getPendingData();
      expect(pending).toHaveLength(1);
    });
  });

  describe('FileCollector', () => {
    it('should create collector with config', () => {
      const collector = new FileCollector(
        'test-file',
        {
          path: '/tmp/test.log',
          encoding: 'utf-8',
          interval: 5000,
        },
        { logger: console }
      );

      expect(collector.id).toBe('test-file');
      expect(collector.name).toBe('file');
    });

    it('should validate file data', () => {
      const collector = new FileCollector(
        'test-file',
        { path: '/tmp/test.log' },
        { logger: console }
      );

      const validResult = collector.validate('log line content');
      expect(validResult.valid).toBe(true);

      const invalidResult = collector.validate('');
      expect(invalidResult.valid).toBe(false);
    });
  });

  describe('LogParser', () => {
    it('should parse JSON logs', () => {
      const lines = [
        '{"timestamp":"2024-01-01T00:00:00Z","level":"info","message":"test"}',
        '{"timestamp":"2024-01-01T00:00:01Z","level":"error","message":"error"}',
      ];

      const parsed = LogParser.parseJsonLogs(lines);
      expect(parsed).toHaveLength(2);
      expect(parsed[0].level).toBe('info');
      expect(parsed[1].level).toBe('error');
    });

    it('should parse common log format', () => {
      const lines = [
        '127.0.0.1 - - [01/Jan/2024:00:00:00 +0000] "GET /path HTTP/1.1" 200 1234',
      ];

      const parsed = LogParser.parseCommonLogFormat(lines);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].method).toBe('GET');
      expect(parsed[0].status).toBe(200);
    });

    it('should parse syslog format', () => {
      const lines = ['Jan  1 00:00:00 hostname process[123]: message'];

      const parsed = LogParser.parseSyslog(lines);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].host).toBe('hostname');
      expect(parsed[0].process).toBe('process');
    });
  });

  describe('DatabaseCollector', () => {
    it('should create collector with config', () => {
      const collector = new DatabaseCollector(
        'test-db',
        {
          connection: {
            type: 'sqlite',
            filename: '/tmp/test.db',
          },
          query: 'SELECT * FROM test',
          interval: 5000,
        },
        { logger: console }
      );

      expect(collector.id).toBe('test-db');
      expect(collector.name).toBe('database');
    });

    it('should validate query results', () => {
      const collector = new DatabaseCollector(
        'test-db',
        {
          connection: { type: 'sqlite', filename: '/tmp/test.db' },
          query: 'SELECT * FROM test',
        },
        { logger: console }
      );

      const validResult = collector.validate([{ id: 1, name: 'test' }]);
      expect(validResult.valid).toBe(true);

      const invalidResult = collector.validate('not an array');
      expect(invalidResult.valid).toBe(false);
    });

    it('should manage CDC positions', () => {
      const collector = new DatabaseCollector(
        'test-db',
        {
          connection: { type: 'sqlite', filename: '/tmp/test.db' },
          query: 'SELECT * FROM test',
        },
        { logger: console, cdc: true }
      );

      collector.setCDCEnabled(true);
      expect(collector.getCDCPositions()).toEqual([]);

      collector.resetCDCPositions();
      // No error means success
    });
  });
});

describe('Data Buffer', () => {
  describe('DataBuffer', () => {
    let buffer: DataBuffer;

    beforeEach(() => {
      buffer = new DataBuffer(
        {
          maxSize: 1024,
          maxItems: 10,
          flushInterval: 5000,
          overflowStrategy: 'flush',
        },
        { logger: console }
      );
    });

    afterEach(async () => {
      await buffer.cleanup();
    });

    it('should write data to buffer', async () => {
      const data: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { test: 'data' },
      };

      const written = await buffer.write(data);
      expect(written).toBe(1);

      const stats = buffer.getStats();
      expect(stats.currentItems).toBe(1);
    });

    it('should write multiple items', async () => {
      const items: CollectedData[] = [
        {
          source: 'test',
          type: 'http',
          timestamp: new Date().toISOString(),
          data: { test: '1' },
        },
        {
          source: 'test',
          type: 'http',
          timestamp: new Date().toISOString(),
          data: { test: '2' },
        },
      ];

      const written = await buffer.write(items);
      expect(written).toBe(2);
    });

    it('should flush buffer', async () => {
      const data: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { test: 'data' },
      };

      await buffer.write(data);
      const result = await buffer.flush();

      expect(result.written).toBe(1);
      expect(buffer.getStats().currentItems).toBe(0);
    });

    it('should call flush callbacks', async () => {
      const callback = vi.fn();
      buffer.onFlush(callback);

      const data: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { test: 'data' },
      };

      await buffer.write(data);
      await buffer.flush();

      expect(callback).toHaveBeenCalled();
    });

    it('should clear buffer', async () => {
      const data: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { test: 'data' },
      };

      await buffer.write(data);
      await buffer.clear();

      expect(buffer.getStats().currentItems).toBe(0);
    });

    it('should handle overflow', async () => {
      buffer.updateConfig({
        maxSize: 100,
        maxItems: 5,
        flushInterval: 5000,
        overflowStrategy: 'drop',
      });

      const largeData: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { x: 'a'.repeat(100) },
      };

      // Write enough to trigger overflow
      for (let i = 0; i < 10; i++) {
        await buffer.write(largeData);
      }

      const stats = buffer.getStats();
      expect(stats.overflowCount).toBeGreaterThan(0);
    });
  });

  describe('BatchProcessor', () => {
    it('should process batches', async () => {
      const processor = new BatchProcessor({
        batchSize: 3,
        batchTimeout: 1000,
        processor: vi.fn().mockResolvedValue(undefined),
        logger: console,
      });

      const data: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { test: 'data' },
      };

      await processor.add(data);
      await processor.add(data);
      await processor.add(data);

      // Wait a bit for processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(processor.getPendingSize()).toBe(0);
      await processor.cleanup();
    });

    it('should flush pending batch', async () => {
      const processor = new BatchProcessor({
        batchSize: 10,
        batchTimeout: 5000,
        processor: vi.fn().mockResolvedValue(undefined),
        logger: console,
      });

      const data: CollectedData = {
        source: 'test',
        type: 'http',
        timestamp: new Date().toISOString(),
        data: { test: 'data' },
      };

      await processor.add(data);
      await processor.flush();

      expect(processor.getPendingSize()).toBe(0);
      await processor.cleanup();
    });
  });

  describe('BufferPool', () => {
    let pool: BufferPool;

    beforeEach(() => {
      pool = new BufferPool({ logger: console });
    });

    afterEach(async () => {
      await pool.cleanup();
    });

    it('should create buffer', () => {
      const buffer = pool.getOrCreateBuffer('test', {
        maxSize: 1024,
        maxItems: 10,
        flushInterval: 5000,
        overflowStrategy: 'flush',
      });

      expect(buffer).toBeDefined();
    });

    it('should reuse existing buffer', () => {
      const buffer1 = pool.getOrCreateBuffer('test', {
        maxSize: 1024,
        maxItems: 10,
        flushInterval: 5000,
        overflowStrategy: 'flush',
      });

      const buffer2 = pool.getOrCreateBuffer('test', {
        maxSize: 2048,
        maxItems: 20,
        flushInterval: 10000,
        overflowStrategy: 'drop',
      });

      expect(buffer1).toBe(buffer2);
    });

    it('should remove buffer', async () => {
      pool.getOrCreateBuffer('test', {
        maxSize: 1024,
        maxItems: 10,
        flushInterval: 5000,
        overflowStrategy: 'flush',
      });

      const result = await pool.removeBuffer('test');
      expect(result).toBe(true);
    });

    it('should get all buffer names', () => {
      pool.getOrCreateBuffer('buffer1', {
        maxSize: 1024,
        maxItems: 10,
        flushInterval: 5000,
        overflowStrategy: 'flush',
      });

      pool.getOrCreateBuffer('buffer2', {
        maxSize: 1024,
        maxItems: 10,
        flushInterval: 5000,
        overflowStrategy: 'flush',
      });

      const names = pool.getBufferNames();
      expect(names).toHaveLength(2);
      expect(names).toContain('buffer1');
      expect(names).toContain('buffer2');
    });

    it('should get all stats', () => {
      pool.getOrCreateBuffer('test', {
        maxSize: 1024,
        maxItems: 10,
        flushInterval: 5000,
        overflowStrategy: 'flush',
      });

      const stats = pool.getAllStats();
      expect(stats.size).toBe(1);
      expect(stats.has('test')).toBe(true);
    });
  });
});
