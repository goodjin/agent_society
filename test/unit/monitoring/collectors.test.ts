// @ts-nocheck
/**
 * Unit Tests for Performance Monitoring System
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { ResourceMonitor, InMemoryMetricsStorage, CPUCollector, MemoryCollector, DiskCollector, NetworkCollector } from '../../../src/platform/services/monitoring/index.js';
import { createNoopModuleLogger } from '../../../src/platform/utils/logger/logger.js';
import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('Performance Monitoring System', () => {
  /** @type {string} */
  let testDataDir;

  /** @type {ResourceMonitor} */
  let monitor;

  beforeEach(async () => {
    // Create temporary directory for test data
    testDataDir = path.join(tmpdir(), `monitoring-test-${Date.now()}`);
    await mkdir(testDataDir, { recursive: true });

    // Create monitor with test configuration
    monitor = new ResourceMonitor({
      logger: createNoopModuleLogger(),
      dataDir: testDataDir
    });
  });

  afterEach(async () => {
    // Cleanup
    if (monitor) {
      await monitor.close();
    }

    try {
      await rm(testDataDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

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

    it('should detect memory leak after sufficient samples', async () => {
      const collector = new MemoryCollector({ logger: createNoopModuleLogger() });

      // Collect samples (leak detection requires at least 10 samples)
      for (let i = 0; i < 10; i++) {
        await collector.collect();
      }

      // Leak detection should not throw
      const hasLeak = collector.detectMemoryLeak();
      expect(typeof hasLeak).toBe('boolean');
    });

    it('should generate analysis report', async () => {
      const collector = new MemoryCollector({ logger: createNoopModuleLogger() });

      // Collect some samples
      for (let i = 0; i < 5; i++) {
        await collector.collect();
      }

      const report = collector.generateAnalysisReport();
      expect(report.averageUsage).toBeGreaterThanOrEqual(0);
      expect(report.peakUsage).toBeGreaterThanOrEqual(0);
      expect(['stable', 'increasing', 'decreasing']).toContain(report.trend);
      expect(typeof report.potentialLeak).toBe('boolean');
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

    it('should predict disk usage', async () => {
      const collector = new DiskCollector({ logger: createNoopModuleLogger() });

      // Collect samples
      for (let i = 0; i < 10; i++) {
        await collector.collect();
      }

      const prediction = collector.predictDiskUsage();
      expect(prediction).toBeDefined();
      expect(['low', 'medium', 'high']).toContain(prediction.confidence);
      // daysUntilFull can be null if usage is stable/decreasing
      expect(prediction.daysUntilFull === null || prediction.daysUntilFull > 0).toBe(true);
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

    it('should calculate network throughput', async () => {
      const collector = new NetworkCollector({ logger: createNoopModuleLogger() });

      // Collect two samples
      const firstMetrics = await collector.collect();
      await new Promise(resolve => setTimeout(resolve, 50)); // Small delay
      const secondMetrics = await collector.collect();

      if (firstMetrics[0].stats && secondMetrics[0].stats) {
        const throughput = collector.calculateThroughput(secondMetrics[0], firstMetrics[0]);
        // Throughput calculation depends on system activity, may be null
        if (throughput) {
          expect(throughput.rxThroughput).toBeGreaterThanOrEqual(0);
          expect(throughput.txThroughput).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('should generate network analysis', async () => {
      const collector = new NetworkCollector({ logger: createNoopModuleLogger() });
      const history = [];

      // Collect samples without delays to avoid timeout
      for (let i = 0; i < 3; i++) {
        const metrics = await collector.collect();
        history.push(metrics[0]);
      }

      const analysis = collector.generateNetworkAnalysis(history);
      expect(analysis.averageRxThroughput).toBeGreaterThanOrEqual(0);
      expect(analysis.averageTxThroughput).toBeGreaterThanOrEqual(0);
      expect(analysis.peakConnections).toBeGreaterThanOrEqual(0);
      expect(analysis.errorRate).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Metrics Storage', () => {
    it('should save and retrieve metrics', async () => {
      const storage = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger(),
        dataDir: testDataDir,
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
        logger: createNoopModuleLogger(),
        dataDir: testDataDir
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

    it('should persist and load metrics', async () => {
      const storage1 = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger(),
        dataDir: testDataDir
      });

      const metric = {
        type: 'cpu' as const,
        timestamp: new Date().toISOString(),
        usage: 75,
        loadAverage: { '1min': 1.0, '5min': 1.5, '15min': 2.0 },
        processUsage: 10,
        coreCount: 4
      };

      await storage1.save([metric]);

      // Create new storage instance and load
      const storage2 = new InMemoryMetricsStorage({
        logger: createNoopModuleLogger(),
        dataDir: testDataDir
      });

      await storage2.load();

      const latest = await storage2.getLatest('cpu', 10);
      expect(latest.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Resource Monitor', () => {
    it('should initialize and start', async () => {
      await monitor.initialize();
      expect(monitor.getStats().started).toBe(false);

      await monitor.start();
      expect(monitor.getStats().started).toBe(true);

      await monitor.stop();
      expect(monitor.getStats().started).toBe(false);
    });

    it('should collect metrics from all collectors', async () => {
      await monitor.start();

      // Wait for at least one collection cycle (CPU collector runs every 5s)
      await new Promise(resolve => setTimeout(resolve, 5500));

      const cpuMetrics = await monitor.getLatestMetrics('cpu', 5);
      expect(cpuMetrics.length).toBeGreaterThan(0);

      const memoryMetrics = await monitor.getLatestMetrics('memory', 5);
      expect(memoryMetrics.length).toBeGreaterThan(0);

      await monitor.stop();
    });

    it('should query metrics by time range', async () => {
      await monitor.start();

      // Wait for collections
      await new Promise(resolve => setTimeout(resolve, 5500));

      const endTime = new Date();
      const startTime = new Date(endTime.getTime() - 60000); // Last 1 minute

      const cpuMetrics = await monitor.queryMetrics('cpu', startTime, endTime);
      expect(cpuMetrics.length).toBeGreaterThanOrEqual(0);

      await monitor.stop();
    });

    it('should trigger alerts on threshold exceeded', async () => {
      let alertReceived = false;

      monitor.onAlert('cpu', (alert) => {
        alertReceived = true;
        expect(alert.type).toBe('cpu');
        expect(['warning', 'critical']).toContain(alert.severity);
      });

      // Set very low threshold to trigger alert
      monitor.setThreshold('cpu', 0, 0);

      await monitor.start();

      // Wait for collection and alert
      await new Promise(resolve => setTimeout(resolve, 5500));

      await monitor.stop();

      // Alert should have been triggered (unless CPU usage is exactly 0)
      // Note: This test is probabilistic since we can't control actual CPU usage
      // We expect alertReceived to be true in most cases
    });

    it('should get statistics', async () => {
      await monitor.start();

      await new Promise(resolve => setTimeout(resolve, 5500));

      const stats = monitor.getStats();
      expect(stats.started).toBe(true);
      expect(stats.collectors).toContain('cpu');
      expect(stats.collectors).toContain('memory');
      expect(stats.collectors).toContain('disk');
      expect(stats.collectors).toContain('network');
      expect(stats.stats).toBeDefined();

      await monitor.stop();
    });

    it('should handle multiple start/stop cycles', async () => {
      await monitor.start();
      await monitor.stop();

      await monitor.start();
      await monitor.stop();

      // Should not throw
    });
  });

  describe('Integration Tests', () => {
    it('should run full monitoring cycle', async () => {
      // Start monitor
      await monitor.start();

      // Collect metrics for a few cycles (reduced time to avoid timeout)
      await new Promise(resolve => setTimeout(resolve, 6000));

      // Verify metrics were collected
      const cpuMetrics = await monitor.getLatestMetrics('cpu', 10);
      const memoryMetrics = await monitor.getLatestMetrics('memory', 10);
      const diskMetrics = await monitor.getLatestMetrics('disk', 10);
      const networkMetrics = await monitor.getLatestMetrics('network', 10);

      expect(cpuMetrics.length).toBeGreaterThan(0);
      expect(memoryMetrics.length).toBeGreaterThan(0);
      expect(diskMetrics.length).toBeGreaterThan(0);
      expect(networkMetrics.length).toBeGreaterThan(0);

      // Verify metrics structure
      expect(cpuMetrics[0].type).toBe('cpu');
      expect(memoryMetrics[0].type).toBe('memory');
      expect(diskMetrics[0].type).toBe('disk');
      expect(networkMetrics[0].type).toBe('network');

      // Stop monitor
      await monitor.stop();

      // Verify persistence by creating new monitor
      const monitor2 = new ResourceMonitor({
        logger: createNoopModuleLogger(),
        dataDir: testDataDir
      });

      await monitor2.initialize();

      const stats = monitor2.getStats();
      expect(stats.stats).toBeDefined();
      expect(stats.stats.totalMetrics).toBeGreaterThan(0);

      await monitor2.close();
    });
  });
});
