#!/usr/bin/env node

/**
 * 持久化优化功能示例
 *
 * 演示如何使用持久化优化功能来减少文件大小和提升性能
 */

import { ConversationManager } from '../src/platform/services/conversation/conversation_manager.js';
import { applyPersistOptimization } from '../src/platform/services/conversation/persist_optimization.js';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const TEST_DIR = './test/.tmp/persist_example';

// 创建日志器
const logger = {
  debug: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error
};

async function setup() {
  try {
    await rm(TEST_DIR, { recursive: true, force: true });
  } catch (err) {
    // 忽略
  }
  await mkdir(TEST_DIR, { recursive: true });
}

async function cleanup() {
  try {
    await rm(TEST_DIR, { recursive: true, force: true });
  } catch (err) {
    // 忽略
  }
}

async function example1_BasicUsage() {
  console.log('\n=================================');
  console.log('示例 1: 基本使用');
  console.log('=================================\n');

  // 创建 ConversationManager 并配置持久化优化
  const manager = new ConversationManager({
    conversationsDir: TEST_DIR,
    logger,
    persistConfig: {
      maxMessages: 50,         // 只保留最近 50 条消息
      keepSystemPrompt: true,   // 保留系统提示词
      keepSummaries: true,      // 保留摘要消息
      compress: false           // 不压缩
    }
  });

  // 应用持久化优化扩展
  applyPersistOptimization(manager);

  const agentId = 'agent-1';
  const systemPrompt = '你是一个有用的AI助手。';

  // 创建会话
  manager.ensureConversation(agentId, systemPrompt);

  // 添加 100 条消息
  for (let i = 1; i <= 100; i++) {
    const conv = manager.getConversation(agentId);
    conv.push({ role: 'user', content: `用户消息 ${i}` });
    conv.push({ role: 'assistant', content: `助手回复 ${i}` });
  }

  console.log(`添加了 100 条消息`);
  console.log(`内存中的消息数: ${manager.getMessageCount(agentId)}`);

  // 添加一些摘要消息
  const conv = manager.getConversation(agentId);
  conv.splice(10, 0, { role: 'system', content: '[摘要] 早期对话摘要', isCompressed: true });
  conv.splice(30, 0, { role: 'system', content: '[摘要] 中期对话摘要', isCompressed: true });

  console.log(`添加了 2 条摘要消息`);
  console.log(`内存中的消息总数: ${manager.getMessageCount(agentId)}`);

  // 保存会话（会自动截断）
  await manager.persistConversationNow(agentId);

  // 等待保存完成
  await new Promise(resolve => setTimeout(resolve, 500));

  // 检查保存的文件
  const filePath = path.join(TEST_DIR, `${agentId}.json`);
  const fileStats = await stat(filePath);

  console.log(`\n持久化结果:`);
  console.log(`- 保存的文件大小: ${(fileStats.size / 1024).toFixed(2)} KB`);

  // 获取持久化指标
  const metrics = manager.getPersistMetrics();
  console.log(`- 保存的消息数: ${metrics.totalSaved}`);
  console.log(`- 截断的消息数: ${metrics.totalTruncated}`);
}

async function example2_Compression() {
  console.log('\n=================================');
  console.log('示例 2: 使用压缩');
  console.log('=================================\n');

  const manager = new ConversationManager({
    conversationsDir: TEST_DIR,
    logger,
    persistConfig: {
      maxMessages: 0,          // 不限制消息数
      keepSystemPrompt: true,
      keepSummaries: true,
      compress: true,          // 启用压缩
      compressLevel: 6
    }
  });

  applyPersistOptimization(manager);

  const agentId = 'agent-2';

  manager.ensureConversation(agentId, '你是一个测试助手。');

  // 添加大量消息
  for (let i = 1; i <= 200; i++) {
    const conv = manager.getConversation(agentId);
    conv.push({ role: 'user', content: `这是一条包含重复内容的用户消息，编号：${i}` });
    conv.push({ role: 'assistant', content: `这是一条包含重复内容的助手回复，编号：${i}` });
  }

  console.log(`添加了 200 条消息`);

  // 保存会话（会压缩）
  await manager.persistConversationNow(agentId);
  await new Promise(resolve => setTimeout(resolve, 500));

  // 检查压缩文件
  const gzipPath = path.join(TEST_DIR, `${agentId}.json.gz`);
  const fileStats = await stat(gzipPath);

  console.log(`\n压缩保存结果:`);
  console.log(`- 压缩文件大小: ${(fileStats.size / 1024).toFixed(2)} KB`);

  // 计算未压缩的大小
  const data = {
    agentId,
    messages: manager.getConversation(agentId),
    tokenUsage: null,
    updatedAt: new Date().toISOString()
  };
  const uncompressedSize = Buffer.byteLength(JSON.stringify(data), 'utf8');

  console.log(`- 未压缩大小: ${(uncompressedSize / 1024).toFixed(2)} KB`);
  console.log(`- 压缩比: ${((1 - fileStats.size / uncompressedSize) * 100).toFixed(1)}%`);
}

async function example3_Combined() {
  console.log('\n=================================');
  console.log('示例 3: 截断 + 压缩');
  console.log('=================================\n');

  const manager = new ConversationManager({
    conversationsDir: TEST_DIR,
    logger,
    persistConfig: {
      maxMessages: 100,        // 限制消息数
      keepSystemPrompt: true,
      keepSummaries: true,
      compress: true,          // 启用压缩
      compressLevel: 9         // 最高压缩率
    }
  });

  applyPersistOptimization(manager);

  const agentId = 'agent-3';

  manager.ensureConversation(agentId, '你是一个测试助手。');

  // 添加大量消息
  for (let i = 1; i <= 500; i++) {
    const conv = manager.getConversation(agentId);
    conv.push({
      role: 'user',
      content: `用户消息 ${i}：这是一段包含大量重复内容的文本，用于测试压缩效果。在实际应用中，对话内容往往会有很多重复模式。`
    });
    conv.push({
      role: 'assistant',
      content: `助手回复 ${i}：这是一段包含大量重复内容的文本，用于测试压缩效果。在实际应用中，对话内容往往会有很多重复模式。`
    });
  }

  // 添加摘要
  const conv = manager.getConversation(agentId);
  for (let i = 0; i < 5; i++) {
    conv.splice(50 + i * 20, 0, {
      role: 'system',
      content: `[摘要] 历史对话摘要 ${i + 1}：包含了大量对话的关键信息...`,
      isCompressed: true
    });
  }

  console.log(`添加了 500 条用户消息 + 500 条助手回复 + 5 条摘要 = 1006 条消息`);

  // 保存会话
  await manager.persistConversationNow(agentId);
  await new Promise(resolve => setTimeout(resolve, 500));

  // 检查结果
  const gzipPath = path.join(TEST_DIR, `${agentId}.json.gz`);
  const fileStats = await stat(gzipPath);

  const metrics = manager.getPersistMetrics();

  console.log(`\n优化结果:`);
  console.log(`- 原始消息数: ${manager.getMessageCount(agentId)}`);
  console.log(`- 保存消息数: ${metrics.totalSaved}`);
  console.log(`- 截断消息数: ${metrics.totalTruncated}`);
  console.log(`- 压缩文件大小: ${(fileStats.size / 1024).toFixed(2)} KB`);

  // 计算未压缩和未截断的大小
  const fullData = {
    agentId,
    messages: manager.getConversation(agentId),
    tokenUsage: null,
    updatedAt: new Date().toISOString()
  };
  const fullSize = Buffer.byteLength(JSON.stringify(fullData), 'utf8');

  console.log(`- 如果不优化的大小: ${(fullSize / 1024).toFixed(2)} KB`);
  console.log(`- 总体压缩比: ${((1 - fileStats.size / fullSize) * 100).toFixed(1)}%`);
  console.log(`- 节省空间: ${((fullSize - fileStats.size) / 1024).toFixed(2)} KB`);
}

async function example4_LoadAndVerify() {
  console.log('\n=================================');
  console.log('示例 4: 加载和验证');
  console.log('=================================\n');

  // 创建一个新实例来加载之前保存的数据
  const manager = new ConversationManager({
    conversationsDir: TEST_DIR,
    logger,
    persistConfig: {
      maxMessages: 100,
      keepSystemPrompt: true,
      keepSummaries: true,
      compress: true,
      compressLevel: 9
    }
  });

  applyPersistOptimization(manager);

  // 加载所有会话
  console.log('正在加载会话...');
  const result = await manager.loadAllConversations();

  console.log(`\n加载结果:`);
  console.log(`- 加载的会话数: ${result.loaded}`);
  console.log(`- 错误数: ${result.errors.length}`);

  // 检查每个会话
  for (const [agentId, messages] of manager.conversations) {
    console.log(`\n会话 ${agentId}:`);
    console.log(`- 消息数: ${messages.length}`);
    console.log(`- 有系统提示词: ${messages[0]?.role === 'system' && !messages[0].isCompressed}`);
    console.log(`- 摘要数: ${messages.filter(m => m.isCompressed).length}`);
  }
}

async function main() {
  console.log('========================================');
  console.log('持久化优化功能示例');
  console.log('========================================');

  try {
    await setup();

    await example1_BasicUsage();
    await example2_Compression();
    await example3_Combined();
    await example4_LoadAndVerify();

    await cleanup();

    console.log('\n========================================');
    console.log('所有示例执行完成！');
    console.log('========================================\n');
  } catch (error) {
    console.error('执行失败:', error);
    await cleanup();
    process.exit(1);
  }
}

main();
