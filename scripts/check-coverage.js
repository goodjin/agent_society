#!/usr/bin/env bun
/**
 * 测试覆盖率检查脚本
 *
 * 功能：
 * - 解析 LCOV 覆盖率报告
 * - 输出全局覆盖率和 PRD 核心模块覆盖率
 * - 支持 report 模式生成非阻塞基线
 * - 支持 enforce 模式按阈值失败
 *
 * 使用方法：
 * bun run scripts/check-coverage.js [--mode=report|enforce] [--threshold=80] [--lcov-file=coverage/lcov.info]
 */

import { existsSync, readFileSync } from 'fs';
import { relative, resolve } from 'path';
import { PRD_CORE_COVERAGE_THRESHOLD, PRD_CORE_MODULES } from './coverage-baseline.js';

const DEFAULT_THRESHOLD = PRD_CORE_COVERAGE_THRESHOLD;
const DEFAULT_LCOV_FILE = 'coverage/lcov.info';
const DEFAULT_MODE = 'enforce';

function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    mode: DEFAULT_MODE,
    threshold: DEFAULT_THRESHOLD,
    lcovFile: DEFAULT_LCOV_FILE,
  };

  for (const arg of args) {
    if (arg.startsWith('--mode=')) {
      const mode = arg.split('=')[1];
      if (!['report', 'enforce'].includes(mode)) {
        console.error(`不支持的覆盖率模式: ${mode}`);
        process.exit(1);
      }
      config.mode = mode;
    } else if (arg.startsWith('--threshold=')) {
      config.threshold = parseFloat(arg.split('=')[1]);
    } else if (arg.startsWith('--lcov-file=')) {
      config.lcovFile = arg.split('=')[1];
    }
  }

  return config;
}

function createEmptyStats() {
  return {
    lines: { total: 0, covered: 0, percentage: 0 },
    functions: { total: 0, covered: 0, percentage: 0 },
    branches: { total: 0, covered: 0, percentage: 0 },
  };
}

function finalizeStats(stats) {
  stats.lines.percentage =
    stats.lines.total > 0 ? (stats.lines.covered / stats.lines.total) * 100 : 0;
  stats.functions.percentage =
    stats.functions.total > 0 ? (stats.functions.covered / stats.functions.total) * 100 : 0;
  stats.branches.percentage =
    stats.branches.total > 0 ? (stats.branches.covered / stats.branches.total) * 100 : 0;
  return stats;
}

function addStats(target, source) {
  target.lines.total += source.lines.total;
  target.lines.covered += source.lines.covered;
  target.functions.total += source.functions.total;
  target.functions.covered += source.functions.covered;
  target.branches.total += source.branches.total;
  target.branches.covered += source.branches.covered;
  return finalizeStats(target);
}

function normalizeSourceFile(sourceFile) {
  const normalized = sourceFile.replaceAll('\\', '/');
  const cwd = process.cwd().replaceAll('\\', '/');

  if (normalized.startsWith(`${cwd}/`)) {
    return relative(cwd, normalized).replaceAll('\\', '/');
  }

  return normalized.replace(/^\.\//, '');
}

function createEmptyLcovResult(reason) {
  return {
    totals: createEmptyStats(),
    records: [],
    missing: true,
    reason,
  };
}

function parseLcov(lcovPath, mode) {
  if (!existsSync(lcovPath)) {
    const message = `LCOV 文件不存在: ${lcovPath}`;
    if (mode === 'report') {
      console.warn(message);
      return createEmptyLcovResult(message);
    }
    console.error(message);
    process.exit(1);
  }

  const content = readFileSync(lcovPath, 'utf8');
  const records = [];
  let current = null;

  for (const line of content.split('\n')) {
    if (line.startsWith('SF:')) {
      current = {
        file: normalizeSourceFile(line.substring(3)),
        stats: createEmptyStats(),
      };
    } else if (line === 'end_of_record') {
      if (current) {
        records.push({ ...current, stats: finalizeStats(current.stats) });
      }
      current = null;
    } else if (current && line.startsWith('LF:')) {
      current.stats.lines.total += Number.parseInt(line.substring(3), 10);
    } else if (current && line.startsWith('LH:')) {
      current.stats.lines.covered += Number.parseInt(line.substring(3), 10);
    } else if (current && line.startsWith('FNF:')) {
      current.stats.functions.total += Number.parseInt(line.substring(4), 10);
    } else if (current && line.startsWith('FNH:')) {
      current.stats.functions.covered += Number.parseInt(line.substring(4), 10);
    } else if (current && line.startsWith('BRF:')) {
      current.stats.branches.total += Number.parseInt(line.substring(4), 10);
    } else if (current && line.startsWith('BRH:')) {
      current.stats.branches.covered += Number.parseInt(line.substring(4), 10);
    }
  }

  const totals = records.reduce((acc, record) => addStats(acc, record.stats), createEmptyStats());

  return {
    totals: finalizeStats(totals),
    records,
    missing: false,
    reason: '',
  };
}

function calculateOverallCoverage(stats) {
  const lineWeight = 0.5;
  const functionWeight = 0.3;
  const branchWeight = 0.2;

  return (
    stats.lines.percentage * lineWeight +
    stats.functions.percentage * functionWeight +
    stats.branches.percentage * branchWeight
  );
}

function formatPercentage(percentage) {
  return `${percentage.toFixed(2)}%`;
}

function matchesModule(file, module) {
  return module.paths.some((pathPrefix) =>
    pathPrefix.endsWith('/') ? file.startsWith(pathPrefix) : file === pathPrefix
  );
}

function matchesPath(file, pathPrefix) {
  return pathPrefix.endsWith('/') ? file.startsWith(pathPrefix) : file === pathPrefix;
}

function findMissingPaths(records, module) {
  return module.paths.filter(
    (pathPrefix) => !records.some((record) => matchesPath(record.file, pathPrefix))
  );
}

function calculateModuleCoverage(records) {
  return PRD_CORE_MODULES.map((module) => {
    const moduleRecords = records.filter((record) => matchesModule(record.file, module));
    const missingPaths = findMissingPaths(records, module);
    const stats = moduleRecords.reduce(
      (acc, record) => addStats(acc, record.stats),
      createEmptyStats()
    );
    const finalized = finalizeStats(stats);

    return {
      ...module,
      files: moduleRecords.map((record) => record.file).sort(),
      missingPaths,
      stats: finalized,
      overall: calculateOverallCoverage(finalized),
    };
  });
}

function calculateCoreCoverage(moduleCoverage) {
  return moduleCoverage.reduce((acc, module) => addStats(acc, module.stats), createEmptyStats());
}

function printStats(label, stats, overall) {
  console.log(label);
  console.log(
    `  行覆盖率: ${stats.lines.covered} / ${stats.lines.total} (${formatPercentage(stats.lines.percentage)})`
  );
  console.log(
    `  函数覆盖率: ${stats.functions.covered} / ${stats.functions.total} (${formatPercentage(stats.functions.percentage)})`
  );
  console.log(
    `  分支覆盖率: ${stats.branches.covered} / ${stats.branches.total} (${formatPercentage(stats.branches.percentage)})`
  );
  console.log(`  加权覆盖率: ${formatPercentage(overall)}`);
}

function generateReport(lcovResult, threshold, mode) {
  const totalOverall = calculateOverallCoverage(lcovResult.totals);
  const moduleCoverage = calculateModuleCoverage(lcovResult.records);
  const coreStats = finalizeStats(calculateCoreCoverage(moduleCoverage));
  const coreOverall = calculateOverallCoverage(coreStats);
  const failingCoreModules = moduleCoverage.filter(
    (module) =>
      module.missingPaths.length > 0 ||
      module.stats.lines.total === 0 ||
      module.overall <= threshold
  );
  const missingPathCount = moduleCoverage.reduce(
    (count, module) => count + module.missingPaths.length,
    0
  );
  const passed = coreOverall > threshold && failingCoreModules.length === 0;

  console.log('\n============================================================');
  console.log('测试覆盖率报告');
  console.log('============================================================');
  console.log(`模式: ${mode}`);
  console.log(`阈值: >${threshold}%`);
  if (lcovResult.missing) {
    console.log(`LCOV 状态: missing (${lcovResult.reason})`);
  }
  console.log();

  printStats('全局覆盖率:', lcovResult.totals, totalOverall);
  console.log();
  printStats('PRD 核心模块覆盖率:', coreStats, coreOverall);

  console.log();
  console.log('PRD 核心模块明细:');
  for (const module of moduleCoverage) {
    const status =
      module.missingPaths.length > 0
        ? 'missing-path'
        : module.stats.lines.total === 0
          ? 'no-data'
          : module.overall > threshold
            ? 'pass'
            : 'below-threshold';
    console.log(
      `  - ${module.id} (${module.refs.join(', ')}): ${formatPercentage(module.overall)} / ${status}`
    );
    console.log(`    路径: ${module.paths.join(', ')}`);
    if (module.files.length > 0) {
      console.log(`    LCOV 文件数: ${module.files.length}`);
    }
    if (module.missingPaths.length > 0) {
      console.log(`    Missing paths: ${module.missingPaths.join(', ')}`);
    }
  }

  console.log();
  if (missingPathCount === 0) {
    console.log('Missing paths: 无');
  } else {
    console.log('Missing paths:');
    for (const module of moduleCoverage) {
      for (const missingPath of module.missingPaths) {
        console.log(`  - ${module.id}: ${missingPath}`);
      }
    }
  }

  console.log();
  if (failingCoreModules.length === 0) {
    console.log('核心模块缺口: 无');
  } else {
    console.log('核心模块缺口:');
    for (const module of failingCoreModules) {
      const reason =
        module.missingPaths.length > 0
          ? '存在 missing path'
          : module.stats.lines.total === 0
            ? 'LCOV 中无覆盖数据'
            : '未超过阈值';
      console.log(`  - ${module.id}: ${formatPercentage(module.overall)} (${reason})`);
    }
  }

  console.log('============================================================');

  if (mode === 'report') {
    if (passed) {
      console.log(`报告模式完成: PRD 核心覆盖率超过 ${threshold}% 口径。`);
    } else {
      console.log(`报告模式完成: PRD 核心覆盖率尚未超过 ${threshold}% 口径，不阻塞后续任务。`);
    }
    process.exit(0);
  }

  if (passed) {
    console.log(`覆盖率检查通过: PRD 核心覆盖率超过 ${threshold}% 口径。`);
    process.exit(0);
  }

  console.log(`覆盖率检查失败: PRD 核心覆盖率未超过 ${threshold}% 口径，或存在 missing path。`);
  process.exit(1);
}

function main() {
  const config = parseArgs();
  const lcovPath = resolve(config.lcovFile);

  console.log('检查测试覆盖率...');
  console.log(`LCOV 文件: ${config.lcovFile}`);
  console.log(`覆盖率阈值: >${config.threshold}%`);
  console.log(`模式: ${config.mode}`);

  const lcovResult = parseLcov(lcovPath, config.mode);
  generateReport(lcovResult, config.threshold, config.mode);
}

main();
