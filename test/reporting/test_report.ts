/**
 * Test Report Generator
 *
 * Generates comprehensive test reports from test execution results.
 */

import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * Test result
 */
export interface TestResult {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  duration: number;
  error?: Error;
  retryCount?: number;
}

/**
 * Suite result
 */
export interface SuiteResult {
  name: string;
  tests: TestResult[];
  duration: number;
  status: 'passed' | 'failed';
}

/**
 * Test run result
 */
export interface TestRunResult {
  timestamp: string;
  suites: SuiteResult[];
  totalTests: number;
  passedTests: number;
  failedTests: number;
  skippedTests: number;
  duration: number;
  status: 'passed' | 'failed';
}

/**
 * Test report data
 */
export interface TestReportData {
  run: TestRunResult;
  metadata?: {
    branch?: string;
    commit?: string;
    environment?: string;
    [key: string]: unknown;
  };
}

/**
 * Test report generator
 */
export class TestReportGenerator {
  private data: TestReportData;
  private outputPath: string;

  constructor(data: TestReportData, outputPath: string = '/tmp/test-reports') {
    this.data = data;
    this.outputPath = outputPath;
  }

  /**
   * Generate a markdown report
   */
  generateMarkdown(): string {
    let markdown = `# Test Report\n\n`;
    markdown += `**Timestamp**: ${this.data.run.timestamp}\n`;
    markdown += `**Status**: ${this.data.run.status.toUpperCase()}\n`;
    markdown += `**Duration**: ${this.data.run.duration}ms\n\n`;

    if (this.data.metadata) {
      markdown += `## Metadata\n\n`;
      for (const [key, value] of Object.entries(this.data.metadata)) {
        markdown += `**${key}**: ${value}\n`;
      }
      markdown += '\n';
    }

    markdown += `## Summary\n\n`;
    markdown += `| Metric | Count |\n`;
    markdown += `|--------|-------|\n`;
    markdown += `| Total Tests | ${this.data.run.totalTests} |\n`;
    markdown += `| Passed | ${this.data.run.passedTests} |\n`;
    markdown += `| Failed | ${this.data.run.failedTests} |\n`;
    markdown += `| Skipped | ${this.data.run.skippedTests} |\n`;
    markdown += `| Pass Rate | ${((this.data.run.passedTests / this.data.run.totalTests) * 100).toFixed(2)}% |\n\n`;

    if (this.data.run.failedTests > 0) {
      markdown += `## Failed Tests\n\n`;

      for (const suite of this.data.run.suites) {
        const failedTests = suite.tests.filter((t) => t.status === 'failed');

        if (failedTests.length > 0) {
          markdown += `### ${suite.name}\n\n`;

          for (const test of failedTests) {
            markdown += `#### ${test.name}\n\n`;
            if (test.error) {
              markdown += `**Error**: ${test.error.message}\n\n`;
              if (test.error.stack) {
                markdown += '```\n' + test.error.stack + '\n```\n\n';
              }
            }
          }
        }
      }
    }

    markdown += `## Test Suites\n\n`;

    for (const suite of this.data.run.suites) {
      markdown += `### ${suite.name}\n\n`;
      markdown += `**Status**: ${suite.status.toUpperCase()}\n`;
      markdown += `**Duration**: ${suite.duration}ms\n`;
      markdown += `**Tests**: ${suite.tests.length}\n\n`;

      for (const test of suite.tests) {
        const icon = test.status === 'passed' ? '✅' : test.status === 'failed' ? '❌' : '⏭️';
        markdown += `- ${icon} ${test.name} (${test.duration}ms)\n`;

        if (test.retryCount && test.retryCount > 0) {
          markdown += `  - Retried ${test.retryCount} times\n`;
        }
      }

      markdown += '\n';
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
    const passRate = (this.data.run.passedTests / this.data.run.totalTests) * 100;

    let html = `<!DOCTYPE html>
<html>
<head>
  <title>Test Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    h1 { color: #333; }
    h2 { color: #666; border-bottom: 1px solid #ccc; padding-bottom: 10px; }
    table { border-collapse: collapse; width: 100%; margin: 20px 0; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background-color: #f2f2f2; }
    .passed { color: green; }
    .failed { color: red; }
    .skipped { color: orange; }
    .status-passed { background-color: #d4edda; }
    .status-failed { background-color: #f8d7da; }
    .status-skipped { background-color: #fff3cd; }
    .summary { display: flex; gap: 20px; margin: 20px 0; }
    .summary-card { flex: 1; padding: 20px; border-radius: 5px; text-align: center; }
    .summary-card h3 { margin: 0; font-size: 24px; }
    .summary-card p { margin: 5px 0 0; color: #666; }
  </style>
</head>
<body>
  <h1>Test Report</h1>
  <p><strong>Timestamp:</strong> ${this.data.run.timestamp}</p>
  <p><strong>Status:</strong> ${this.data.run.status.toUpperCase()}</p>
  <p><strong>Duration:</strong> ${this.data.run.duration}ms</p>

  <div class="summary">
    <div class="summary-card" style="background-color: #e3f2fd;">
      <h3>${this.data.run.totalTests}</h3>
      <p>Total Tests</p>
    </div>
    <div class="summary-card" style="background-color: #d4edda;">
      <h3 class="passed">${this.data.run.passedTests}</h3>
      <p>Passed</p>
    </div>
    <div class="summary-card" style="background-color: #f8d7da;">
      <h3 class="failed">${this.data.run.failedTests}</h3>
      <p>Failed</p>
    </div>
    <div class="summary-card" style="background-color: #fff3cd;">
      <h3 class="skipped">${this.data.run.skippedTests}</h3>
      <p>Skipped</p>
    </div>
    <div class="summary-card" style="background-color: #e3f2fd;">
      <h3>${passRate.toFixed(2)}%</h3>
      <p>Pass Rate</p>
    </div>
  </div>

  <h2>Test Suites</h2>
`;

    for (const suite of this.data.run.suites) {
      html += `  <h3>${suite.name}</h3>
  <table>
    <tr>
      <th>Test</th>
      <th>Status</th>
      <th>Duration</th>
    </tr>
`;

      for (const test of suite.tests) {
        const statusClass = `status-${test.status}`;
        html += `    <tr class="${statusClass}">
      <td>${test.name}</td>
      <td class="${test.status}">${test.status.toUpperCase()}</td>
      <td>${test.duration}ms</td>
    </tr>
`;
      }

      html += '  </table>\n';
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
    const fileName = `test-report-${Date.now()}.${format === 'markdown' ? 'md' : format}`;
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
}

/**
 * Test report history
 */
export class TestReportHistory {
  private reports: TestReportData[] = [];
  private storagePath: string;

  constructor(storagePath: string = '/tmp/test-reports/history') {
    this.storagePath = storagePath;

    if (!existsSync(storagePath)) {
      mkdirSync(storagePath, { recursive: true });
    }
  }

  /**
   * Add a report to history
   */
  addReport(report: TestReportData): void {
    this.reports.push(report);
    this.saveReport(report);
  }

  /**
   * Save a report to disk
   */
  private saveReport(report: TestReportData): void {
    const fileName = `test-report-${Date.now()}.json`;
    const filePath = join(this.storagePath, fileName);

    writeFileSync(filePath, JSON.stringify(report, null, 2), 'utf-8');
  }

  /**
   * Load all reports from history
   */
  loadReports(): void {
    if (!existsSync(this.storagePath)) {
      return;
    }

    const files = require('fs').readdirSync(this.storagePath);

    for (const file of files) {
      if (file.endsWith('.json')) {
        const filePath = join(this.storagePath, file);
        const content = readFileSync(filePath, 'utf-8');
        const report = JSON.parse(content) as TestReportData;
        this.reports.push(report);
      }
    }
  }

  /**
   * Get all reports
   */
  getReports(): TestReportData[] {
    return this.reports;
  }

  /**
   * Get recent reports
   */
  getRecentReports(count: number = 10): TestReportData[] {
    return this.reports.slice(-count);
  }

  /**
   * Generate trend analysis
   */
  generateTrendAnalysis(): {
    averageDuration: number;
    passRate: number;
    failureRate: number;
    trend: 'improving' | 'stable' | 'degrading';
  } {
    if (this.reports.length === 0) {
      return {
        averageDuration: 0,
        passRate: 0,
        failureRate: 0,
        trend: 'stable',
      };
    }

    const recent = this.reports.slice(-10);
    const totalDuration = recent.reduce((sum, r) => sum + r.run.duration, 0);
    const averageDuration = totalDuration / recent.length;

    const totalTests = recent.reduce((sum, r) => sum + r.run.totalTests, 0);
    const totalPassed = recent.reduce((sum, r) => sum + r.run.passedTests, 0);
    const passRate = (totalPassed / totalTests) * 100;

    const totalFailed = recent.reduce((sum, r) => sum + r.run.failedTests, 0);
    const failureRate = (totalFailed / totalTests) * 100;

    // Determine trend
    let trend: 'improving' | 'stable' | 'degrading' = 'stable';

    if (recent.length >= 2) {
      const firstHalf = recent.slice(0, Math.floor(recent.length / 2));
      const secondHalf = recent.slice(Math.floor(recent.length / 2));

      const firstHalfPassRate =
        (firstHalf.reduce((sum, r) => sum + r.run.passedTests, 0) /
          firstHalf.reduce((sum, r) => sum + r.run.totalTests, 0)) *
        100;

      const secondHalfPassRate =
        (secondHalf.reduce((sum, r) => sum + r.run.passedTests, 0) /
          secondHalf.reduce((sum, r) => sum + r.run.totalTests, 0)) *
        100;

      if (secondHalfPassRate > firstHalfPassRate + 5) {
        trend = 'improving';
      } else if (secondHalfPassRate < firstHalfPassRate - 5) {
        trend = 'degrading';
      }
    }

    return {
      averageDuration,
      passRate,
      failureRate,
      trend,
    };
  }

  /**
   * Compare two reports
   */
  compareReports(report1: TestReportData, report2: TestReportData): {
    durationDiff: number;
    passRateDiff: number;
    failedTestsDiff: number;
  } {
    const passRate1 = (report1.run.passedTests / report1.run.totalTests) * 100;
    const passRate2 = (report2.run.passedTests / report2.run.totalTests) * 100;

    return {
      durationDiff: report2.run.duration - report1.run.duration,
      passRateDiff: passRate2 - passRate1,
      failedTestsDiff: report2.run.failedTests - report1.run.failedTests,
    };
  }
}

/**
 * Helper function to create a test report
 */
export function createTestReport(
  data: TestReportData,
  outputPath?: string
): TestReportGenerator {
  return new TestReportGenerator(data, outputPath);
}

/**
 * Helper function to run tests and generate a report
 */
export async function runTestsAndReport(
  testFn: () => Promise<TestRunResult>,
  outputPath?: string
): Promise<string> {
  const runResult = await testFn();

  const reportData: TestReportData = {
    run: runResult,
  };

  const report = new TestReportGenerator(reportData, outputPath);
  return report.save('markdown');
}
