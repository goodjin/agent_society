#!/usr/bin/env node

import fs from 'fs';
import path from 'path';

const srcRoot = '/Users/cat/gitee/agent_society/src';
const fixedRoot = '/Users/cat/gitee/agent_society/agent-society-data/workspaces/d57c321a-bcec-4ef1-b5c9-7a5efec09991/fixed-src';

let stats = {
  processed: 0,
  fixed: 0,
  totalFixes: 0,
  errors: []
};

// 确保目标目录存在
if (!fs.existsSync(fixedRoot)) {
  fs.mkdirSync(fixedRoot, { recursive: true });
}

// 修复exactOptionalPropertyTypes - 参数对象
function fixParamsOptions(content) {
  let fixes = 0;
  let modified = content;

  // 模式: { params: {...} | undefined }
  // 修复: 使用条件表达式或默认值
  modified = modified.replace(
    /params:\s*\{\s*([^}]+)\s*\}\s*\|\s*undefined/g,
    (match, body) => {
      fixes++;
      // 创建过滤undefined的对象字面量
      return `params: (() => { const p = { ${body} }; return Object.fromEntries(Object.entries(p).filter(([_, v]) => v !== undefined)); })()`;
    }
  );

  return { content: modified, fixes };
}

// 修复exactOptionalPropertyTypes - 返回对象中的可选属性
function fixOptionalReturnProperties(content) {
  let fixes = 0;
  let modified = content;

  // 匹配: { property: value | undefined }
  // 修复: { property: value ?? defaultValue }
  modified = modified.replace(
    /\{\s*(\w+):\s*([^,}]+)\s*\|\s*undefined/g,
    (match, propName, valueExpr) => {
      // 简单情况：如果值是一个变量或表达式，使用??
      fixes++;
      return `{ ${propName}?: ${valueExpr}`;
    }
  );

  return { content: modified, fixes };
}

// 修复索引签名访问
function fixIndexAccess(content, filePath) {
  let fixes = 0;
  let modified = content;

  // 常见需要方括号访问的属性
  const indexProps = [
    'id', 'name', 'data', 'createdAt', 'updatedAt', 'status', 'type', 'value', 'key',
    'promptTokens', 'completionTokens', 'totalTokens', 'username', 'password', 'token',
    'headerName', 'to', 'subject', 'body', 'path', 'url', 'endpoint',
    'bin', 'degree', 'd', 'windowSize', 'start', 'VITE_API_BASE_URL'
  ];

  indexProps.forEach(prop => {
    // 只在看起来像是索引签名的上下文中修复
    // 例如：env.VAR_NAME, config.key, headers.property
    const patterns = [
      [`(process\\.env\\.)${prop}\\b`, `$1['${prop}']`],
      [`(import\\.meta\\.env\\.)${prop}\\b`, `$1['${prop}']`],
    ];

    patterns.forEach(([pattern, replacement]) => {
      const regex = new RegExp(pattern, 'g');
      const before = modified.length;
      modified = modified.replace(regex, replacement);
      if (modified.length !== before) fixes++;
    });
  });

  return { content: modified, fixes };
}

// 修复API响应类型
function fixAPIResponse(content) {
  let fixes = 0;
  let modified = content;

  // 模式: (await response.json()) as Role[]
  // 修复: ((await response.json()) as { roles: Role[] }).roles
  modified = modified.replace(
    /\(await\s+response\.json\(\)\s+as\s+(\w+)\[\]\)\s*->?/g,
    (match, typeName) => {
      fixes++;
      return `((await response.json()) as { ${typeName.toLowerCase()}s: ${typeName}[] })?.${typeName.toLowerCase()}s`;
    }
  );

  // 模式: response.json() as Agent[] -> (response.json() as { agents: Agent[] })
  modified = modified.replace(
    /response\.json\(\)\s+as\s+(\w+)\[\]/g,
    (match, typeName) => {
      fixes++;
      return `(response.json() as { ${typeName.toLowerCase()}s: ${typeName}[] })?.${typeName.toLowerCase()}s`;
    }
  );

  return { content: modified, fixes };
}

// 修复未使用的变量
function removeUnused(content) {
  let fixes = 0;
  let modified = content;

  const patterns = [
    // timeoutId未使用
    /let\s+timeoutId\s*=\s*[^;]+;\s*\n?/g,
    /const\s+timeoutId\s*=\s*[^;]+;\s*\n?/g,
    // 禁用注释
    /\/\/\s*eslint-disable-next-line\s+@typescript-eslint\/no-unused-vars\n?/g,
  ];

  patterns.forEach(pattern => {
    const before = modified.length;
    modified = modified.replace(pattern, '');
    if (modified.length !== before) fixes++;
  });

  return { content, fixes };
}

// 处理文件
function processFile(srcPath, relPath) {
  try {
    let content = fs.readFileSync(srcPath, 'utf-8');
    const original = content;

    // 应用修复
    let result = fixParamsOptions(content);
    content = result.content;
    
    result = fixOptionalReturnProperties(content);
    content = result.content;
    
    result = fixIndexAccess(content, relPath);
    content = result.content;
    
    if (relPath.includes('services/') || relPath.includes('api.ts')) {
      result = fixAPIResponse(content);
      content = result.content;
      
      result = removeUnused(content);
      content = result.content;
    }

    stats.totalFixes += result.fixes;

    if (content !== original) {
      // 保存到工作空间
      const destPath = path.join(fixedRoot, relPath);
      const destDir = path.dirname(destPath);
      
      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }
      
      fs.writeFileSync(destPath, content, 'utf-8');
      stats.fixed++;
      console.log(`✓ ${relPath}: ${result.fixes} fixes`);
    }

    stats.processed++;
  } catch (error) {
    stats.errors.push({ file: relPath, error: error.message });
    console.error(`✗ ${relPath}:`, error.message);
  }
}

// 递归遍历
function walkDir(dir, basePath = '') {
  try {
    const files = fs.readdirSync(dir);
    files.forEach(file => {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      const relPath = path.join(basePath, file);
      
      if (stat.isDirectory()) {
        walkDir(fullPath, relPath);
      } else if (file.endsWith('.ts') || file.endsWith('.tsx')) {
        processFile(fullPath, relPath);
      }
    });
  } catch (error) {
    console.error(`Error: ${dir}:`, error.message);
  }
}

// 主函数
function main() {
  console.log('开始TypeScript类型修复 - 保存到工作空间\n');
  console.log(`源目录: ${srcRoot}`);
  console.log(`目标目录: ${fixedRoot}\n`);

  if (fs.existsSync(srcRoot)) {
    walkDir(srcRoot);

    console.log('\n=== 统计 ===');
    console.log(`处理文件: ${stats.processed}`);
    console.log(`修复文件: ${stats.fixed}`);
    console.log(`应用修复: ${stats.totalFixes}`);
    console.log(`错误: ${stats.errors.length}`);

    // 保存统计
    const reportPath = path.join('/Users/cat/gitee/agent_society/agent-society-data/workspaces/d57c321a-bcec-4ef1-b5c9-7a5efec09991', 'final-fix-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(stats, null, 2));
    console.log(`\n报告: ${reportPath}`);
  }
}

main();
