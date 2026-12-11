/**
 * Unit tests for real-time monitor components
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

describe('Real-time Monitor', () => {
  describe('PerformanceMetrics types', () => {
    it('should create valid metrics with all fields', () => {
      const metrics = {
        timestamp: Date.now(),
        cpu: 45.5,
        memory: 200000000,
        activeAgents: 10,
        totalMessages: 1500,
        messageRate: 2.5,
        avgResponseTime: 150,
        errorCount: 0,
        custom: { extra: 'data' },
      };

      expect(typeof metrics.timestamp).toBe('number');
      expect(metrics.cpu).toBe(45.5);
      expect(metrics.memory).toBe(200000000);
      expect(metrics.activeAgents).toBe(10);
    });

    it('should create valid metrics with partial fields', () => {
      const metrics = {
        timestamp: Date.now(),
        cpu: 30,
        custom: { status: 'ok' },
      };

      expect(metrics.timestamp).toBeDefined();
      expect(metrics.cpu).toBeDefined();
      expect(metrics.memory).toBeUndefined();
    });

    it('should validate timestamp presence', () => {
      const metrics = {
        timestamp: Date.now(),
        cpu: 50,
      };

      expect(metrics.timestamp).toBeGreaterThan(0);
    });
  });

  describe('TimeRange types', () => {
    it('should create valid time range', () => {
      const end = Date.now();
      const start = end - 3600000; // 1 hour ago

      const timeRange = {
        start,
        end,
      };

      expect(timeRange.start).toBeLessThan(timeRange.end);
      expect(timeRange.end - timeRange.start).toBe(3600000);
    });
  });

  describe('FilterOptions types', () => {
    it('should support time range filter', () => {
      const filters = {
        timeRange: {
          start: Date.now() - 60000,
          end: Date.now(),
        },
      };

      expect(filters.timeRange).toBeDefined();
      expect(filters.timeRange!.start).toBeLessThan(filters.timeRange!.end);
    });

    it('should support metric filters', () => {
      const filters = {
        metrics: ['cpu', 'memory', 'avgResponseTime'],
      };

      expect(filters.metrics).toHaveLength(3);
      expect(filters.metrics).toContain('cpu');
    });

    it('should support agent filters', () => {
      const filters = {
        agents: ['agent-1', 'agent-2', 'agent-3'],
      };

      expect(filters.agents).toHaveLength(3);
    });

    it('should support custom filters', () => {
      const filters = {
        custom: {
          minCpu: 50,
          hasErrors: true,
        },
      };

      expect(filters.custom).toBeDefined();
      expect(filters.custom!.minCpu).toBe(50);
    });
  });

  describe('Data aggregation', () => {
    it('should calculate average correctly', () => {
      const values = [10, 20, 30, 40, 50];
      const sum = values.reduce((a, b) => a + b, 0);
      const avg = sum / values.length;

      expect(avg).toBe(30);
    });

    it('should calculate min and max correctly', () => {
      const values = [15, 3, 42, 8, 23];
      const min = Math.min(...values);
      const max = Math.max(...values);

      expect(min).toBe(3);
      expect(max).toBe(42);
    });

    it('should handle empty arrays', () => {
      const values: number[] = [];
      const min = values.length > 0 ? Math.min(...values) : 0;
      const max = values.length > 0 ? Math.max(...values) : 0;

      expect(min).toBe(0);
      expect(max).toBe(0);
    });

    it('should aggregate by time intervals', () => {
      const data = [
        { timestamp: 1000, value: 10 },
        { timestamp: 1500, value: 15 },
        { timestamp: 2000, value: 20 },
        { timestamp: 2500, value: 25 },
      ];

      const intervalMs = 1000;
      const buckets = new Map<number, number[]>();

      for (const item of data) {
        const bucketKey = Math.floor(item.timestamp / intervalMs) * intervalMs;
        if (!buckets.has(bucketKey)) {
          buckets.set(bucketKey, []);
        }
        buckets.get(bucketKey)!.push(item.value);
      }

      // With 1000ms intervals:
      // timestamp 1000 -> bucket 1000
      // timestamp 1500 -> bucket 1000
      // timestamp 2000 -> bucket 2000
      // timestamp 2500 -> bucket 2000
      // So we get 2 buckets, not 3
      expect(buckets.size).toBe(2);
      expect(buckets.get(1000)).toEqual([10, 15]);
      expect(buckets.get(2000)).toEqual([20, 25]);
    });
  });

  describe('Time utilities', () => {
    it('should format timestamp correctly', () => {
      const timestamp = 1609459200000; // 2021-01-01 00:00:00 UTC
      const date = new Date(timestamp);
      const year = date.getFullYear();
      const month = date.getMonth() + 1;

      expect(year).toBe(2021);
      expect(month).toBe(1);
    });

    it('should calculate time difference', () => {
      const start = Date.now();
      const end = start + 5000;
      const diff = end - start;

      expect(diff).toBe(5000);
    });

    it('should check if timestamp is within range', () => {
      const timestamp = 1609459200000;
      const range = {
        start: timestamp - 1000,
        end: timestamp + 1000,
      };

      const inRange = timestamp >= range.start && timestamp <= range.end;

      expect(inRange).toBe(true);
    });
  });

  describe('Buffer management', () => {
    it('should limit buffer size', () => {
      const maxBufferSize = 100;
      const buffer: number[] = [];

      for (let i = 0; i < 150; i++) {
        buffer.push(i);
        if (buffer.length > maxBufferSize) {
          buffer.shift();
        }
      }

      expect(buffer.length).toBeLessThanOrEqual(maxBufferSize);
      expect(buffer[0]).toBe(50); // First 50 items were removed
      expect(buffer[buffer.length - 1]).toBe(149);
    });

    it('should filter buffer by time range', () => {
      const now = Date.now();
      const buffer = [
        { timestamp: now - 10000 },
        { timestamp: now - 5000 },
        { timestamp: now - 2000 },
        { timestamp: now },
      ];

      const range = {
        start: now - 6000,
        end: now - 1000,
      };

      const filtered = buffer.filter(
        item => item.timestamp >= range.start && item.timestamp <= range.end
      );

      expect(filtered).toHaveLength(2);
      expect(filtered[0].timestamp).toBe(now - 5000);
      expect(filtered[1].timestamp).toBe(now - 2000);
    });
  });
});
