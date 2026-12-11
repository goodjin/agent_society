#!/usr/bin/env node

/**
 * 工具描述配置验证脚本
 *
 * 【功能】
 * 1. 验证 tool_descriptions.json 的格式正确性
 * 2. 检查配置文件中的工具是否都在代码中定义
 * 3. 检查代码中定义的工具是否在配置文件中有描述
 * 4. 生成验证报告
 *
 * 【使用方法】
 * node scripts/validate-tool-descriptions.js
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

// 颜色输出
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m'
};

function log(color, ...args) {
  console.log(color, ...args, colors.reset);
}

// 加载配置文件
function loadConfig(configPath) {
  try {
    const content = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(content);
  } catch (err) {
    log(colors.red, `❌ 配置文件加载失败: ${configPath}`);
    log(colors.red, `   错误: ${err.message}`);
    return null;
  }
}

// 递归获取工具定义
function extractToolDefinitions(obj, results = []) {
  if (!obj || typeof obj !== 'object') {
    return results;
  }

  // 如果是工具定义数组
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (item?.function?.name) {
        results.push({
          name: item.function.name,
          hasDescription: !!(item.function.description)
        });
      }
    }
  }

  // 递归查找
  for (const value of Object.values(obj)) {
    if (typeof value === 'object' && value !== null) {
      extractToolDefinitions(value, results);
    }
  }

  return results;
}

// 从代码中提取工具定义
function extractCodeTools() {
  const tools = new Set();

  // 1. 扫描 modules 目录
  const modulesDir = path.join(rootDir, 'modules');
  if (fs.existsSync(modulesDir)) {
    const moduleDirs = fs.readdirSync(modulesDir, { withFileTypes: true })
      .filter(dirent => dirent.isDirectory())
      .map(dirent => dirent.name);

    for (const moduleName of moduleDirs) {
      const toolsPath = path.join(modulesDir, moduleName, 'tools.js');
      if (fs.existsSync(toolsPath)) {
        try {
          const content = fs.readFileSync(toolsPath, 'utf-8');
          // 匹配 name: "xxx" 模式
          const matches = content.matchAll(/name:\s*["']([^"']+)["']/g);
          for (const match of matches) {
            tools.add(match[1]);
          }
        } catch (err) {
          log(colors.yellow, `⚠️  无法读取 ${toolsPath}: ${err.message}`);
        }
      }
    }
  }

  // 2. 扫描 tool_executor.js
  const toolExecutorPath = path.join(rootDir, 'src/platform/runtime/tool_executor.js');
  if (fs.existsSync(toolExecutorPath)) {
    try {
      const content = fs.readFileSync(toolExecutorPath, 'utf-8');
      // 匹配 name: "xxx" 模式（在工具定义中）
      const matches = content.matchAll(/name:\s*["']([^"']+)["']/g);
      for (const match of matches) {
        // 过滤掉非工具名称的字段
        if (match[1] !== 'string' && match[1] !== 'object' && match[1] !== 'array' && match[1] !== 'number' && match[1] !== 'boolean') {
          tools.add(match[1]);
        }
      }
    } catch (err) {
      log(colors.yellow, `⚠️  无法读取 ${toolExecutorPath}: ${err.message}`);
    }
  }

  return Array.from(tools);
}

// 验证配置
function validateConfig() {
  const configPath = path.join(rootDir, 'config/tool_descriptions.json');
  const localConfigPath = path.join(rootDir, 'config/tool_descriptions.local.json');

  log(colors.blue, '🔍 开始验证工具描述配置...\n');

  // 1. 加载配置
  const config = loadConfig(configPath);
  if (!config) {
    return false;
  }

  const localConfig = loadConfig(localConfigPath);

  // 2. 验证配置结构
  log(colors.blue, '1️⃣  验证配置结构...');

  const errors = [];
  const warnings = [];

  if (!config.version) {
    errors.push('缺少 version 字段');
  }

  if (!config.tools || typeof config.tools !== 'object') {
    errors.push('缺少或无效的 tools 字段');
  }

  if (!config.toolGroups || typeof config.toolGroups !== 'object') {
    warnings.push('缺少或无效的 toolGroups 字段');
  }

  if (errors.length > 0) {
    log(colors.red, `❌ 配置结构验证失败:\n   ${errors.join('\n   ')}`);
    return false;
  }

  log(colors.green, '✅ 配置结构验证通过');

  // 3. 提取工具列表
  const configTools = Object.keys(config.tools || {});
  const localConfigTools = Object.keys(localConfig?.tools || {});
  const allConfigTools = [...new Set([...configTools, ...localConfigTools])];

  log(colors.blue, `\n2️⃣  工具描述统计:`);
  log(colors.blue, `   - 基础配置: ${configTools.length} 个工具`);
  log(colors.blue, `   - 本地覆盖: ${localConfigTools.length} 个工具`);
  log(colors.blue, `   - 总计: ${allConfigTools.length} 个工具`);

  // 4. 提取代码中的工具
  const codeTools = extractCodeTools();
  log(colors.blue, `\n3️⃣  代码定义统计:`);
  log(colors.blue, `   - 代码中定义的工具: ${codeTools.length} 个`);

  // 5. 对比分析
  log(colors.blue, `\n4️⃣  对比分析:`);

  const configOnlyTools = allConfigTools.filter(t => !codeTools.includes(t));
  const codeOnlyTools = codeTools.filter(t => !allConfigTools.includes(t));

  if (configOnlyTools.length > 0) {
    log(colors.yellow, `⚠️  配置中存在但代码中未定义的工具 (${configOnlyTools.length} 个):`);
    configOnlyTools.forEach(tool => {
      log(colors.yellow, `   - ${tool}`);
    });
  }

  if (codeOnlyTools.length > 0) {
    log(colors.yellow, `⚠️  代码中定义但配置中缺少描述的工具 (${codeOnlyTools.length} 个):`);
    codeOnlyTools.forEach(tool => {
      log(colors.yellow, `   - ${tool}`);
    });
  }

  if (configOnlyTools.length === 0 && codeOnlyTools.length === 0) {
    log(colors.green, '✅ 所有工具都已正确配置');
  }

  // 6. 验证工具描述完整性
  log(colors.blue, `\n5️⃣  验证工具描述完整性:`);

  const incompleteTools = [];
  for (const toolName of allConfigTools) {
    const toolDesc = config.tools[toolName] || localConfig?.tools?.[toolName];
    if (!toolDesc.description) {
      incompleteTools.push(toolName);
    }
  }

  if (incompleteTools.length > 0) {
    log(colors.yellow, `⚠️  缺少 description 的工具 (${incompleteTools.length} 个):`);
    incompleteTools.forEach(tool => {
      log(colors.yellow, `   - ${tool}`);
    });
  } else {
    log(colors.green, '✅ 所有工具都有 description');
  }

  // 7. 总结
  log(colors.blue, `\n6️⃣  总结:`);

  const hasErrors = errors.length > 0;
  const hasWarnings = warnings.length > 0 || configOnlyTools.length > 0 || codeOnlyTools.length > 0 || incompleteTools.length > 0;

  if (!hasErrors && !hasWarnings) {
    log(colors.green, '✅ 验证通过！工具描述配置完整且正确。');
    return true;
  }

  if (!hasErrors) {
    log(colors.yellow, '⚠️  验证通过，但有一些警告需要关注。');
    return true;
  }

  log(colors.red, '❌ 验证失败，请修复上述错误。');
  return false;
}

// 主函数
function main() {
  const success = validateConfig();
  process.exit(success ? 0 : 1);
}

main();
