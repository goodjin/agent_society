#!/usr/bin/env bun
/**
 * 综合质量报告脚本
 *
 * 功能：
 * - 汇总所有质量检查结果
 * - 生成综合报告
 * - 提供改进建议
 *
 * 使用方法：
 * bun run scripts/quality-report.ts
 */

interface Section {
  name: string;
  status: 'pass' | 'fail' | 'warn';
  score: number;
  details: string[];
}

interface QualityReport {
  timestamp: string;
  overallScore: number;
  sections: Section[];
  recommendations: string[];
}

/**
 * 运行并捕获命令输出
 */
async function runCommand(cmd: string): Promise<{ stdout: string; code: number }> {
  try {
    const process = Bun.spawn(['sh', '-c', cmd], {
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const stdout = await new Response(process.stdout).text();
    const code = await process.exited;

    return { stdout, code };
  } catch (error: any) {
    return { stdout: error.message || 'Error', code: 1 };
  }
}

/**
 * 检查代码风格
 */
async function checkCodeStyle(): Promise<Section> {
  console.log('📝 Checking code style...');

  const result = await runCommand('npm run format:check');

  return {
    name: 'Code Style',
    status: result.code === 0 ? 'pass' : 'fail',
    score: result.code === 0 ? 100 : 50,
    details: result.code === 0
      ? ['Code formatting is consistent']
      : ['Code formatting issues detected. Run "npm run format:fix"'],
  };
}

/**
 * 检查类型安全
 */
async function checkTypeSafety(): Promise<Section> {
  console.log('🔍 Checking type safety...');

  const result = await runCommand('npm run type-check');

  return {
    name: 'Type Safety',
    status: result.code === 0 ? 'pass' : 'fail',
    score: result.code === 0 ? 100 : 0,
    details: result.code === 0
      ? ['No type errors found']
      : ['Type errors detected. Run "npm run type-check" for details'],
  };
}

/**
 * 检查测试覆盖率
 */
async function checkTestCoverage(): Promise<Section> {
  console.log('🧪 Checking test coverage...');

  const result = await runCommand('npm run test:coverage:check');

  let score = 0;
  let details: string[] = [];

  if (result.code === 0) {
    score = 100;
    details = ['Test coverage meets requirements'];
  } else {
    score = 50;
    details = ['Test coverage below threshold. Run "npm run test:coverage" for details'];
  }

  return {
    name: 'Test Coverage',
    status: result.code === 0 ? 'pass' : 'warn',
    score,
    details,
  };
}

/**
 * 检查构建状态
 */
async function checkBuildStatus(): Promise<Section> {
  console.log('📦 Checking build status...');

  const result = await runCommand('npm run build');

  return {
    name: 'Build Status',
    status: result.code === 0 ? 'pass' : 'fail',
    score: result.code === 0 ? 100 : 0,
    details: result.code === 0
      ? ['Project builds successfully']
      : ['Build failed. Check error messages for details'],
  };
}

/**
 * 检查代码质量
 */
async function checkCodeQuality(): Promise<Section> {
  console.log('🔎 Checking code quality...');

  const result = await runCommand('bun run scripts/code-quality.ts');

  let score = 0;
  let details: string[] = [];

  if (result.code === 0) {
    score = 100;
    details = ['Code quality is good'];
  } else {
    score = 50;
    details = ['Code quality issues detected. Run "bun run scripts/code-quality.ts" for details'];
  }

  return {
    name: 'Code Quality',
    status: result.code === 0 ? 'pass' : 'warn',
    score,
    details,
  };
}

/**
 * 检查依赖状态
 */
async function checkDependencyStatus(): Promise<Section> {
  console.log('📚 Checking dependencies...');

  const result = await runCommand('bun run scripts/check-deps.ts');

  let score = 0;
  let details: string[] = [];

  if (result.code === 0) {
    score = 100;
    details = ['Dependencies are up to date and secure'];
  } else {
    score = 50;
    details = ['Dependency issues detected. Run "bun run scripts/check-deps.ts" for details'];
  }

  return {
    name: 'Dependencies',
    status: result.code === 0 ? 'pass' : 'warn',
    score,
    details,
  };
}

/**
 * 生成建议
 */
function generateRecommendations(sections: Section[]): string[] {
  const recommendations: string[] = [];

  sections.forEach((section) => {
    if (section.status === 'fail' || section.status === 'warn') {
      section.details.forEach((detail) => {
        recommendations.push(detail);
      });
    }
  });

  if (recommendations.length === 0) {
    recommendations.push('All quality checks passed! Keep up the good work!');
  }

  return recommendations;
}

/**
 * 打印报告
 */
function printReport(report: QualityReport) {
  console.log('\n' + '='.repeat(70));
  console.log('📊 COMPREHENSIVE QUALITY REPORT');
  console.log('='.repeat(70));
  console.log(`\nGenerated: ${report.timestamp}`);
  console.log(`Overall Score: ${report.overallScore}/100`);
  console.log(`Status: ${report.overallScore >= 80 ? '✅ PASS' : report.overallScore >= 60 ? '⚠️  WARN' : '❌ FAIL'}`);

  console.log('\n' + '-'.repeat(70));
  console.log('📋 Section Details:');
  console.log('-'.repeat(70));

  report.sections.forEach((section) => {
    const statusIcon = section.status === 'pass' ? '✅' : section.status === 'warn' ? '⚠️' : '❌';
    console.log(`\n${statusIcon} ${section.name}: ${section.score}/100`);

    section.details.forEach((detail) => {
      console.log(`   • ${detail}`);
    });
  });

  console.log('\n' + '-'.repeat(70));
  console.log('💡 Recommendations:');
  console.log('-'.repeat(70));

  report.recommendations.forEach((rec, i) => {
    console.log(`${i + 1}. ${rec}`);
  });

  console.log('\n' + '='.repeat(70));
}

/**
 * 主函数
 */
async function main() {
  console.log('🔍 Generating comprehensive quality report...\n');

  const sections: Section[] = [];

  // 运行所有检查
  sections.push(await checkCodeStyle());
  sections.push(await checkTypeSafety());
  sections.push(await checkTestCoverage());
  sections.push(await checkBuildStatus());
  sections.push(await checkCodeQuality());
  sections.push(await checkDependencyStatus());

  // 计算总分
  const totalScore = sections.reduce((sum, s) => sum + s.score, 0);
  const overallScore = Math.round(totalScore / sections.length);

  // 生成建议
  const recommendations = generateRecommendations(sections);

  // 创建报告
  const report: QualityReport = {
    timestamp: new Date().toISOString(),
    overallScore,
    sections,
    recommendations,
  };

  // 打印报告
  printReport(report);

  // 根据分数决定退出码
  process.exit(overallScore >= 60 ? 0 : 1);
}

main();
