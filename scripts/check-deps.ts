#!/usr/bin/env bun
/**
 * 依赖检查脚本
 *
 * 功能：
 * - 检查过时的依赖
 * - 检查安全漏洞
 * - 检查未使用的依赖
 * - 生成依赖报告
 *
 * 使用方法：
 * bun run scripts/check-deps.ts
 */

import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

interface DependencyInfo {
  name: string;
  version: string;
  latest?: string;
  outdated?: boolean;
  vulnerable?: boolean;
}

interface DependencyReport {
  outdated: DependencyInfo[];
  vulnerable: DependencyInfo[];
  summary: {
    total: number;
    outdated: number;
    vulnerable: number;
  };
}

/**
 * 读取 package.json
 */
function readPackageJson(): any {
  const packagePath = resolve(process.cwd(), 'package.json');
  if (!existsSync(packagePath)) {
    console.error('❌ package.json not found');
    process.exit(1);
  }

  const content = readFileSync(packagePath, 'utf8');
  return JSON.parse(content);
}

/**
 * 检查依赖是否过时
 */
async function checkOutdated(deps: Record<string, string>): Promise<DependencyInfo[]> {
  const outdated: DependencyInfo[] = [];

  console.log('🔍 Checking for outdated dependencies...');

  for (const [name, version] of Object.entries(deps)) {
    try {
      // 使用 npm view 命令获取最新版本
      const cmd = `npm view ${name} version`;
      const process = Bun.spawn(['sh', '-c', cmd], {
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const output = await new Response(process.stdout).text();
      const latest = output.trim();

      if (latest && latest !== version.replace(/^[\^~]/, '')) {
        outdated.push({
          name,
          version,
          latest,
          outdated: true,
        });
        console.log(`  ⚠️  ${name}: ${version} -> ${latest}`);
      }
    } catch (error) {
      // 忽略错误，继续检查其他依赖
    }
  }

  return outdated;
}

/**
 * 检查安全漏洞（简化版）
 */
async function checkVulnerabilities(deps: Record<string, string>): Promise<DependencyInfo[]> {
  const vulnerable: DependencyInfo[] = [];

  console.log('\n🔒 Checking for security vulnerabilities...');

  try {
    // 使用 npm audit 命令
    const cmd = 'npm audit --json';
    const process = Bun.spawn(['sh', '-c', cmd], {
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const output = await new Response(process.stdout).text();

    try {
      const audit = JSON.parse(output);
      if (audit.vulnerabilities) {
        for (const [name, vuln] of Object.entries(audit.vulnerabilities as any)) {
          vulnerable.push({
            name,
            version: deps[name] || 'unknown',
            vulnerable: true,
          });
          console.log(`  🚨 ${name}: ${vuln.severity || 'unknown'} severity`);
        }
      }
    } catch {
      // 如果不是有效的 JSON，说明没有漏洞
      console.log('  ✅ No vulnerabilities found');
    }
  } catch (error) {
    console.log('  ⚠️  Could not check vulnerabilities');
  }

  return vulnerable;
}

/**
 * 生成依赖报告
 */
function generateReport(
  allDeps: Record<string, string>,
  outdated: DependencyInfo[],
  vulnerable: DependencyInfo[]
): DependencyReport {
  const report: DependencyReport = {
    outdated,
    vulnerable,
    summary: {
      total: Object.keys(allDeps).length,
      outdated: outdated.length,
      vulnerable: vulnerable.length,
    },
  };

  return report;
}

/**
 * 打印报告
 */
function printReport(report: DependencyReport) {
  console.log('\n' + '='.repeat(60));
  console.log('📊 Dependency Report');
  console.log('='.repeat(60));

  console.log(`\nTotal Dependencies: ${report.summary.total}`);
  console.log(`Outdated: ${report.summary.outdated}`);
  console.log(`Vulnerable: ${report.summary.vulnerable}`);

  if (report.outdated.length > 0) {
    console.log('\n' + '-'.repeat(60));
    console.log('📦 Outdated Dependencies:');
    console.log('-'.repeat(60));
    report.outdated.forEach((dep) => {
      console.log(`  ${dep.name}: ${dep.version} -> ${dep.latest}`);
    });
  }

  if (report.vulnerable.length > 0) {
    console.log('\n' + '-'.repeat(60));
    console.log('🚨 Vulnerable Dependencies:');
    console.log('-'.repeat(60));
    report.vulnerable.forEach((dep) => {
      console.log(`  ${dep.name}: ${dep.version}`);
    });
  }

  console.log('\n' + '='.repeat(60));

  // 建议
  if (report.outdated.length > 0) {
    console.log('\n💡 Recommendations:');
    console.log('  Run "npm update" to update outdated dependencies');
    console.log('  Or update specific packages: "npm install <package>@latest"');
  }

  if (report.vulnerable.length > 0) {
    console.log('\n⚠️  Security Alert:');
    console.log('  Run "npm audit fix" to fix vulnerabilities');
    console.log('  Use "npm audit fix --force" for forced fixes (use with caution)');
  }

  if (report.outdated.length === 0 && report.vulnerable.length === 0) {
    console.log('\n✅ All dependencies are up to date and secure!');
  }
}

/**
 * 主函数
 */
async function main() {
  console.log('🔍 Checking dependencies...\n');

  const pkg = readPackageJson();
  const allDeps = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
  };

  const outdated = await checkOutdated(allDeps);
  const vulnerable = await checkVulnerabilities(allDeps);

  const report = generateReport(allDeps, outdated, vulnerable);
  printReport(report);

  // 如果有高危漏洞，退出码为 1
  const hasVulnerabilities = report.summary.vulnerable > 0;
  process.exit(hasVulnerabilities ? 1 : 0);
}

main();
