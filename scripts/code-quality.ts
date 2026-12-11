#!/usr/bin/env bun
/**
 * 代码质量检查脚本
 *
 * 功能：
 * - 检查代码复杂度
 * - 检查代码重复
 * - 检查代码风格一致性
 * - 生成质量报告
 *
 * 使用方法：
 * bun run scripts/code-quality.ts
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';

interface FileMetrics {
  path: string;
  lines: number;
  functions: number;
  complexity: number;
  duplicates: number;
}

interface QualityReport {
  totalFiles: number;
  totalLines: number;
  avgComplexity: number;
  totalDuplicates: number;
  issues: string[];
}

/**
 * 递归获取所有 TypeScript 文件
 */
function getTypeScriptFiles(dir: string, fileList: string[] = []): string[] {
  const files = readdirSync(dir);

  files.forEach((file) => {
    const filePath = join(dir, file);
    const stat = statSync(filePath);

    if (stat.isDirectory()) {
      fileList = getTypeScriptFiles(filePath, fileList);
    } else if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
      fileList.push(filePath);
    }
  });

  return fileList;
}

/**
 * 计算代码复杂度（简化版）
 */
function calculateComplexity(content: string): number {
  let complexity = 1; // 基础复杂度

  // 增加复杂度的关键字
  const complexityKeywords = [
    'if',
    'else',
    'for',
    'while',
    'case',
    'catch',
    'switch',
    '&&',
    '||',
    '?',
  ];

  complexityKeywords.forEach((keyword) => {
    const regex = new RegExp(`\\b${keyword}\\b`, 'g');
    const matches = content.match(regex);
    if (matches) {
      complexity += matches.length;
    }
  });

  return complexity;
}

/**
 * 统计函数数量
 */
function countFunctions(content: string): number {
  // 匹配函数声明
  const functionRegex = /\b(function\s+\w+|const\s+\w+\s*=\s*(?:async\s+)?\(?[\w\s,]*\)?\s*=>|class\s+\w+|interface\s+\w+)/g;
  const matches = content.match(functionRegex);
  return matches ? matches.length : 0;
}

/**
 * 检测代码重复（简化版）
 */
function detectDuplicates(content: string): number {
  const lines = content.split('\n').filter((line) => line.trim().length > 10);
  const lineMap = new Map<string, number>();
  let duplicates = 0;

  lines.forEach((line) => {
    const trimmed = line.trim();
    const count = lineMap.get(trimmed) || 0;
    if (count > 0) {
      duplicates++;
    }
    lineMap.set(trimmed, count + 1);
  });

  return duplicates;
}

/**
 * 分析单个文件
 */
function analyzeFile(filePath: string): FileMetrics {
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split('\n').length;
  const functions = countFunctions(content);
  const complexity = calculateComplexity(content);
  const duplicates = detectDuplicates(content);

  return {
    path: filePath,
    lines,
    functions,
    complexity,
    duplicates,
  };
}

/**
 * 生成质量报告
 */
function generateReport(metrics: FileMetrics[]): QualityReport {
  const totalFiles = metrics.length;
  const totalLines = metrics.reduce((sum, m) => sum + m.lines, 0);
  const avgComplexity =
    metrics.reduce((sum, m) => sum + m.complexity, 0) / totalFiles;
  const totalDuplicates = metrics.reduce((sum, m) => sum + m.duplicates, 0);

  const issues: string[] = [];

  // 检查高复杂度文件
  const highComplexityFiles = metrics.filter((m) => m.complexity > 50);
  if (highComplexityFiles.length > 0) {
    issues.push(
      `Found ${highComplexityFiles.length} files with high complexity (>50):`
    );
    highComplexityFiles.forEach((f) => {
      issues.push(`  - ${f.path}: ${f.complexity}`);
    });
  }

  // 检查大文件
  const largeFiles = metrics.filter((m) => m.lines > 500);
  if (largeFiles.length > 0) {
    issues.push(`Found ${largeFiles.length} large files (>500 lines):`);
    largeFiles.forEach((f) => {
      issues.push(`  - ${f.path}: ${f.lines} lines`);
    });
  }

  // 检查重复代码
  if (totalDuplicates > 0) {
    issues.push(`Found ${totalDuplicates} duplicate lines across all files`);
  }

  return {
    totalFiles,
    totalLines,
    avgComplexity,
    totalDuplicates,
    issues,
  };
}

/**
 * 主函数
 */
async function main() {
  console.log('🔍 Analyzing code quality...\n');

  const srcPath = resolve(process.cwd(), 'src');
  const testPath = resolve(process.cwd(), 'test');

  console.log('Scanning directories...');
  const srcFiles = getTypeScriptFiles(srcPath);
  const testFiles = getTypeScriptFiles(testPath);

  console.log(`Found ${srcFiles.length} source files`);
  console.log(`Found ${testFiles.length} test files\n`);

  console.log('Analyzing files...');
  const allFiles = [...srcFiles, ...testFiles];
  const metrics = allFiles.map(analyzeFile);

  console.log('Generating report...\n');
  const report = generateReport(metrics);

  // 打印报告
  console.log('='.repeat(60));
  console.log('📊 Code Quality Report');
  console.log('='.repeat(60));
  console.log(`\nTotal Files: ${report.totalFiles}`);
  console.log(`Total Lines: ${report.totalLines}`);
  console.log(`Average Complexity: ${report.avgComplexity.toFixed(2)}`);
  console.log(`Total Duplicates: ${report.totalDuplicates}`);

  if (report.issues.length > 0) {
    console.log('\n' + '='.repeat(60));
    console.log('⚠️  Issues Found:');
    console.log('='.repeat(60));
    report.issues.forEach((issue) => console.log(issue));
  }

  console.log('='.repeat(60));
  console.log();

  // 评估质量
  let qualityScore = 100;
  if (report.avgComplexity > 30) qualityScore -= 20;
  if (report.avgComplexity > 50) qualityScore -= 20;
  if (report.totalDuplicates > 100) qualityScore -= 10;
  if (report.totalDuplicates > 500) qualityScore -= 20;

  if (qualityScore >= 80) {
    console.log(`✅ Code quality score: ${qualityScore}/100 (Good)`);
    process.exit(0);
  } else if (qualityScore >= 60) {
    console.log(`⚠️  Code quality score: ${qualityScore}/100 (Fair)`);
    process.exit(0);
  } else {
    console.log(`❌ Code quality score: ${qualityScore}/100 (Poor)`);
    process.exit(1);
  }
}

main();
