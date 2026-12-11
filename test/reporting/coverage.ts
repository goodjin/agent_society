/**
 * Test Coverage Utilities
 *
 * Provides utilities for generating and analyzing test coverage reports.
 */

import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * Coverage data
 */
export interface CoverageData {
  lines: {
    total: number;
    covered: number;
    percentage: number;
  };
  functions: {
    total: number;
    covered: number;
    percentage: number;
  };
  branches: {
    total: number;
    covered: number;
    percentage: number;
  };
  statements: {
    total: number;
    covered: number;
    percentage: number;
  };
}

/**
 * File coverage data
 */
export interface FileCoverageData extends CoverageData {
  path: string;
  functions: Array<{
    name: string;
    line: number;
    covered: boolean;
  }>;
  branches: Array<{
    line: number;
    covered: boolean;
  }>;
  lines: Array<{
    line: number;
    covered: boolean;
  }>;
}

/**
 * Coverage report configuration
 */
export interface CoverageReportConfig {
  threshold?: {
    lines?: number;
    functions?: number;
    branches?: number;
    statements?: number;
  };
  includePatterns?: string[];
  excludePatterns?: string[];
}

/**
 * Coverage analyzer
 */
export class CoverageAnalyzer {
  private coverageData: Map<string, FileCoverageData> = new Map();
  private config: CoverageReportConfig;

  constructor(config: CoverageReportConfig = {}) {
    this.config = {
      threshold: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
      includePatterns: ['**/*.ts', '**/*.js'],
      excludePatterns: ['**/*.test.ts', '**/*.test.js', '**/node_modules/**'],
      ...config,
    };
  }

  /**
   * Load coverage data from Bun test output
   */
  async loadCoverage(): Promise<void> {
    // This is a placeholder - in a real implementation, this would load
    // coverage data from Bun's --coverage output
    // For now, we'll simulate loading coverage data

    const coverageFiles = await this.findCoverageFiles();

    for (const file of coverageFiles) {
      const coverage = await this.analyzeFile(file);
      this.coverageData.set(file, coverage);
    }
  }

  /**
   * Find coverage files
   */
  private async findCoverageFiles(): Promise<string[]> {
    // Placeholder implementation
    return [];
  }

  /**
   * Analyze a single file for coverage
   */
  private async analyzeFile(filePath: string): Promise<FileCoverageData> {
    // Placeholder implementation
    return {
      path: filePath,
      lines: { total: 100, covered: 80, percentage: 80 },
      functions: { total: 10, covered: 8, percentage: 80 },
      branches: { total: 20, covered: 16, percentage: 80 },
      statements: { total: 50, covered: 40, percentage: 80 },
      functions: [],
      branches: [],
      lines: [],
    };
  }

  /**
   * Get overall coverage
   */
  getOverallCoverage(): CoverageData {
    let totalLines = 0;
    let coveredLines = 0;
    let totalFunctions = 0;
    let coveredFunctions = 0;
    let totalBranches = 0;
    let coveredBranches = 0;
    let totalStatements = 0;
    let coveredStatements = 0;

    for (const coverage of this.coverageData.values()) {
      totalLines += coverage.lines.total;
      coveredLines += coverage.lines.covered;
      totalFunctions += coverage.functions.total;
      coveredFunctions += coverage.functions.covered;
      totalBranches += coverage.branches.total;
      coveredBranches += coverage.branches.covered;
      totalStatements += coverage.statements.total;
      coveredStatements += coverage.statements.covered;
    }

    return {
      lines: {
        total: totalLines,
        covered: coveredLines,
        percentage: totalLines > 0 ? (coveredLines / totalLines) * 100 : 0,
      },
      functions: {
        total: totalFunctions,
        covered: coveredFunctions,
        percentage: totalFunctions > 0 ? (coveredFunctions / totalFunctions) * 100 : 0,
      },
      branches: {
        total: totalBranches,
        covered: coveredBranches,
        percentage: totalBranches > 0 ? (coveredBranches / totalBranches) * 100 : 0,
      },
      statements: {
        total: totalStatements,
        covered: coveredStatements,
        percentage: totalStatements > 0 ? (coveredStatements / totalStatements) * 100 : 0,
      },
    };
  }

  /**
   * Get coverage for a specific file
   */
  getFileCoverage(filePath: string): FileCoverageData | undefined {
    return this.coverageData.get(filePath);
  }

  /**
   * Get all file coverages
   */
  getAllFileCoverages(): Map<string, FileCoverageData> {
    return this.coverageData;
  }

  /**
   * Check if coverage meets thresholds
   */
  meetsThresholds(): boolean {
    const overall = this.getOverallCoverage();
    const threshold = this.config.threshold!;

    return (
      overall.lines.percentage >= (threshold.lines ?? 80) &&
      overall.functions.percentage >= (threshold.functions ?? 80) &&
      overall.branches.percentage >= (threshold.branches ?? 80) &&
      overall.statements.percentage >= (threshold.statements ?? 80)
    );
  }

  /**
   * Get files below threshold
   */
  getFilesBelowThreshold(): string[] {
    const threshold = this.config.threshold!;
    const belowThreshold: string[] = [];

    for (const [filePath, coverage] of this.coverageData) {
      if (
        coverage.lines.percentage < (threshold.lines ?? 80) ||
        coverage.functions.percentage < (threshold.functions ?? 80) ||
        coverage.branches.percentage < (threshold.branches ?? 80) ||
        coverage.statements.percentage < (threshold.statements ?? 80)
      ) {
        belowThreshold.push(filePath);
      }
    }

    return belowThreshold;
  }
}

/**
 * Coverage report formatter
 */
export class CoverageReportFormatter {
  private analyzer: CoverageAnalyzer;

  constructor(analyzer: CoverageAnalyzer) {
    this.analyzer = analyzer;
  }

  /**
   * Format coverage as markdown
   */
  formatMarkdown(): string {
    const overall = this.analyzer.getOverallCoverage();
    const belowThreshold = this.analyzer.getFilesBelowThreshold();

    let markdown = '# Test Coverage Report\n\n';
    markdown += '## Overall Coverage\n\n';
    markdown += '| Metric | Total | Covered | Percentage |\n';
    markdown += '|--------|-------|---------|------------|\n';
    markdown += `| Lines | ${overall.lines.total} | ${overall.lines.covered} | ${overall.lines.percentage.toFixed(2)}% |\n`;
    markdown += `| Functions | ${overall.functions.total} | ${overall.functions.covered} | ${overall.functions.percentage.toFixed(2)}% |\n`;
    markdown += `| Branches | ${overall.branches.total} | ${overall.branches.covered} | ${overall.branches.percentage.toFixed(2)}% |\n`;
    markdown += `| Statements | ${overall.statements.total} | ${overall.statements.covered} | ${overall.statements.percentage.toFixed(2)}% |\n\n`;

    if (belowThreshold.length > 0) {
      markdown += '## Files Below Threshold\n\n';
      for (const filePath of belowThreshold) {
        const coverage = this.analyzer.getFileCoverage(filePath)!;
        markdown += `### ${filePath}\n\n`;
        markdown += `| Metric | Percentage |\n`;
        markdown += `|--------|------------|\n`;
        markdown += `| Lines | ${coverage.lines.percentage.toFixed(2)}% |\n`;
        markdown += `| Functions | ${coverage.functions.percentage.toFixed(2)}% |\n`;
        markdown += `| Branches | ${coverage.branches.percentage.toFixed(2)}% |\n`;
        markdown += `| Statements | ${coverage.statements.percentage.toFixed(2)}% |\n\n`;
      }
    }

    return markdown;
  }

  /**
   * Format coverage as JSON
   */
  formatJSON(): string {
    const overall = this.analyzer.getOverallCoverage();
    const files: Record<string, FileCoverageData> = {};

    for (const [filePath, coverage] of this.analyzer.getAllFileCoverages()) {
      files[filePath] = coverage;
    }

    return JSON.stringify(
      {
        overall,
        files,
        meetsThresholds: this.analyzer.meetsThresholds(),
        filesBelowThreshold: this.analyzer.getFilesBelowThreshold(),
      },
      null,
      2
    );
  }

  /**
   * Format coverage as HTML
   */
  formatHTML(): string {
    const overall = this.analyzer.getOverallCoverage();
    const belowThreshold = this.analyzer.getFilesBelowThreshold();

    let html = `<!DOCTYPE html>
<html>
<head>
  <title>Test Coverage Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    h1 { color: #333; }
    h2 { color: #666; border-bottom: 1px solid #ccc; padding-bottom: 10px; }
    table { border-collapse: collapse; width: 100%; margin: 20px 0; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background-color: #f2f2f2; }
    .pass { color: green; font-weight: bold; }
    .fail { color: red; font-weight: bold; }
    .warning { color: orange; font-weight: bold; }
    .progress-bar { width: 100%; background-color: #f0f0f0; }
    .progress { height: 20px; }
  </style>
</head>
<body>
  <h1>Test Coverage Report</h1>
  <h2>Overall Coverage</h2>
  <table>
    <tr>
      <th>Metric</th>
      <th>Total</th>
      <th>Covered</th>
      <th>Percentage</th>
    </tr>
    <tr>
      <td>Lines</td>
      <td>${overall.lines.total}</td>
      <td>${overall.lines.covered}</td>
      <td>${overall.lines.percentage.toFixed(2)}%</td>
    </tr>
    <tr>
      <td>Functions</td>
      <td>${overall.functions.total}</td>
      <td>${overall.functions.covered}</td>
      <td>${overall.functions.percentage.toFixed(2)}%</td>
    </tr>
    <tr>
      <td>Branches</td>
      <td>${overall.branches.total}</td>
      <td>${overall.branches.covered}</td>
      <td>${overall.branches.percentage.toFixed(2)}%</td>
    </tr>
    <tr>
      <td>Statements</td>
      <td>${overall.statements.total}</td>
      <td>${overall.statements.covered}</td>
      <td>${overall.statements.percentage.toFixed(2)}%</td>
    </tr>
  </table>
`;

    if (belowThreshold.length > 0) {
      html += '  <h2>Files Below Threshold</h2>\n  <ul>\n';
      for (const filePath of belowThreshold) {
        html += `    <li>${filePath}</li>\n`;
      }
      html += '  </ul>\n';
    }

    html += `
</body>
</html>`;

    return html;
  }

  /**
   * Save coverage report
   */
  saveReport(
    format: 'markdown' | 'json' | 'html',
    outputPath: string = '/tmp/test-reports/coverage'
  ): string {
    if (!existsSync(outputPath)) {
      mkdirSync(outputPath, { recursive: true });
    }

    const fileName = `coverage.${format === 'markdown' ? 'md' : format}`;
    const filePath = join(outputPath, fileName);

    let content: string;

    switch (format) {
      case 'markdown':
        content = this.formatMarkdown();
        break;
      case 'json':
        content = this.formatJSON();
        break;
      case 'html':
        content = this.formatHTML();
        break;
    }

    writeFileSync(filePath, content, 'utf-8');

    return filePath;
  }
}

/**
 * Helper function to generate coverage report
 */
export async function generateCoverageReport(
  config?: CoverageReportConfig,
  format: 'markdown' | 'json' | 'html' = 'markdown'
): Promise<string> {
  const analyzer = new CoverageAnalyzer(config);
  await analyzer.loadCoverage();

  const formatter = new CoverageReportFormatter(analyzer);
  return formatter.saveReport(format);
}

/**
 * Coverage assertions
 */
export class CoverageAssertions {
  /**
   * Assert that coverage meets thresholds
   */
  static assertMeetsThresholds(analyzer: CoverageAnalyzer): void {
    if (!analyzer.meetsThresholds()) {
      const overall = analyzer.getOverallCoverage();
      throw new Error(
        `Coverage does not meet thresholds:\n` +
          `Lines: ${overall.lines.percentage.toFixed(2)}%\n` +
          `Functions: ${overall.functions.percentage.toFixed(2)}%\n` +
          `Branches: ${overall.branches.percentage.toFixed(2)}%\n` +
          `Statements: ${overall.statements.percentage.toFixed(2)}%`
      );
    }
  }

  /**
   * Assert that overall coverage is above a threshold
   */
  static assertMinCoverage(analyzer: CoverageAnalyzer, minPercentage: number): void {
    const overall = analyzer.getOverallCoverage();

    if (
      overall.lines.percentage < minPercentage ||
      overall.functions.percentage < minPercentage ||
      overall.branches.percentage < minPercentage ||
      overall.statements.percentage < minPercentage
    ) {
      throw new Error(
        `Expected coverage to be at least ${minPercentage}%, but got:\n` +
          `Lines: ${overall.lines.percentage.toFixed(2)}%\n` +
          `Functions: ${overall.functions.percentage.toFixed(2)}%\n` +
          `Branches: ${overall.branches.percentage.toFixed(2)}%\n` +
          `Statements: ${overall.statements.percentage.toFixed(2)}%`
      );
    }
  }
}
