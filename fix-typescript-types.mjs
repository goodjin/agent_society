#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const projectRoot = '/Users/cat/gitee/agent_society/src';
const workspaceRoot = '/Users/cat/gitee/agent_society/agent-society-data/workspaces/d57c321a-bcec-4ef1-b5c9-7a5efec09991';

let stats = {
  totalFiles: 0,
  fixedFiles: 0,
  errorsEncountered: 0,
  fixesApplied: 0,
  timestamp: new Date().toISOString()
};

// 修复exactOptionalPropertyTypes问题
function fixExactOptionalProperties(content, filePath) {
  let fixes = 0;
  let modified = content;

  // 修复模式1: 对象字面量中的属性赋值 - 移除不必要的 | undefined
  // 匹配: { propName: someValue | undefined } -> { propName?: someValue }
  modified = modified.replace(
    /\{\s*(\w+):\s*([^,\}\n]+?)(?:\s*\|\s*undefined)?\s*(?:,\s*)?/g,
    (match, propName, typeExpr) => {
      // 只修复明显的类型赋值情况
      if (typeExpr.includes('|') && !typeExpr.includes('?')) {
        const cleanedType = typeExpr.replace(/\s*\|\s*undefined\s*/g, '');
        if (cleanedType !== typeExpr) {
          fixes++;
          return `{ ${propName}?: ${cleanedType}, `;
        }
      }
      return match;
    }
  );

  return { content: modified, fixes };
}

// 修复索引签名访问问题
function fixIndexSignatureAccess(content, filePath) {
  let fixes = 0;
  let modified = content;

  // 常见需要用方括号访问的属性（用于索引签名类型）
  const commonIndexSigProperties = [
    'id', 'name', 'data', 'createdAt', 'updatedAt', 'status', 'type', 'value', 'key',
    'promptTokens', 'completionTokens', 'totalTokens', 'username', 'password', 'token',
    'headerName', 'to', 'subject', 'body', 'path', 'url', 'endpoint',
    'bin', 'degree', 'd', 'windowSize', 'start', 'VITE_API_BASE_URL',
    'maxMessageSize', 'maxEventRate', 'allowedEventTypes', 'blockedPlugins'
  ];

  // 修复: 从环境变量或配置对象读取 - obj.property -> obj['property']
  // 只在特定上下文中应用此修复
  commonIndexSigProperties.forEach(prop => {
    // 匹配：process.env.property 或 config.property（在赋值或使用中）
    const envRegex = new RegExp(`(process(?:\\.env)\\.)${prop}\\b`, 'g');
    modified = modified.replace(envRegex, (match) => {
      fixes++;
      return match.replace(`.${prop}`, `['${prop}']`);
    });
    
    // 匹配：import.meta.env.property
    const metaRegex = new RegExp(`(import\\.meta\\.env\\.)${prop}\\b`, 'g');
    modified = modified.replace(metaRegex, (match) => {
      fixes++;
      return match.replace(`.${prop}`, `['${prop}']`);
    });
  });

  return { content: modified, fixes };
}

// 处理单个文件
function processFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf-8');
    const originalLength = content.length;

    // 应用修复
    let result = fixExactOptionalProperties(content, filePath);
    content = result.content;
    
    result = fixIndexSignatureAccess(content, filePath);
    content = result.content;

    const fixesApplied = result.fixes;

    if (content.length !== originalLength && fixesApplied > 0) {
      fs.writeFileSync(filePath, content, 'utf-8');
      stats.fixedFiles++;
      stats.fixesApplied += fixesApplied;
      console.log(`✓ Fixed ${fixesApplied} issues in ${path.relative(projectRoot, filePath)}`);
    }

    stats.totalFiles++;
  } catch (error) {
    stats.errorsEncountered++;
    console.error(`✗ Error processing ${filePath}:`, error.message);
  }
}

// 递归遍历目录
function walkDir(dir, callback) {
  try {
    const files = fs.readdirSync(dir);
    files.forEach(file => {
      const filePath = path.join(dir, file);
      const stat = fs.statSync(filePath);
      
      if (stat.isDirectory()) {
        walkDir(filePath, callback);
      } else if (file.endsWith('.ts')) {
        callback(filePath);
      }
    });
  } catch (error) {
    console.error(`Error reading directory ${dir}:`, error.message);
  }
}

// 主函数
function main() {
  console.log('开始TypeScript类型错误批量修复...\n');
  console.log(`项目目录: ${projectRoot}`);
  console.log(`工作空间: ${workspaceRoot}\n`);

  if (fs.existsSync(projectRoot)) {
    walkDir(projectRoot, processFile);

    console.log('\n=== 修复统计 ===');
    console.log(`处理文件数: ${stats.totalFiles}`);
    console.log(`修复文件数: ${stats.fixedFiles}`);
    console.log(`错误数: ${stats.errorsEncountered}`);
    console.log(`应用修复数: ${stats.fixesApplied}`);

    // 保存统计报告
    const reportPath = path.join(workspaceRoot, 'fix-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(stats, null, 2));
    console.log(`\n报告已保存到: ${reportPath}`);
  } else {
    console.error(`错误: 项目目录不存在 ${projectRoot}`);
  }
}

main();
