// @ts-nocheck
/**
 * Simplified Unit Tests for Performance Monitoring System
 */

import { describe, it, expect } from 'bun:test';
import { CPUCollector, MemoryCollector, DiskCollector, NetworkCollector, InMemoryMetricsStorage } from '../../../src/platform/services/monitoring/index.js';
import { createNoopModuleLogger } from '../../../src/platform/utils/logger/logger.js';

describe('Performance Monitoring System - Basic Tests', () => {
  describe('CPU Collector', () => {
    it('should collect CPU metrics', async () => {
      const collector = new CPUCollector({ logger: createNoopModuleLogger() });
      const metrics = await collector.collect();

      expect(metrics).toHaveLength(1);
      expect(metrics[0].type).toBe('cpu');
      expect(metrics[0].timestamp).toBeDefined();
      expect(metrics[0].usage).toBeGreaterThanOrEqual(0);
      expect(metrics[0].usage).toBeLessThanOrEqual(100);
      expect(metrics[0].loadAverage).toBeDefined();
      expect(metrics[0].loadAverage['1min']).toBeGreaterThanOrEqual(0);
      expect(metrics[0].loadAverage['5min']).toBeGreaterThanOrEqual(0);
      expect(metrics[0].loadAverage['15min']).toBeGreaterThanOrEqual(0);
      expect(metrics[0].processUsage).toBeGreaterThanOrEqual(0);
      expect(metrics[0].coreCount).toBeGreaterThan(0);
    });

    it('should have correct interval', () => {
      const collector = new CPUCollector({ logger: createNoopModuleLogger() });
      expect(collector.interval).toBe(5000); // 5 seconds
    });

    it('should have correct name', () => {
      const collector = new CPUCollector({ logger: createNoopModuleLogger() });
      expect(collector.name).toBe('cpu');
    });
  });

  describe('Memory Collector', () => {
    it('should collect memory metrics', async () => {
      const collector = new MemoryCollector({ logger: createNoopModuleLogger() });
      const metrics = await collector.collect();

      expect(metrics).toHaveLength(1);
      expect(metrics[0].type).toBe('memory');
      expect(metrics[0].timestamp).toBeDefined();
      expect(metrics[0].total).toBeGreaterThan(0);
      expect(metrics[0].used).toBeGreaterThanOrEqual(0);
      expect(metrics[0].free).toBeGreaterThanOrEqual(0);
      expect(metrics[0].usage).toBeGreaterThanOrEqual(0);
      expect(metrics[0].usage).toBeLessThanOrEqual(100);
      expect(metrics[0].heap).toBeDefined();
      expect(metrics[0].heap!.total).toBeGreaterThanOrEqual(0);
      expect(metrics[0].heap!.used).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Disk Collector', () => {
    it('should collect disk metrics', async () => {
      const collector = new DiskCollector({ logger: createNoopModuleLogger() });
      const metrics = await collector.collect();

      expect(metrics).toHaveLength(1);
      expect(metrics[0].type).toBe('disk');
      expect(metrics[0].timestamp).toBeDefined();
      expect(metrics[0].path).toBeDefined();
      expect(metrics[0].total).toBeGreaterThanOrEqual(0);
      expect(metrics[0].used).toBeGreaterThanOrEqual(0);
      expect(metrics[0].free).toBeGreaterThanOrEqual(0);
      expect(metrics[0].usage).toBeGreaterThanOrEqual(0);
      expect(metrics[0].usage).toBeLessThanOrEqual(100);
    });

    it('should check disk alerts', async () => {
      const collector = new DiskCollector({ logger: createNoopModuleLogger() });
      await collector.collect();

      const alert = collector.checkDiskAlert(80, 90);
      expect(alert).toHaveProperty('alert');
      expect(alert).toHaveProperty('severity');
      expect(alert).toHaveProperty('message');
      expect(typeof alert.alert).toBe('boolean');
    });
  });

  describe('Network Collector', () => {
    it('should collect network metrics', async () => {
      const collector = new NetworkCollector({ logger: createNoopModuleLogger() });
      const metrics = await collector.collect();

      expect(metrics).toHaveLength(1);
      expect(metrics[0].type).toBe('network');
      expect(metrics[0].timestamp).toBeDefined();
      expect(metrics[0].interface).toBeDefined();
    });
  });

  describe('Metrics Storage', () => {
    it('should save and retrieve metrics', async () => {
      const storage = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger(),
        maxHistorySize: 100
      });

      const cpuMetric = {
        type: 'cpu',
        timestamp: new Date().toISOString(),
        usage: 50,
        loadAverage: { '1min': 1.0, '5min': 1.5, '15min': 2.0 },
        processUsage: 10,
        coreCount: 4
      };

      await storage.save([cpuMetric]);

      const latest = await storage.getLatest('cpu', 10);
      expect(latest).toHaveLength(1);
      expect(latest[0].usage).toBe(50);
    });

    it('should query metrics by time range', async () => {
      const storage = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger()
      });

      const now = new Date();
      const metric1 = {
        type: 'cpu' as const,
        timestamp: new Date(now.getTime() - 5000).toISOString(),
        usage: 40,
        loadAverage: { '1min': 1.0, '5min': 1.5, '15min': 2.0 },
        processUsage: 10,
        coreCount: 4
      };

      const metric2 = {
        type: 'cpu' as const,
        timestamp: now.toISOString(),
        usage: 50,
        loadAverage: { '1min': 1.0, '5min': 1.5, '15min': 2.0 },
        processUsage: 10,
        coreCount: 4
      };

      await storage.save([metric1, metric2]);

      const startTime = new Date(now.getTime() - 10000);
      const endTime = now;
      const results = await storage.query('cpu', startTime, endTime);

      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it('should enforce max size limit', async () => {
      const storage = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger(),
        maxHistorySize: 5
      });

      // Save 10 metrics
      for (let i = 0; i < 10; i++) {
        const metric = {
          type: 'cpu' as const,
          timestamp: new Date().toISOString(),
          usage: i * 10,
          loadAverage: { '1min': 1.0, '5min': 1.5, '15min': 2.0 },
          processUsage: 10,
          coreCount: 4
        };
        await storage.save([metric]);
      }

      const latest = await storage.getLatest('cpu', 100);
      expect(latest.length).toBe(5);
    });

    it('should get storage statistics', () => {
      const storage = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger()
      });

      const stats = storage.getStats();
      expect(stats).toHaveProperty('totalMetrics');
      expect(stats).toHaveProperty('metricsByType');
      expect(typeof stats.totalMetrics).toBe('number');
      expect(typeof stats.metricsByType).toBe('object');
    });
  });
});
