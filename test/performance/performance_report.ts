/**
 * Performance Report Generator
 *
 * Generates comprehensive performance reports from test results.
 */

import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { BenchmarkResult } from './benchmark.js';
import { LoadTestResult } from './load.js';
import { StressTestResult } from './stress.js';

/**
 * Performance report data
 */
export interface PerformanceReportData {
  name: string;
  date: string;
  duration: number;
  benchmarks?: BenchmarkResult[];
  loadTests?: LoadTestResult[];
  stressTests?: StressTestResult[];
  metadata?: Record<string, unknown>;
}

/**
 * Performance report
 */
export class PerformanceReport {
  private data: PerformanceReportData;
  private outputPath: string;

  constructor(data: PerformanceReportData, outputPath: string = '/tmp/test-reports') {
    this.data = data;
    this.outputPath = outputPath;
  }

  /**
   * Generate a markdown report
   */
  generateMarkdown(): string {
    let markdown = `# Performance Report: ${this.data.name}\n\n`;
    markdown += `**Date**: ${this.data.date}\n`;
    markdown += `**Duration**: ${this.data.duration}ms\n\n`;

    if (this.data.metadata) {
      markdown += `## Metadata\n\n`;
      markdown += '```json\n';
      markdown += JSON.stringify(this.data.metadata, null, 2);
      markdown += '\n```\n\n';
    }

    if (this.data.benchmarks && this.data.benchmarks.length > 0) {
      markdown += `## Benchmarks\n\n`;
      for (const benchmark of this.data.benchmarks) {
        markdown += this.formatBenchmark(benchmark);
      }
    }

    if (this.data.loadTests && this.data.loadTests.length > 0) {
      markdown += `## Load Tests\n\n`;
      for (const loadTest of this.data.loadTests) {
        markdown += this.formatLoadTest(loadTest);
      }
    }

    if (this.data.stressTests && this.data.stressTests.length > 0) {
      markdown += `## Stress Tests\n\n`;
      for (const stressTest of this.data.stressTests) {
        markdown += this.formatStressTest(stressTest);
      }
    }

    return markdown;
  }

  /**
   * Generate a JSON report
   */
  generateJSON(): string {
    return JSON.stringify(this.data, null, 2);
  }

  /**
   * Generate an HTML report
   */
  generateHTML(): string {
    let html = `<!DOCTYPE html>
<html>
<head>
  <title>Performance Report: ${this.data.name}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    h1 { color: #333; }
    h2 { color: #666; border-bottom: 1px solid #ccc; padding-bottom: 10px; }
    h3 { color: #888; }
    table { border-collapse: collapse; width: 100%; margin: 20px 0; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background-color: #f2f2f2; }
    tr:nth-child(even) { background-color: #f9f9f9; }
    .pass { color: green; }
    .fail { color: red; }
    .warning { color: orange; }
  </style>
</head>
<body>
  <h1>Performance Report: ${this.data.name}</h1>
  <p><strong>Date:</strong> ${this.data.date}</p>
  <p><strong>Duration:</strong> ${this.data.duration}ms</p>
`;

    if (this.data.benchmarks && this.data.benchmarks.length > 0) {
      html += '  <h2>Benchmarks</h2>\n';
      html += this.formatBenchmarksAsHTML(this.data.benchmarks);
    }

    if (this.data.loadTests && this.data.loadTests.length > 0) {
      html += '  <h2>Load Tests</h2>\n';
      html += this.formatLoadTestsAsHTML(this.data.loadTests);
    }

    if (this.data.stressTests && this.data.stressTests.length > 0) {
      html += '  <h2>Stress Tests</h2>\n';
      html += this.formatStressTestsAsHTML(this.data.stressTests);
    }

    html += `
</body>
</html>`;

    return html;
  }

  /**
   * Save the report to a file
   */
  save(format: 'markdown' | 'json' | 'html' = 'markdown'): string {
    const fileName = `${this.data.name}-${Date.now()}.${format === 'markdown' ? 'md' : format}`;
    const filePath = join(this.outputPath, fileName);

    if (!existsSync(this.outputPath)) {
      mkdirSync(this.outputPath, { recursive: true });
    }

    let content: string;

    switch (format) {
      case 'markdown':
        content = this.generateMarkdown();
        break;
      case 'json':
        content = this.generateJSON();
        break;
      case 'html':
        content = this.generateHTML();
        break;
    }

    writeFileSync(filePath, content, 'utf-8');

    return filePath;
  }

  /**
   * Format a benchmark result
   */
  private formatBenchmark(benchmark: BenchmarkResult): string {
    return `
### ${benchmark.name}

| Metric | Value |
|--------|-------|
| Iterations | ${benchmark.iterations} |
| Total Time | ${benchmark.totalTime.toFixed(2)}ms |
| Average Time | ${benchmark.averageTime.toFixed(4)}ms |
| Min Time | ${benchmark.minTime.toFixed(4)}ms |
| Max Time | ${benchmark.maxTime.toFixed(4)}ms |
| Median Time | ${benchmark.medianTime.toFixed(4)}ms |
| 95th Percentile | ${benchmark.percentile95.toFixed(4)}ms |
| 99th Percentile | ${benchmark.percentile99.toFixed(4)}ms |
| Ops/sec | ${benchmark.opsPerSecond.toFixed(2)} |

`;
  }

  /**
   * Format a load test result
   */
  private formatLoadTest(loadTest: LoadTestResult): string {
    const successRate = (loadTest.successfulRequests / loadTest.totalRequests) * 100;
    const errorRate = (loadTest.failedRequests / loadTest.totalRequests) * 100;

    return `
### ${loadTest.name}

| Metric | Value |
|--------|-------|
| Total Requests | ${loadTest.totalRequests} |
| Successful | ${loadTest.successfulRequests} (${successRate.toFixed(2)}%) |
| Failed | ${loadTest.failedRequests} (${errorRate.toFixed(2)}%) |
| Duration | ${loadTest.duration.toFixed(2)}ms |
| Average Response Time | ${loadTest.averageResponseTime.toFixed(2)}ms |
| Min Response Time | ${loadTest.minResponseTime.toFixed(2)}ms |
| Max Response Time | ${loadTest.maxResponseTime.toFixed(2)}ms |
| 95th Percentile | ${loadTest.percentile95.toFixed(2)}ms |
| 99th Percentile | ${loadTest.percentile99.toFixed(2)}ms |
| Requests/sec | ${loadTest.requestsPerSecond.toFixed(2)} |

`;
  }

  /**
   * Format a stress test result
   */
  private formatStressTest(stressTest: StressTestResult): string {
    let text = `### ${stressTest.name}\n\n`;
    text += `**Max Level Reached**: ${stressTest.maxLevelReached}\n`;
    text += `**Total Duration**: ${stressTest.totalDuration.toFixed(2)}ms\n\n`;
    text += `#### Level Results\n\n`;
    text += `| Level | Concurrency | Successful | Failed | Avg Time | Requests/sec | Error Rate |\n`;
    text += `|-------|-------------|------------|--------|----------|---------------|------------|\n`;

    for (const level of stressTest.levels) {
      text += `| ${level.level} | ${level.concurrency} | ${level.successfulRequests} | ${level.failedRequests} | ${level.averageResponseTime.toFixed(2)}ms | ${level.requestsPerSecond.toFixed(2)} | ${(level.errorRate * 100).toFixed(2)}% |\n`;
    }

    text += '\n';

    return text;
  }

  /**
   * Format benchmarks as HTML
   */
  private formatBenchmarksAsHTML(benchmarks: BenchmarkResult[]): string {
    let html = '<table>\n';
    html += '<tr><th>Name</th><th>Avg Time</th><th>Min Time</th><th>Max Time</th><th>Ops/sec</th></tr>\n';

    for (const benchmark of benchmarks) {
      html += `<tr>
        <td>${benchmark.name}</td>
        <td>${benchmark.averageTime.toFixed(4)}ms</td>
        <td>${benchmark.minTime.toFixed(4)}ms</td>
        <td>${benchmark.maxTime.toFixed(4)}ms</td>
        <td>${benchmark.opsPerSecond.toFixed(2)}</td>
      </tr>\n`;
    }

    html += '</table>\n';
    return html;
  }

  /**
   * Format load tests as HTML
   */
  private formatLoadTestsAsHTML(loadTests: LoadTestResult[]): string {
    let html = '<table>\n';
    html += '<tr><th>Name</th><th>Total</th><th>Successful</th><th>Failed</th><th>Avg Time</th><th>Requests/sec</th></tr>\n';

    for (const loadTest of loadTests) {
      const successRate = (loadTest.successfulRequests / loadTest.totalRequests) * 100;
      const rateClass = successRate >= 99 ? 'pass' : successRate >= 95 ? 'warning' : 'fail';

      html += `<tr>
        <td>${loadTest.name}</td>
        <td>${loadTest.totalRequests}</td>
        <td class="${rateClass}">${loadTest.successfulRequests}</td>
        <td>${loadTest.failedRequests}</td>
        <td>${loadTest.averageResponseTime.toFixed(2)}ms</td>
        <td>${loadTest.requestsPerSecond.toFixed(2)}</td>
      </tr>\n`;
    }

    html += '</table>\n';
    return html;
  }

  /**
   * Format stress tests as HTML
   */
  private formatStressTestsAsHTML(stressTests: StressTestResult[]): string {
    let html = '<table>\n';
    html += '<tr><th>Name</th><th>Max Level</th><th>Duration</th></tr>\n';

    for (const stressTest of stressTests) {
      html += `<tr>
        <td>${stressTest.name}</td>
        <td>${stressTest.maxLevelReached}</td>
        <td>${stressTest.totalDuration.toFixed(2)}ms</td>
      </tr>\n`;
    }

    html += '</table>\n';
    return html;
  }
}

/**
 * Performance report history
 */
export class PerformanceReportHistory {
  private reports: PerformanceReportData[] = [];
  private storagePath: string;

  constructor(storagePath: string = '/tmp/test-reports/history') {
    this.storagePath = storagePath;
  }

  /**
   * Add a report to history
   */
  addReport(report: PerformanceReportData): void {
    this.reports.push(report);
  }

  /**
   * Get all reports
   */
  getReports(): PerformanceReportData[] {
    return this.reports;
  }

  /**
   * Get reports by name
   */
  getReportsByName(name: string): PerformanceReportData[] {
    return this.reports.filter((r) => r.name === name);
  }

  /**
   * Compare two reports
   */
  compareReports(
    report1: PerformanceReportData,
    report2: PerformanceReportData
  ): {
    benchmarks: Array<{ name: string; diff: number; percentChange: number }>;
    loadTests: Array<{ name: string; diff: number; percentChange: number }>;
  } {
    const comparison = {
      benchmarks: [],
      loadTests: [],
    } as {
      benchmarks: Array<{ name: string; diff: number; percentChange: number }>;
      loadTests: Array<{ name: string; diff: number; percentChange: number }>;
    };

    if (report1.benchmarks && report2.benchmarks) {
      for (const b1 of report1.benchmarks) {
        const b2 = report2.benchmarks.find((b) => b.name === b1.name);
        if (b2) {
          const diff = b2.averageTime - b1.averageTime;
          const percentChange = (diff / b1.averageTime) * 100;
          comparison.benchmarks.push({
            name: b1.name,
            diff,
            percentChange,
          });
        }
      }
    }

    if (report1.loadTests && report2.loadTests) {
      for (const l1 of report1.loadTests) {
        const l2 = report2.loadTests.find((l) => l.name === l1.name);
        if (l2) {
          const diff = l2.averageResponseTime - l1.averageResponseTime;
          const percentChange = (diff / l1.averageResponseTime) * 100;
          comparison.loadTests.push({
            name: l1.name,
            diff,
            percentChange,
          });
        }
      }
    }

    return comparison;
  }

  /**
   * Generate a trend report
   */
  generateTrendReport(name: string): string {
    const reports = this.getReportsByName(name);

    if (reports.length === 0) {
      return `No reports found for ${name}`;
    }

    let markdown = `# Performance Trend: ${name}\n\n`;

    for (const report of reports) {
      markdown += `## ${report.date}\n`;
      markdown += `Duration: ${report.duration}ms\n\n`;

      if (report.benchmarks) {
        for (const benchmark of report.benchmarks) {
          markdown += `- ${benchmark.name}: ${benchmark.averageTime.toFixed(4)}ms\n`;
        }
      }

      markdown += '\n';
    }

    return markdown;
  }
}

/**
 * Helper function to create a performance report
 */
export function createPerformanceReport(
  data: PerformanceReportData,
  outputPath?: string
): PerformanceReport {
  return new PerformanceReport(data, outputPath);
}

/**
 * Helper function to run tests and generate a report
 */
export async function runPerformanceTestsAndReport(
  testName: string,
  tests: {
    benchmarks?: Array<{ name: string; fn: () => void | Promise<void> }>;
    loadTests?: Array<{ name: string; fn: () => void | Promise<void>; config?: unknown }>;
    stressTests?: Array<{ name: string; fn: () => void | Promise<void>; config?: unknown }>;
  },
  outputPath?: string
): Promise<string> {
  const startTime = Date.now();
  const data: PerformanceReportData = {
    name: testName,
    date: new Date().toISOString(),
    duration: 0,
  };

  // Run tests
  if (tests.benchmarks) {
    // Run benchmarks
  }

  if (tests.loadTests) {
    // Run load tests
  }

  if (tests.stressTests) {
    // Run stress tests
  }

  data.duration = Date.now() - startTime;

  const report = new PerformanceReport(data, outputPath);
  return report.save('markdown');
}
