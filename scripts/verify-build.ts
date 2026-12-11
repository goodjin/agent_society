#!/usr/bin/env bun
/**
 * 构建验证脚本
 *
 * 功能：
 * - 验证构建输出
 * - 检查构建产物完整性
 * - 验证构建大小
 *
 * 使用方法：
 * bun run scripts/verify-build.ts
 */

import { readdirSync, statSync, existsSync } from 'fs';
import { resolve, join } from 'path';

interface BuildStats {
  files: number;
  totalSize: number;
  fileTypes: Record<string, number>;
}

/**
 * 递归读取目录中的所有文件
 */
function getAllFiles(dirPath: string, arrayOfFiles: string[] = []): string[] {
  const files = readdirSync(dirPath);

  files.forEach((file) => {
    const filePath = join(dirPath, file);
    if (statSync(filePath).isDirectory()) {
      arrayOfFiles = getAllFiles(filePath, arrayOfFiles);
    } else {
      arrayOfFiles.push(filePath);
    }
  });

  return arrayOfFiles;
}

/**
 * 分析构建输出
 */
function analyzeBuild(distPath: string): BuildStats {
  if (!existsSync(distPath)) {
    console.error(`❌ Build output directory not found: ${distPath}`);
    process.exit(1);
  }

  const files = getAllFiles(distPath);
  const stats: BuildStats = {
    files: 0,
    totalSize: 0,
    fileTypes: {},
  };

  files.forEach((file) => {
    const stat = statSync(file);
    stats.files++;
    stats.totalSize += stat.size;

    const ext = file.endsWith('.d.ts') ? 'd.ts' : file.split('.').pop() || 'unknown';
    stats.fileTypes[ext] = (stats.fileTypes[ext] || 0) + 1;
  });

  return stats;
}

/**
 * 格式化文件大小
 */
function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }

  return `${size.toFixed(2)} ${units[unitIndex]}`;
}

/**
 * 生成构建报告
 */
function generateReport(stats: BuildStats): boolean {
  console.log('\n' + '='.repeat(60));
  console.log('📦 Build Verification Report');
  console.log('='.repeat(60));

  console.log(`\nTotal Files: ${stats.files}`);
  console.log(`Total Size: ${formatSize(stats.totalSize)}`);

  console.log('\nFile Types:');
  Object.entries(stats.fileTypes)
    .sort(([, a], [, b]) => b - a)
    .forEach(([ext, count]) => {
      const percentage = ((count / stats.files) * 100).toFixed(1);
      console.log(`   .${ext}: ${count} (${percentage}%)`);
    });

  // Validation checks
  console.log('\n' + '='.repeat(60));
  console.log('Validation Checks:');
  console.log('='.repeat(60));

  const checks = [
    {
      name: 'Build output exists',
      passed: stats.files > 0,
    },
    {
      name: 'Build size is reasonable (< 50MB)',
      passed: stats.totalSize < 50 * 1024 * 1024,
    },
    {
      name: 'JavaScript files present',
      passed: (stats.fileTypes['js'] || 0) > 0,
    },
    {
      name: 'TypeScript declaration files present',
      passed: (stats.fileTypes['d.ts'] || 0) > 0,
    },
  ];

  let allPassed = true;
  checks.forEach((check) => {
    const status = check.passed ? '✅ PASS' : '❌ FAIL';
    console.log(`${status}: ${check.name}`);
    if (!check.passed) allPassed = false;
  });

  console.log('='.repeat(60));

  return allPassed;
}

/**
 * 主函数
 */
function main() {
  const distPath = resolve(process.cwd(), 'dist');

  console.log('🔍 Verifying build output...');
  console.log(`Build directory: ${distPath}`);

  const stats = analyzeBuild(distPath);
  const success = generateReport(stats);

  if (success) {
    console.log('\n✅ Build verification passed!');
    process.exit(0);
  } else {
    console.log('\n❌ Build verification failed!');
    process.exit(1);
  }
}

main();
