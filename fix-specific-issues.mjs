#!/usr/bin/env node

import fs from 'fs';
import path from 'path';

const projectRoot = '/Users/cat/gitee/agent_society/src';
const workspaceRoot = '/Users/cat/gitee/agent_society/agent-society-data/workspaces/d57c321a-bcec-4ef1-b5c9-7a5efec09991';

let stats = {
  totalFiles: 0,
  fixedFiles: 0,
  fixes: 0,
  timestamp: new Date().toISOString()
};

// 修复1: params对象的exactOptionalPropertyTypes问题
function fixParamsObject(content) {
  let fixes = 0;
  let modified = content;

  // 匹配: params: { ... } | undefined
  // 转换为: params: undefined ? undefined : { ... }
  // 或者直接使用参数展开来过滤undefined值
  modified = modified.replace(
    /params:\s*(\{[^}]+\}|\[[^\]]+\])\s*\|\s*undefined/g,
    (match, paramsValue) => {
      fixes++;
      return `params: ${paramsValue} !== undefined ? ${paramsValue} : undefined`;
    }
  );

  // 更简单的方式：使用对象过滤来移除undefined属性
  // { params: { ... } } -> { params: Object.fromEntries(Object.entries({ ... }).filter(([_, v]) => v !== undefined)) }
  // 这个替换太复杂，我们先尝试简单修复
  
  return { content: modified, fixes };
}

// 修复2: 索引签名访问 - context_primitives.ts
function fixContextPrimitives(content) {
  let fixes = 0;
  let modified = content;

  // 修复: item.id -> item['id'] 等
  const patterns = [
    [/(\w+)\.id(?![a-zA-Z])/g, "$1['id']"],
    [/(\w+)\.name(?![a-zA-Z])/g, "$1['name']"],
    [/(\w+)\.data(?![a-zA-Z])/g, "$1['data']"],
    [/(\w+)\.createdAt(?![a-zA-Z])/g, "$1['createdAt']"],
    [/(\w+)\.updatedAt(?![a-zA-Z])/g, "$1['updatedAt']"],
    [/(\w+)\.status(?![a-zA-Z])/g, "$1['status']"],
    [/(\w+)\.value(?![a-zA-Z])/g, "$1['value']"],
    [/(\w+)\.type(?![a-zA-Z])/g, "$1['type']"],
  ];

  patterns.forEach(([pattern, replacement]) => {
    const before = modified.length;
    modified = modified.replace(pattern, replacement);
    if (modified.length !== before) fixes++;
  });

  return { content: modified, fixes };
}

// 修复3: API响应类型 - { roles: Role[] } | never[] 不能赋值给 Role[]
function fixAPIResponseType(content) {
  let fixes = 0;
  let modified = content;

  // 模式: const roles = ... as Role[]
  // 修复: const roles = (await ...).roles ?? []
  modified = modified.replace(
    /const\s+(\w+)\s*=\s*(\w+)\s+as\s+(\w+)\[\];/g,
    (match, varName, expr, typeName) => {
      fixes++;
      return `const ${varName} = (${expr} as { roles: ${typeName}[] })?.roles ?? [];`;
    }
  );

  // 模式: (await response.json()) as Role[] -> (await response.json()) as { roles: Role[] }
  modified = modified.replace(
    /await\s+response\.json\(\)\s+as\s+(\w+)\[\];/g,
    (match, typeName) => {
      fixes++;
      return `await response.json() as { roles: ${typeName}[] }`;
    }
  );

  return { content: modified, fixes };
}

// 修复4: 移除未使用的变量
function removeUnusedVars(content) {
  let fixes = 0;
  let modified = content;

  // 移除常见未使用的变量声明
  const unusedPatterns = [
    /let\s+timeoutId\s*=\s*[^;]+;\s*\n?/g,
    /const\s+timeoutId\s*=\s*[^;]+;\s*\n?/g,
    // eslint-disable-next-line comments
    /\/\/\s*eslint-disable-next-line\s+@typescript-eslint\/no-unused-vars\n?/g,
  ];

  unusedPatterns.forEach(pattern => {
    const before = modified.length;
    modified = modified.replace(pattern, '');
    if (modified.length !== before) fixes++;
  });

  return { content: modified, fixes };
}

// 修复5: 重复导出的Message类型
function fixDuplicateExport(content, filePath) {
  if (!filePath.includes('frontend/types/index.ts')) return { content, fixes: 0 };

  let fixes = 0;
  let modified = content;

  // 如果从'./task'导出Message，且已经从其他地方导出，则重命名
  // export type { Message } from './task' -> export type { Message as TaskMessage } from './task'
  modified = modified.replace(
    /export\s+type\s*\{\s*Message\s*\}\s+from\s+['"]\.\/task['"]/g,
    () => {
      fixes++;
      return "export type { Message as TaskMessage } from './task'";
    }
  );

  return { content: modified, fixes };
}

// 处理特定文件
function processSpecificFile(filePath, content) {
  const relativePath = path.relative(projectRoot, filePath);
  
  if (relativePath.includes('context_primitives.ts')) {
    return fixContextPrimitives(content);
  }
  
  if (relativePath.includes('frontend/types/index.ts')) {
    return fixDuplicateExport(content, filePath);
  }
  
  if (relativePath.includes('frontend/services/agentService.ts') || 
      relativePath.includes('frontend/services/taskService.ts')) {
    return fixAPIResponseType(content);
  }
  
  if (relativePath.includes('frontend/services/api.ts')) {
    return removeUnusedVars(content);
  }
  
  if (relativePath.includes('frontend/services/')) {
    return fixParamsObject(content);
  }
  
  return { content, fixes: 0 };
}

// 处理文件
function processFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf-8');
    const original = content;

    const result = processSpecificFile(filePath, content);
    content = result.content;

    if (content !== original) {
      fs.writeFileSync(filePath, content, 'utf-8');
      stats.fixedFiles++;
      stats.fixes += result.fixes;
      console.log(`✓ ${path.relative(projectRoot, filePath)}: ${result.fixes} fixes`);
    }

    stats.totalFiles++;
  } catch (error) {
    console.error(`✗ Error: ${filePath}:`, error.message);
  }
}

// 遍历目录
function walkDir(dir, callback) {
  try {
    const files = fs.readdirSync(dir);
    files.forEach(file => {
      const filePath = path.join(dir, file);
      const stat = fs.statSync(filePath);
      
      if (stat.isDirectory()) {
        walkDir(filePath, callback);
      } else if (file.endsWith('.ts') || file.endsWith('.tsx')) {
        callback(filePath);
      }
    });
  } catch (error) {
    console.error(`Error: ${dir}:`, error.message);
  }
}

// 主函数
function main() {
  console.log('开始针对性TypeScript类型错误修复...\n');

  if (fs.existsSync(projectRoot)) {
    walkDir(projectRoot, processFile);

    console.log('\n=== 统计 ===');
    console.log(`处理文件: ${stats.totalFiles}`);
    console.log(`修复文件: ${stats.fixedFiles}`);
    console.log(`修复数量: ${stats.fixes}`);

    const reportPath = path.join(workspaceRoot, 'fix-specific-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(stats, null, 2));
    console.log(`报告: ${reportPath}`);
  }
}

main();
