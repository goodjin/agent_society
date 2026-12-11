import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const PERF_REPORT_CANDIDATES = [
  'prd-performance-report.json',
  'performance-report.json',
  path.join('reports', 'prd-performance-report.json'),
  path.join('reports', 'performance-report.json'),
  path.join('docs', 'features', 'prd-performance-report.json'),
];

function toFiniteNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function percent(value: number, total: number): number {
  if (!total) {
    return 0;
  }
  return Math.round((10000 * value) / total) / 100;
}

function normalizeTime(value: unknown): string {
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

function normalizeLevel(value: unknown): 'error' | 'warning' | 'info' {
  const raw = String(value || '').toLowerCase();
  if (raw === 'error' || raw === 'critical' || raw === 'fatal') {
    return 'error';
  }
  if (raw === 'warn' || raw === 'warning') {
    return 'warning';
  }
  return 'info';
}

function latestByTime<T extends { timestamp?: string; time?: string; createdAt?: string }>(
  items: T[],
  limit: number
): T[] {
  return [...items]
    .sort((a, b) => {
      const tb = new Date(b.timestamp || b.time || b.createdAt || 0).getTime();
      const ta = new Date(a.timestamp || a.time || a.createdAt || 0).getTime();
      return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
    })
    .slice(0, limit);
}

function isTaskFailed(task: any): boolean {
  const status = String(task?.status || '').toLowerCase();
  return status === 'failed' || status === 'timeout' || status === 'cancelled';
}

function isTaskCompleted(task: any): boolean {
  return String(task?.status || '').toLowerCase() === 'completed';
}

function isTaskActive(task: any): boolean {
  const status = String(task?.status || '').toLowerCase();
  return ['pending', 'queued', 'in_progress', 'running', 'paused'].includes(status);
}

function safeIdentifier(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  if (/^[a-zA-Z0-9_.:-]{1,96}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function safeOptionalIdentifier(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^[a-zA-Z0-9_.:-]{1,96}$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function summarizeTaskStatus(task: any): string {
  const status = String(task?.status || '').toLowerCase();
  if (status === 'timeout') {
    return 'Task timed out';
  }
  if (status === 'cancelled') {
    return 'Task cancelled';
  }
  return 'Task failed';
}

function classifyEventSource(event: any): string {
  const type = String(event?.errorType || event?.source || '').toLowerCase();
  if (type.includes('llm')) {
    return 'llm';
  }
  if (type.includes('message')) {
    return 'message';
  }
  if (type.includes('task')) {
    return 'task';
  }
  return 'runtime';
}

function summarizeTask(task: any, index: number) {
  const taskId = safeIdentifier(task?.id || task?.taskId, `task-${index}`);
  return {
    id: taskId,
    status: String(task?.status || 'unknown'),
    source: 'task',
    taskId,
    agentId: safeOptionalIdentifier(task?.agentId || task?.assignedTo),
    timestamp: normalizeTime(task?.updatedAt || task?.completedAt || task?.createdAt),
    summary: summarizeTaskStatus(task),
  };
}

function summarizeEvent(event: any, index: number) {
  return {
    id: safeIdentifier(event?.id, `event-${index}`),
    level: normalizeLevel(event?.level || event?.severity || event?.errorType),
    source: classifyEventSource(event),
    agentId: safeOptionalIdentifier(event?.agentId),
    messageId: safeOptionalIdentifier(event?.messageId),
    taskId: safeOptionalIdentifier(event?.taskId),
    timestamp: normalizeTime(event?.timestamp || event?.time),
    summary: 'Runtime error reported',
  };
}

function getLatestMetric(metrics: any[], type: string) {
  return (
    latestByTime(
      metrics.filter((metric) => metric?.type === type),
      1
    )[0] || null
  );
}

function summarizeResources(metrics: any[]) {
  const cpu = getLatestMetric(metrics, 'cpu');
  const memory = getLatestMetric(metrics, 'memory');
  const disk = getLatestMetric(metrics, 'disk');
  const network = getLatestMetric(metrics, 'network');
  const sampledAt = latestByTime(metrics, 1)[0]?.timestamp || null;

  return {
    status: metrics.length > 0 ? 'available' : 'missing',
    sampledAt,
    cpu: {
      usage: cpu ? toFiniteNumber(cpu.usage) : null,
      cores: cpu ? toFiniteNumber(cpu.coreCount ?? cpu.cores?.length) : null,
    },
    memory: {
      usage: memory ? toFiniteNumber(memory.usage) : null,
      used: memory ? toFiniteNumber(memory.used) : null,
      total: memory ? toFiniteNumber(memory.total) : null,
    },
    disk: {
      usage: disk ? toFiniteNumber(disk.usage) : null,
      path: disk?.path || null,
    },
    network: {
      interface: network?.interface || null,
      connections: network?.connections || null,
      latencyMs: network?.latency?.avg ?? null,
    },
  };
}

function summarizePerformance(metrics: any[]) {
  const totalRequests = metrics.reduce(
    (sum, metric) => sum + toFiniteNumber(metric.requestCount),
    0
  );
  const totalErrors = metrics.reduce((sum, metric) => sum + toFiniteNumber(metric.errorCount), 0);
  const weightedLatency = metrics.reduce((sum, metric) => {
    return sum + toFiniteNumber(metric.latency?.avg) * toFiniteNumber(metric.requestCount, 1);
  }, 0);
  const throughput = metrics.reduce((sum, metric) => sum + toFiniteNumber(metric.qps), 0);

  return {
    status: metrics.length > 0 ? 'available' : 'missing',
    totalRequests,
    errorCount: totalErrors,
    errorRate: percent(totalErrors, totalRequests),
    throughputPerSecond: Math.round(throughput * 100) / 100,
    averageLatencyMs: totalRequests
      ? Math.round((weightedLatency / totalRequests) * 100) / 100
      : null,
    endpoints: metrics.map((metric) => ({
      endpoint: String(metric.endpoint || 'unknown'),
      method: String(metric.method || 'GET'),
      requestCount: toFiniteNumber(metric.requestCount),
      errorCount: toFiniteNumber(metric.errorCount),
      qps: Math.round(toFiniteNumber(metric.qps) * 100) / 100,
      latency: metric.latency || null,
    })),
  };
}

async function loadPerformanceBaseline(cwd: string | null | undefined) {
  if (!cwd) {
    return {
      status: 'missing',
      source: null,
      message: '未配置工作目录，无法读取 test:perf 持久化报告。',
      report: null,
    };
  }

  for (const candidate of PERF_REPORT_CANDIDATES) {
    const filePath = path.resolve(cwd, candidate);
    if (!existsSync(filePath)) {
      continue;
    }
    try {
      const [content, info] = await Promise.all([readFile(filePath, 'utf8'), stat(filePath)]);
      const report = JSON.parse(content);
      return {
        status: 'available',
        source: filePath,
        updatedAt: info.mtime.toISOString(),
        report: {
          schemaVersion: report.schemaVersion || null,
          benchmark: report.benchmark || null,
          passed: Boolean(report.passed),
          metrics: report.metrics || null,
          thresholds: report.thresholds || null,
          failures: Array.isArray(report.failures) ? report.failures.slice(0, 5) : [],
        },
      };
    } catch (err: any) {
      return {
        status: 'unavailable',
        source: filePath,
        message: `性能基线报告读取失败: ${err?.message || String(err)}`,
        report: null,
      };
    }
  }

  return {
    status: 'missing',
    source: null,
    message: '未找到最近 test:perf 持久化报告，当前只展示运行态采样。',
    report: null,
  };
}

export async function buildRuntimeHealthSummary(
  options: {
    society?: any;
    recentErrors?: any[];
    recentRetries?: any[];
    resourceMetrics?: any[];
    performanceMetrics?: any[];
    messagesByTaskId?: Map<string, any[]> | null;
    runtimeDir?: string | null;
    cwd?: string | null;
  } = {}
) {
  const runtime = options.society?.runtime || null;
  const org = runtime?.org || null;
  const agents = org && typeof org.listAgents === 'function' ? org.listAgents() : [];
  const tasks =
    runtime?.taskStateManager && typeof runtime.taskStateManager.getAllTasks === 'function'
      ? runtime.taskStateManager.getAllTasks()
      : [];
  const recentErrors = Array.isArray(options.recentErrors) ? options.recentErrors : [];
  const recentRetries = Array.isArray(options.recentRetries) ? options.recentRetries : [];
  const resourceMetrics = Array.isArray(options.resourceMetrics) ? options.resourceMetrics : [];
  const performanceMetrics = Array.isArray(options.performanceMetrics)
    ? options.performanceMetrics
    : [];
  const failedTasks = latestByTime(tasks.filter(isTaskFailed).map(summarizeTask), 5);
  const recentFailures = latestByTime(
    [
      ...recentErrors.map(summarizeEvent),
      ...failedTasks,
      ...recentRetries.map((retry, index) => ({
        id: safeIdentifier(retry?.id, `retry-${index}`),
        level: 'warning' as const,
        source: 'llm',
        agentId: safeOptionalIdentifier(retry?.agentId),
        messageId: safeOptionalIdentifier(retry?.messageId),
        taskId: safeOptionalIdentifier(retry?.taskId),
        attempt: toFiniteNumber(retry?.attempt) || null,
        maxRetries: toFiniteNumber(retry?.maxRetries) || null,
        timestamp: normalizeTime(retry?.timestamp),
        summary: 'Message retry failed',
      })),
    ],
    8
  );
  const activeTasks = tasks.filter(isTaskActive).length;
  const completedTasks = tasks.filter(isTaskCompleted).length;
  const failedTaskCount = tasks.filter(isTaskFailed).length;
  const messageCount = options.messagesByTaskId
    ? Array.from(options.messagesByTaskId.values()).reduce(
        (sum: number, list: any) => sum + (Array.isArray(list) ? list.length : 0),
        0
      )
    : 0;
  const storedMessageCount = runtime?.bus?.stats?.messagesSent ?? null;
  const perf = summarizePerformance(performanceMetrics);
  const resources = summarizeResources(resourceMetrics);
  const errorCount = recentErrors.length + failedTaskCount;
  const status =
    !runtime || !options.society
      ? 'unavailable'
      : errorCount > 0 || resources.status === 'missing' || perf.status === 'missing'
        ? 'degraded'
        : 'healthy';

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    status,
    runtime: {
      available: Boolean(runtime),
      started: Boolean(options.society),
      agentCount: agents.length + 2,
      llmStatus: options.society?._llmStatus || 'unknown',
    },
    messages: {
      total: storedMessageCount ?? messageCount,
      observed: messageCount,
      throughputPerSecond: perf.throughputPerSecond,
      averageLatencyMs: perf.averageLatencyMs,
      errorRate: perf.errorRate,
    },
    tasks: {
      total: tasks.length,
      active: activeTasks,
      completed: completedTasks,
      failed: failedTaskCount,
      successRate: percent(completedTasks, completedTasks + failedTaskCount),
      recentFailures: failedTasks,
    },
    errors: {
      total: errorCount,
      recent: recentFailures,
    },
    resources,
    performance: perf,
    baseline: await loadPerformanceBaseline(options.cwd || process.cwd()),
  };
}
