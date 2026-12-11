#!/usr/bin/env node

/**
 * 将 conversations 目录的对话历史同步到 web/messages 目录
 * 用于 Web 界面显示历史消息
 *
 * 修复: 为消息添加必需的 id, createdAt, from 等字段
 */

const { readdir, readFile, writeFile, mkdir } = require('fs/promises');
const path = require('path');

const CONVERSATIONS_DIR = 'data/runtime/state/conversations';
const WEB_MESSAGES_DIR = 'data/runtime/state/web/messages';

// 生成唯一ID
function generateId() {
  return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

async function convertConversationsToWebMessages() {
  console.log('🔄 开始同步对话历史到 Web 界面...\n');

  await mkdir(WEB_MESSAGES_DIR, { recursive: true });

  const files = await readdir(CONVERSATIONS_DIR);
  const jsonFiles = files.filter(f => f.endsWith('.json'));

  if (jsonFiles.length === 0) {
    console.log('⚠️  没有找到对话文件');
    return { success: true, converted: 0, totalMessages: 0 };
  }

  let convertedCount = 0;
  let totalMessages = 0;
  const errors = [];

  for (const file of jsonFiles) {
    const agentId = file.replace('.json', '');
    const inputPath = path.join(CONVERSATIONS_DIR, file);
    const outputPath = path.join(WEB_MESSAGES_DIR, `${agentId}.jsonl`);

    try {
      const content = await readFile(inputPath, 'utf8');
      const data = JSON.parse(content);

      if (!Array.isArray(data.messages)) {
        errors.push({ agentId, error: 'invalid format' });
        continue;
      }

      // 转换消息格式,添加必需字段
      const convertedMessages = data.messages.map((msg, index) => {
        // 如果是简单的 role/content 格式,转换为完整消息格式
        if (!msg.id && msg.role && msg.content) {
          return {
            id: msg.id || generateId(),
            from: msg.role === 'user' ? 'user' : (msg.role === 'system' ? 'system' : agentId),
            to: msg.role === 'user' ? agentId : 'user',
            role: msg.role,
            payload: {
              type: 'text',
              content: msg.content
            },
            createdAt: msg.timestamp || new Date(Date.now() - (data.messages.length - index) * 1000).toISOString(),
            timestamp: msg.timestamp || new Date(Date.now() - (data.messages.length - index) * 1000).toISOString()
          };
        }

        // 如果已经有完整格式,只确保必需字段存在
        if (!msg.id) msg.id = generateId();
        if (!msg.createdAt) msg.createdAt = msg.timestamp || new Date().toISOString();

        return msg;
      });

      // 转换为 jsonl 格式
      const jsonlLines = convertedMessages.map(msg => JSON.stringify(msg));
      const jsonlContent = jsonlLines.join('\n') + '\n';

      await writeFile(outputPath, jsonlContent, 'utf8');

      convertedCount++;
      totalMessages += convertedMessages.length;

      console.log(`✅ ${agentId}: ${convertedMessages.length} 条消息`);

    } catch (err) {
      errors.push({ agentId, error: err.message });
      console.error(`❌ ${agentId}: ${err.message}`);
    }
  }

  console.log(`\n📊 转换完成:`);
  console.log(`   - 智能体数量: ${convertedCount}`);
  console.log(`   - 总消息数: ${totalMessages}`);
  console.log(`   - 错误数量: ${errors.length}`);

  if (errors.length > 0) {
    console.log('\n❌ 错误详情:');
    errors.forEach(({ agentId, error }) => {
      console.log(`   - ${agentId}: ${error}`);
    });
  }

  return {
    success: true,
    converted: convertedCount,
    totalMessages,
    errors
  };
}

// 主函数
convertConversationsToWebMessages()
  .then(() => {
    console.log('\n✅ 同步完成!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n❌ 同步失败:', err);
    process.exit(1);
  });
