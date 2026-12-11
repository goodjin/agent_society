import os from 'node:os';
import { MessageBus } from '../../src/platform/core/message_bus.ts';

export interface PrdPerformanceThresholds {
  maxAverageLatencyMs: number;
  minThroughputMessagesPerSecond: number;
  minConcurrentAgents: number;
  minConcurrencySuccessRate: number;
}

export interface PrdMessageBenchmarkOptions {
  latencyMessages?: number;
  throughputMessages?: number;
  concurrentAgents?: number;
  messagesPerAgent?: number;
  thresholds?: Partial<PrdPerformanceThresholds>;
}

export interface PrdPerformanceReport {
  schemaVersion: 'prd-performance-report/v1';
  benchmark: 'message-bus-prd-acceptance';
  generatedAt: string;
  environment: {
    runtime: 'bun';
    bunVersion: string;
    nodeVersion: string;
    platform: string;
    arch: string;
    cpuModel: string;
    cpuCount: number;
  };
  thresholds: PrdPerformanceThresholds;
  metrics: {
    latency: {
      messageCount: number;
      averageMs: number;
      p95Ms: number;
      p99Ms: number;
      maxMs: number;
      passed: boolean;
    };
    throughput: {
      messageCount: number;
      durationMs: number;
      messagesPerSecond: number;
      passed: boolean;
    };
    concurrency: {
      agentCount: number;
      messagesPerAgent: number;
      totalMessages: number;
      successfulMessages: number;
      durationMs: number;
      successRate: number;
      passed: boolean;
    };
  };
  passed: boolean;
  failures: string[];
}

export const PRD_PERFORMANCE_THRESHOLDS: PrdPerformanceThresholds = {
  maxAverageLatencyMs: 100,
  minThroughputMessagesPerSecond: 100,
  minConcurrentAgents: 50,
  minConcurrencySuccessRate: 1,
};

function roundMetric(value: number): number {
  return Number(value.toFixed(3));
}

function percentile(samples: number[], ratio: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index] ?? 0;
}

function createPayload(index: number): Record<string, unknown> {
  return {
    kind: 'prd-performance-message',
    index,
    text: `message-${index}`,
  };
}

function createBus(): MessageBus {
  return new MessageBus({
    getAgentStatus: () => 'idle',
    isAgentActivelyProcessing: () => false,
  });
}

function runLatencyBenchmark(messageCount: number) {
  const bus = createBus();
  const samples: number[] = [];

  for (let i = 0; i < messageCount; i++) {
    const start = performance.now();
    bus.send({
      from: 'root',
      to: 'agent-latency',
      taskId: 'task-prd-performance',
      payload: createPayload(i),
    });
    const received = bus.receiveNext('agent-latency');
    samples.push(performance.now() - start);

    if (!received) {
      throw new Error(`Message ${i} was not received during latency benchmark`);
    }
  }

  const total = samples.reduce((sum, sample) => sum + sample, 0);

  return {
    averageMs: roundMetric(total / messageCount),
    p95Ms: roundMetric(percentile(samples, 0.95)),
    p99Ms: roundMetric(percentile(samples, 0.99)),
    maxMs: roundMetric(Math.max(...samples)),
  };
}

function runThroughputBenchmark(messageCount: number, concurrentAgents: number) {
  const bus = createBus();
  const agentIds = Array.from({ length: concurrentAgents }, (_, index) => `agent-${index}`);

  const start = performance.now();
  for (let i = 0; i < messageCount; i++) {
    bus.send({
      from: 'root',
      to: agentIds[i % agentIds.length] ?? 'agent-0',
      taskId: 'task-prd-performance',
      payload: createPayload(i),
    });
  }

  let received = 0;
  while (bus.hasPending()) {
    for (const agentId of agentIds) {
      const message = bus.receiveNext(agentId);
      if (message) received++;
    }
  }
  const durationMs = Math.max(performance.now() - start, 0.001);

  if (received !== messageCount) {
    throw new Error(`Throughput benchmark received ${received}/${messageCount} messages`);
  }

  return {
    durationMs: roundMetric(durationMs),
    messagesPerSecond: roundMetric((messageCount / durationMs) * 1000),
  };
}

async function runConcurrencyBenchmark(agentCount: number, messagesPerAgent: number) {
  const bus = createBus();
  const agentIds = Array.from({ length: agentCount }, (_, index) => `agent-${index}`);
  const totalMessages = agentCount * messagesPerAgent;

  const start = performance.now();
  await Promise.all(
    agentIds.map(async (agentId, agentIndex) => {
      for (let i = 0; i < messagesPerAgent; i++) {
        bus.send({
          from: 'root',
          to: agentId,
          taskId: 'task-prd-performance',
          payload: createPayload(agentIndex * messagesPerAgent + i),
        });
      }
    })
  );

  let successfulMessages = 0;
  await Promise.all(
    agentIds.map(async (agentId) => {
      while (bus.receiveNext(agentId)) {
        successfulMessages++;
      }
    })
  );
  const durationMs = Math.max(performance.now() - start, 0.001);

  return {
    totalMessages,
    successfulMessages,
    durationMs: roundMetric(durationMs),
    successRate: roundMetric(successfulMessages / totalMessages),
  };
}

export async function runPrdMessageBenchmark(
  options: PrdMessageBenchmarkOptions = {}
): Promise<PrdPerformanceReport> {
  const thresholds = {
    ...PRD_PERFORMANCE_THRESHOLDS,
    ...options.thresholds,
  };
  const latencyMessages = options.latencyMessages ?? 200;
  const throughputMessages = options.throughputMessages ?? 1000;
  const concurrentAgents = options.concurrentAgents ?? thresholds.minConcurrentAgents;
  const messagesPerAgent = options.messagesPerAgent ?? 4;

  const latency = runLatencyBenchmark(latencyMessages);
  const throughput = runThroughputBenchmark(throughputMessages, concurrentAgents);
  const concurrency = await runConcurrencyBenchmark(concurrentAgents, messagesPerAgent);

  const latencyPassed = latency.averageMs < thresholds.maxAverageLatencyMs;
  const throughputPassed =
    throughput.messagesPerSecond >= thresholds.minThroughputMessagesPerSecond;
  const concurrencyPassed =
    concurrentAgents >= thresholds.minConcurrentAgents &&
    concurrency.successRate >= thresholds.minConcurrencySuccessRate;

  const failures: string[] = [];
  if (!latencyPassed) {
    failures.push(`latency.averageMs ${latency.averageMs} >= ${thresholds.maxAverageLatencyMs}`);
  }
  if (!throughputPassed) {
    failures.push(
      `throughput.messagesPerSecond ${throughput.messagesPerSecond} < ${thresholds.minThroughputMessagesPerSecond}`
    );
  }
  if (!concurrencyPassed) {
    failures.push(
      `concurrency ${concurrentAgents} agents successRate ${concurrency.successRate} < ${thresholds.minConcurrencySuccessRate}`
    );
  }

  return {
    schemaVersion: 'prd-performance-report/v1',
    benchmark: 'message-bus-prd-acceptance',
    generatedAt: new Date().toISOString(),
    environment: {
      runtime: 'bun',
      bunVersion: Bun.version,
      nodeVersion: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      cpuCount: os.cpus().length,
    },
    thresholds,
    metrics: {
      latency: {
        messageCount: latencyMessages,
        ...latency,
        passed: latencyPassed,
      },
      throughput: {
        messageCount: throughputMessages,
        ...throughput,
        passed: throughputPassed,
      },
      concurrency: {
        agentCount: concurrentAgents,
        messagesPerAgent,
        ...concurrency,
        passed: concurrencyPassed,
      },
    },
    passed: failures.length === 0,
    failures,
  };
}

export function formatPrdPerformanceReport(report: PrdPerformanceReport): string {
  const rows = [
    [
      'latency.averageMs',
      `${report.metrics.latency.averageMs}ms`,
      `< ${report.thresholds.maxAverageLatencyMs}ms`,
      report.metrics.latency.passed,
    ],
    [
      'throughput.messagesPerSecond',
      `${report.metrics.throughput.messagesPerSecond} msg/s`,
      `>= ${report.thresholds.minThroughputMessagesPerSecond} msg/s`,
      report.metrics.throughput.passed,
    ],
    [
      'concurrency.agentCount',
      `${report.metrics.concurrency.agentCount}`,
      `>= ${report.thresholds.minConcurrentAgents}`,
      report.metrics.concurrency.passed,
    ],
    [
      'concurrency.successRate',
      `${report.metrics.concurrency.successRate}`,
      `>= ${report.thresholds.minConcurrencySuccessRate}`,
      report.metrics.concurrency.passed,
    ],
  ];

  return [
    '# PRD Performance Report',
    '',
    `- Schema: ${report.schemaVersion}`,
    `- Benchmark: ${report.benchmark}`,
    `- Generated At: ${report.generatedAt}`,
    `- Runtime: Bun ${report.environment.bunVersion} / Node ${report.environment.nodeVersion}`,
    `- Platform: ${report.environment.platform} ${report.environment.arch}`,
    '',
    '| Metric | Actual | Threshold | Status |',
    '| --- | ---: | ---: | --- |',
    ...rows.map(
      ([metric, actual, threshold, passed]) =>
        `| ${metric} | ${actual} | ${threshold} | ${passed ? 'pass' : 'fail'} |`
    ),
    '',
    report.failures.length > 0 ? `Failures: ${report.failures.join('; ')}` : 'Failures: none',
    '',
  ].join('\n');
}

if (import.meta.main) {
  const report = await runPrdMessageBenchmark();
  console.log(formatPrdPerformanceReport(report));
  process.exit(report.passed ? 0 : 1);
}
