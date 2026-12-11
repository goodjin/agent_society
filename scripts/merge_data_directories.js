#!/usr/bin/env node

/**
 * 数据目录合并脚本
 * 将 data/runtime 目录的内容合并到 agent-society-data 目录
 * 特别处理会话消息的追加，避免覆盖新数据
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SOURCE_DIR = path.resolve(__dirname, '../data/runtime');
const TARGET_DIR = path.resolve(__dirname, '../agent-society-data');

console.log('🔄 开始合并数据目录...\n');
console.log(`源目录: ${SOURCE_DIR}`);
console.log(`目标目录: ${TARGET_DIR}\n`);

/**
 * 读取 JSON 文件
 */
function readJSON(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(content);
  } catch (error) {
    console.warn(`⚠️  无法读取 ${filePath}: ${error.message}`);
    return null;
  }
}

/**
 * 写入 JSON 文件
 */
function writeJSON(filePath, data) {
  try {
    // 确保目录存在
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // 格式化写入
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    return true;
  } catch (error) {
    console.warn(`⚠️  无法写入 ${filePath}: ${error.message}`);
    return false;
  }
}

/**
 * 合并会话消息
 */
function mergeConversationMessages(targetMessages, sourceMessages) {
  // 创建一个消息内容的 Set 来检测重复
  const seenContents = new Set();

  // 先添加目标消息（保留现有数据）
  for (const msg of targetMessages) {
    if (msg.content) {
      seenContents.add(JSON.stringify({
        role: msg.role,
        content: msg.content
      }));
    }
  }

  // 追加源消息中不存在的内容
  const newMessages = [];
  for (const msg of sourceMessages) {
    const key = JSON.stringify({
      role: msg.role,
      content: msg.content
    });

    if (!seenContents.has(key)) {
      seenContents.add(key);
      newMessages.push(msg);
    }
  }

  return [...targetMessages, ...newMessages];
}

/**
 * 合并会话文件
 */
function mergeConversationFile(sourcePath, targetPath) {
  const sourceConv = readJSON(sourcePath);
  const targetConv = readJSON(targetPath);

  if (!sourceConv) return false;
  if (!targetConv) {
    // 目标不存在，直接复制
    console.log(`  📄 新建会话: ${path.basename(sourcePath)}`);
    return writeJSON(targetPath, sourceConv);
  }

  // 合并消息
  const mergedMessages = mergeConversationMessages(
    targetConv.messages || [],
    sourceConv.messages || []
  );

  const mergedConv = {
    ...targetConv,
    messages: mergedMessages,
    updatedAt: Date.now()
  };

  // 检查是否有新消息
  const newCount = mergedMessages.length - (targetConv.messages?.length || 0);
  if (newCount > 0) {
    console.log(`  📝 追加 ${newCount} 条消息到会话: ${path.basename(sourcePath)}`);
    return writeJSON(targetPath, mergedConv);
  } else {
    console.log(`  ⏭️  无新消息，跳过: ${path.basename(sourcePath)}`);
    return false;
  }
}

/**
 * 合并 org.json
 */
function mergeOrgFile(sourcePath, targetPath) {
  const sourceOrg = readJSON(sourcePath);
  const targetOrg = readJSON(targetPath);

  if (!sourceOrg) return false;
  if (!targetOrg) {
    console.log('  📄 新建 org.json');
    return writeJSON(targetPath, sourceOrg);
  }

  // 合并 agents
  const mergedAgents = { ...targetOrg.agents };

  let newAgentCount = 0;
  for (const [id, agent] of Object.entries(sourceOrg.agents || {})) {
    if (!mergedAgents[id]) {
      mergedAgents[id] = agent;
      newAgentCount++;
    }
  }

  const mergedOrg = {
    ...targetOrg,
    agents: mergedAgents,
    updatedAt: Date.now()
  };

  if (newAgentCount > 0) {
    console.log(`  📝 追加 ${newAgentCount} 个智能体到 org.json`);
    return writeJSON(targetPath, mergedOrg);
  } else {
    console.log('  ⏭️  org.json 无新内容，跳过');
    return false;
  }
}

/**
 * 主函数
 */
function main() {
  // 1. 合并 state/conversations（追加消息）
  console.log('📋 合并会话文件...\n');

  const sourceConvDir = path.join(SOURCE_DIR, 'state', 'conversations');
  const targetConvDir = path.join(TARGET_DIR, 'state', 'conversations');

  if (fs.existsSync(sourceConvDir)) {
    const convFiles = fs.readdirSync(sourceConvDir).filter(f => f.endsWith('.json'));

    convFiles.forEach(file => {
      const sourcePath = path.join(sourceConvDir, file);
      const targetPath = path.join(targetConvDir, file);
      mergeConversationFile(sourcePath, targetPath);
    });
  } else {
    console.log('  ⏭️  源会话目录不存在，跳过');
  }

  console.log();

  // 2. 合并 org.json
  console.log('📋 合并 org.json...\n');

  const sourceOrgPath = path.join(SOURCE_DIR, 'state', 'org.json');
  const targetOrgPath = path.join(TARGET_DIR, 'state', 'org.json');

  mergeOrgFile(sourceOrgPath, targetOrgPath);

  console.log();

  // 3. 复制其他文件（如果不存在）
  console.log('📋 复制其他文件...\n');

  const filesToCopy = [
    'state/workspaces.json',
    'state/web/messages'
  ];

  filesToCopy.forEach(relativePath => {
    const sourcePath = path.join(SOURCE_DIR, relativePath);
    const targetPath = path.join(TARGET_DIR, relativePath);

    if (fs.existsSync(sourcePath)) {
      if (!fs.existsSync(targetPath)) {
        const stats = fs.statSync(sourcePath);
        if (stats.isDirectory()) {
          console.log(`  📁 复制目录: ${relativePath}`);
          fs.cpSync(sourcePath, targetPath, { recursive: true });
        } else {
          console.log(`  📄 复制文件: ${relativePath}`);
          fs.cpSync(sourcePath, targetPath);
        }
      } else {
        console.log(`  ⏭️  已存在，跳过: ${relativePath}`);
      }
    }
  });

  // 4. 复制 archives（如果不存在）
  const sourceArchivesDir = path.join(SOURCE_DIR, 'state', 'archives');
  const targetArchivesDir = path.join(TARGET_DIR, 'state', 'archives');

  if (fs.existsSync(sourceArchivesDir)) {
    if (!fs.existsSync(targetArchivesDir)) {
      console.log(`  📁 复制 archives 目录`);
      fs.cpSync(sourceArchivesDir, targetArchivesDir, { recursive: true });
    } else {
      console.log('  ⏭️  archives 目录已存在，跳过');
    }
  }

  // 5. 复制日志（合并）
  console.log('\n📋 合并日志文件...\n');

  const sourceLogsDir = path.join(SOURCE_DIR, 'logs');
  const targetLogsDir = path.join(TARGET_DIR, 'logs');

  if (fs.existsSync(sourceLogsDir)) {
    if (!fs.existsSync(targetLogsDir)) {
      console.log(`  📁 复制日志目录`);
      fs.cpSync(sourceLogsDir, targetLogsDir, { recursive: true });
    } else {
      // 只复制不存在的日志文件
      const logFiles = fs.readdirSync(sourceLogsDir);
      logFiles.forEach(file => {
        const sourcePath = path.join(sourceLogsDir, file);
        const targetPath = path.join(targetLogsDir, file);

        if (!fs.existsSync(targetPath)) {
          try {
            // 检查是否为 socket 或特殊文件
            const stats = fs.statSync(sourcePath);
            if (stats.isSocket() || stats.isCharacterDevice()) {
              console.log(`  ⏭️  跳过特殊文件: ${file}`);
              return;
            }

            // 检查是否为目录
            if (stats.isDirectory()) {
              console.log(`  📁 复制日志目录: ${file}`);
              fs.cpSync(sourcePath, targetPath, { recursive: true });
              return;
            }

            console.log(`  📄 复制日志: ${file}`);
            fs.copyFileSync(sourcePath, targetPath);
          } catch (error) {
            console.log(`  ⚠️  无法复制 ${file}: ${error.message}`);
          }
        }
      });
      console.log('  ⏭️  日志合并完成');
    }
  }

  console.log('\n✅ 数据合并完成！\n');
  console.log('提示：请确认合并结果后，可以删除 data 目录');
}

try {
  main();
} catch (error) {
  console.error('\n❌ 合并失败:', error);
  process.exit(1);
}
