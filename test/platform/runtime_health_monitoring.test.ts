import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildRuntimeHealthSummary } from '../../src/platform/services/monitoring/runtime_health.ts';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

function createRes() {
  let statusCode = 0;
  let payload = '';
  return {
    headersSent: false,
    setHeader() {},
    writeHead(code: number) {
      statusCode = code;
      this.headersSent = true;
    },
    end(chunk: string) {
      payload = chunk;
    },
    json() {
      return JSON.parse(payload);
    },
    get statusCode() {
      return statusCode;
    },
  };
}

function createReq(url = '/api/monitoring/health') {
  const req = new EventEmitter() as EventEmitter & {
    url: string;
    method: string;
  };
  req.url = url;
  req.method = 'GET';
  return req;
}

function createSocietyFixture() {
  const tasks = [
    {
      id: 'task-ok',
      status: 'completed',
      updatedAt: '2026-07-04T02:00:00.000Z',
    },
    {
      id: 'task-failed',
      status: 'failed',
      error: 'STACKTRACE_SECRET_TOKEN should never reach the response',
      message: 'LOG_BODY_SECRET_TOKEN task message',
      description: 'TASK_DESCRIPTION_SECRET_TOKEN task description',
      title: 'TASK_TITLE_SECRET_TOKEN',
      updatedAt: '2026-07-04T03:00:00.000Z',
      agentId: 'agent-1',
    },
  ];
  const resourceMetrics = [
    { type: 'cpu', timestamp: '2026-07-04T03:00:00.000Z', usage: 12, coreCount: 8 },
    { type: 'memory', timestamp: '2026-07-04T03:00:00.000Z', usage: 34, used: 100, total: 300 },
    { type: 'disk', timestamp: '2026-07-04T03:00:00.000Z', usage: 56, path: '/' },
    {
      type: 'network',
      timestamp: '2026-07-04T03:00:00.000Z',
      interface: 'lo0',
      latency: { avg: 4 },
    },
  ];
  const performanceMetrics = [
    {
      type: 'performance',
      endpoint: '/api/send',
      method: 'POST',
      qps: 2.5,
      requestCount: 10,
      errorCount: 1,
      latency: { avg: 42, p50: 30, p90: 55, p95: 60, p99: 70 },
    },
  ];

  return {
    society: {
      runtime: {
        org: {
          listAgents: () => [{ id: 'agent-1' }],
        },
        taskStateManager: {
          getAllTasks: () => tasks,
        },
        resourceMonitor: {
          getLatestMetrics: async (type: string) =>
            resourceMetrics.filter((metric) => metric.type === type),
        },
        performanceMetricsCollector: {
          getAllMetrics: () => performanceMetrics,
        },
      },
    },
    tasks,
    resourceMetrics,
    performanceMetrics,
  };
}

describe('M1-006 runtime health monitoring', () => {
  test('health summary aggregates runtime, messages, tasks, errors, resources, and performance', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-m1-006-'));
    try {
      await writeFile(
        path.join(tempDir, 'prd-performance-report.json'),
        JSON.stringify({
          schemaVersion: 'prd-performance-report/v1',
          benchmark: 'message-bus-prd-acceptance',
          passed: true,
          thresholds: {
            maxAverageLatencyMs: 100,
            minThroughputMessagesPerSecond: 100,
          },
          metrics: {
            latency: { averageMs: 12, passed: true },
            throughput: { messagesPerSecond: 150, passed: true },
            concurrency: { agentCount: 50, passed: true },
          },
          failures: [],
        }),
        'utf8'
      );
      const fixture = createSocietyFixture();
      const messagesByTaskId = new Map([
        ['task-ok', [{ id: 'm1' }, { id: 'm2' }]],
        ['task-failed', [{ id: 'm3' }]],
      ]);
      const summary = await buildRuntimeHealthSummary({
        society: fixture.society,
        recentErrors: [
          {
            errorType: 'llm',
            agentId: 'agent-1',
            message: 'LOG_BODY_SECRET_TOKEN'.repeat(30),
            errorMessage: 'STACKTRACE_SECRET_TOKEN from provider',
            error: 'RUNTIME_ERROR_SECRET_TOKEN',
            timestamp: '2026-07-04T03:10:00.000Z',
          },
        ],
        recentRetries: [
          {
            agentId: 'agent-1',
            attempt: 1,
            maxRetries: 3,
            errorMessage: 'RETRY_SECRET_TOKEN timeout body',
          },
        ],
        resourceMetrics: fixture.resourceMetrics,
        performanceMetrics: fixture.performanceMetrics,
        messagesByTaskId,
        cwd: tempDir,
      });

      expect(summary).toMatchObject({
        ok: true,
        status: 'degraded',
        runtime: { available: true, agentCount: 3 },
        messages: { total: 3, observed: 3, throughputPerSecond: 2.5, averageLatencyMs: 42 },
        tasks: { total: 2, completed: 1, failed: 1, successRate: 50 },
        errors: { total: 2 },
        resources: {
          status: 'available',
          cpu: { usage: 12, cores: 8 },
          memory: { usage: 34 },
          disk: { usage: 56 },
          network: { latencyMs: 4 },
        },
        performance: {
          status: 'available',
          totalRequests: 10,
          errorCount: 1,
          errorRate: 10,
        },
        baseline: {
          status: 'available',
          report: { benchmark: 'message-bus-prd-acceptance', passed: true },
        },
      });
      const serialized = JSON.stringify(summary);
      for (const secret of [
        'LOG_BODY_SECRET_TOKEN',
        'STACKTRACE_SECRET_TOKEN',
        'RUNTIME_ERROR_SECRET_TOKEN',
        'RETRY_SECRET_TOKEN',
        'TASK_DESCRIPTION_SECRET_TOKEN',
        'TASK_TITLE_SECRET_TOKEN',
      ]) {
        expect(serialized).not.toContain(secret);
      }
      expect(summary.errors.recent.map((item: any) => item.summary)).toContain(
        'Runtime error reported'
      );
      expect(summary.errors.recent.map((item: any) => item.summary)).toContain('Task failed');
      expect(summary.errors.recent.map((item: any) => item.summary)).toContain(
        'Message retry failed'
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('health endpoint returns explicit missing states instead of synthetic metrics', async () => {
    const fixture = createSocietyFixture();
    const server = new HTTPServer({ society: fixture.society });
    const res = createRes();

    await (server as any)._handleGetRuntimeHealth(createReq(), res);

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('degraded');
    expect(body.resources.status).toBe('available');
    expect(body.performance.status).toBe('available');
    expect(body.baseline.status).toMatch(/missing|unavailable|available/);
    expect(body.errors.recent[0]).not.toHaveProperty('payload');
    const serialized = JSON.stringify(body);
    for (const secret of [
      'LOG_BODY_SECRET_TOKEN',
      'STACKTRACE_SECRET_TOKEN',
      'TASK_DESCRIPTION_SECRET_TOKEN',
      'TASK_TITLE_SECRET_TOKEN',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  test('summary reports unavailable runtime and missing samples clearly', async () => {
    const summary = await buildRuntimeHealthSummary({
      society: null,
      cwd: '/path/that/does/not/exist',
    });

    expect(summary.status).toBe('unavailable');
    expect(summary.runtime.available).toBe(false);
    expect(summary.resources.status).toBe('missing');
    expect(summary.performance.status).toBe('missing');
    expect(summary.baseline.status).toBe('missing');
    expect(summary.baseline.message).toContain('未找到');
  });
});
