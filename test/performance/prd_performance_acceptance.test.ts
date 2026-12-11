import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { formatPrdPerformanceReport, runPrdMessageBenchmark } from '../bench/message_bench.ts';

describe('PRD NFR-001/NFR-002/NFR-003 性能验收', () => {
  test('message bus benchmark emits fixed report schema and passes PRD thresholds', async () => {
    const report = await runPrdMessageBenchmark();

    expect(report.schemaVersion).toBe('prd-performance-report/v1');
    expect(report.benchmark).toBe('message-bus-prd-acceptance');
    expect(report.thresholds.maxAverageLatencyMs).toBe(100);
    expect(report.thresholds.minThroughputMessagesPerSecond).toBe(100);
    expect(report.thresholds.minConcurrentAgents).toBe(50);

    expect(report.metrics.latency.messageCount).toBeGreaterThan(0);
    expect(report.metrics.latency.averageMs).toBeLessThan(100);
    expect(report.metrics.latency.passed).toBe(true);

    expect(report.metrics.throughput.messageCount).toBeGreaterThan(0);
    expect(report.metrics.throughput.messagesPerSecond).toBeGreaterThanOrEqual(100);
    expect(report.metrics.throughput.passed).toBe(true);

    expect(report.metrics.concurrency.agentCount).toBeGreaterThanOrEqual(50);
    expect(report.metrics.concurrency.successfulMessages).toBe(
      report.metrics.concurrency.totalMessages
    );
    expect(report.metrics.concurrency.successRate).toBe(1);
    expect(report.metrics.concurrency.passed).toBe(true);

    expect(report.passed).toBe(true);
    expect(report.failures).toEqual([]);
  });

  test('benchmark reports failed metrics when thresholds are not met', async () => {
    const report = await runPrdMessageBenchmark({
      thresholds: {
        minThroughputMessagesPerSecond: Number.MAX_SAFE_INTEGER,
      },
    });

    expect(report.passed).toBe(false);
    expect(report.metrics.throughput.passed).toBe(false);
    expect(report.failures.some((failure) => failure.startsWith('throughput.'))).toBe(true);
  });

  test('markdown and json report artifacts keep the documented shape', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'prd-performance-'));
    try {
      const report = await runPrdMessageBenchmark();
      const markdown = formatPrdPerformanceReport(report);
      const reportPath = path.join(tempDir, 'prd-performance-report.json');

      await writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
      const persisted = JSON.parse(await readFile(reportPath, 'utf8'));

      expect(markdown).toContain('# PRD Performance Report');
      expect(markdown).toContain('| latency.averageMs |');
      expect(markdown).toContain('| throughput.messagesPerSecond |');
      expect(markdown).toContain('| concurrency.agentCount |');
      expect(persisted.schemaVersion).toBe('prd-performance-report/v1');
      expect(Object.keys(persisted.metrics)).toEqual(['latency', 'throughput', 'concurrency']);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
