#!/usr/bin/env bun
import { formatPrdPerformanceReport, runPrdMessageBenchmark } from '../test/bench/message_bench.ts';

const report = await runPrdMessageBenchmark();

console.log(formatPrdPerformanceReport(report));
console.log(JSON.stringify(report, null, 2));

if (!report.passed) {
  console.error(`PRD performance thresholds failed: ${report.failures.join('; ')}`);
  process.exit(1);
}
