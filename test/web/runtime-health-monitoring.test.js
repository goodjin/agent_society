import { afterEach, describe, expect, test } from 'bun:test';
import {
  buildMonitoringViewState,
  fetchRuntimeHealthSummary,
  formatMetricValue,
  isHealthDegraded,
} from '../../web/modern/src/hooks/useMetrics.ts';

const originalFetch = globalThis.fetch;

const createSummary = (overrides = {}) => ({
  ok: true,
  generatedAt: '2026-07-04T03:00:00.000Z',
  status: 'healthy',
  runtime: {
    available: true,
    started: true,
    agentCount: 3,
    llmStatus: 'connected',
  },
  messages: {
    total: 10,
    observed: 10,
    throughputPerSecond: 2,
    averageLatencyMs: 42,
    errorRate: 0,
  },
  tasks: {
    total: 4,
    active: 1,
    completed: 3,
    failed: 0,
    successRate: 100,
    recentFailures: [],
  },
  errors: {
    total: 0,
    recent: [],
  },
  resources: {
    status: 'available',
    sampledAt: '2026-07-04T03:00:00.000Z',
    cpu: { usage: 10, cores: 8 },
    memory: { usage: 20, used: 1, total: 5 },
    disk: { usage: 30, path: '/' },
    network: { interface: 'lo0', connections: null, latencyMs: 4 },
  },
  performance: {
    status: 'available',
    totalRequests: 10,
    errorCount: 0,
    errorRate: 0,
    throughputPerSecond: 2,
    averageLatencyMs: 42,
    endpoints: [],
  },
  baseline: {
    status: 'missing',
    source: null,
    message: '未找到最近 test:perf 持久化报告',
    report: null,
  },
  ...overrides,
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('M1-006 runtime health monitoring web behavior', () => {
  test('view state distinguishes loading, error, unavailable, degraded, and healthy', () => {
    expect(buildMonitoringViewState(true, null, undefined)).toBe('loading');
    expect(buildMonitoringViewState(false, new Error('down'), undefined)).toBe('error');
    expect(buildMonitoringViewState(false, null, undefined)).toBe('empty');
    expect(buildMonitoringViewState(false, null, createSummary({ status: 'unavailable' }))).toBe(
      'unavailable'
    );
    expect(
      buildMonitoringViewState(
        false,
        null,
        createSummary({ resources: { ...createSummary().resources, status: 'missing' } })
      )
    ).toBe('degraded');
    expect(buildMonitoringViewState(false, null, createSummary())).toBe('healthy');
  });

  test('format helper shows explicit missing values instead of zero-like fake health', () => {
    expect(formatMetricValue(null, 'ms')).toBe('缺失');
    expect(formatMetricValue(undefined, '%')).toBe('缺失');
    expect(formatMetricValue(12.345, 'ms')).toBe('12.35ms');
  });

  test('health degraded helper follows runtime health status', () => {
    expect(isHealthDegraded(null)).toBe(true);
    expect(isHealthDegraded(createSummary())).toBe(false);
    expect(isHealthDegraded(createSummary({ status: 'degraded' }))).toBe(true);
  });

  test('runtime health fetcher calls the live API and returns response JSON', async () => {
    const summary = createSummary({
      status: 'degraded',
      errors: {
        total: 1,
        recent: [
          {
            id: 'event-1',
            level: 'error',
            source: 'runtime',
            timestamp: '2026-07-04T03:00:00.000Z',
            summary: 'Runtime error reported',
          },
        ],
      },
    });
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      return {
        ok: true,
        json: async () => summary,
      };
    };

    await expect(fetchRuntimeHealthSummary()).resolves.toEqual(summary);
    expect(calls).toEqual(['/api/monitoring/health']);
  });

  test('runtime health fetcher surfaces HTTP failures', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    });

    await expect(fetchRuntimeHealthSummary()).rejects.toThrow(
      'Failed to fetch runtime health: 503'
    );
  });
});
