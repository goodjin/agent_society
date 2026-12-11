# Performance Baseline Report

## Scope

This report records the PRD performance acceptance baseline for local MessageBus
handling. It covers:

- `NFR-001`: message handling average latency below `100ms`.
- `NFR-002`: message throughput at least `100 msg/s`.
- `NFR-003`: at least `50` concurrent agents can receive their queued messages.

It does not measure external LLM calls, network transport, browser rendering, or
production deployment performance.

## Command

```bash
npm run test:perf
```

Additional focused checks:

```bash
bun test ./test/bench/message_bench.ts
bun test test/performance/prd_performance_acceptance.test.ts
```

## Fixed Report Schema

The benchmark emits JSON with schema version `prd-performance-report/v1`:

```json
{
  "schemaVersion": "prd-performance-report/v1",
  "benchmark": "message-bus-prd-acceptance",
  "generatedAt": "ISO-8601 timestamp",
  "environment": {
    "runtime": "bun",
    "bunVersion": "string",
    "nodeVersion": "string",
    "platform": "string",
    "arch": "string",
    "cpuModel": "string",
    "cpuCount": 0
  },
  "thresholds": {
    "maxAverageLatencyMs": 100,
    "minThroughputMessagesPerSecond": 100,
    "minConcurrentAgents": 50,
    "minConcurrencySuccessRate": 1
  },
  "metrics": {
    "latency": {
      "messageCount": 200,
      "averageMs": 0,
      "p95Ms": 0,
      "p99Ms": 0,
      "maxMs": 0,
      "passed": true
    },
    "throughput": {
      "messageCount": 1000,
      "durationMs": 0,
      "messagesPerSecond": 0,
      "passed": true
    },
    "concurrency": {
      "agentCount": 50,
      "messagesPerAgent": 4,
      "totalMessages": 200,
      "successfulMessages": 200,
      "durationMs": 0,
      "successRate": 1,
      "passed": true
    }
  },
  "passed": true,
  "failures": []
}
```

## Current Baseline

Last verified on local development machine:

- Runtime: Bun `1.3.10`, Node `24.3.0`
- Platform: macOS arm64
- CPU: Apple M4 Pro, 14 cores

Sample result:

| Metric                         |              Actual |     Threshold | Status |
| ------------------------------ | ------------------: | ------------: | ------ |
| `latency.averageMs`            |           `0.005ms` |      `<100ms` | pass   |
| `throughput.messagesPerSecond` | `1084697.521 msg/s` | `>=100 msg/s` | pass   |
| `concurrency.agentCount`       |                `50` |        `>=50` | pass   |
| `concurrency.successRate`      |                 `1` |         `>=1` | pass   |

## Failure Rule

`npm run test:perf` exits with code `1` when any metric is below the configured
threshold and prints the failed metric names in `failures`.
