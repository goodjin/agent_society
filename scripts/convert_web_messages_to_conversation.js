/**
 * 转换工具：将 web/messages (JSONL) 转换为 runtime/conversations (JSON)
 *
 * 用途：当 runtime/conversations 丢失时，从 web/messages 恢复会话上下文
 *
 * 限制：
 * - web/messages 只包含原始消息，不包含大模型的完整响应
 * - 不包含系统提示词
 * - 不包含工具调用的详细结果
 * - 因此恢复的会话是"不完整"的，但至少包含对话历史
 */

import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 从 web/messages (JSONL) 转换为 runtime/conversations (JSON)
 * @param {string} agentId - 智能体ID
 * @param {string} webMessagesFile - JSONL 文件路径
 * @param {string} outputDir - 输出目录
 * @param {string} systemPrompt - 系统提示词（可选）
 */
async function convertWebMessagesToConversation(
  agentId,
  webMessagesFile,
  outputDir,
  systemPrompt = "你是 AI 智能助手"
) {
  console.log(`\n转换智能体: ${agentId}`);
  console.log(`源文件: ${webMessagesFile}`);

  // 读取 JSONL 文件
  const content = await readFile(webMessagesFile, "utf8");
  const lines = content.split("\n").filter(line => line.trim());

  console.log(`找到 ${lines.length} 条消息`);

  // 创建 OpenAI 格式的对话数组
  const messages = [{ role: "system", content: systemPrompt }];

  let userMessageCount = 0;
  let assistantMessageCount = 0;

  // 解析并转换每条消息
  for (const line of lines) {
    try {
      const msg = JSON.parse(line);

      // 只处理来自 user 和当前智能体的消息
      if (msg.from === "user") {
        // 提取用户消息内容
        const userContent = extractContent(msg.payload);
        if (userContent) {
          messages.push({ role: "user", content: userContent });
          userMessageCount++;
        }
      } else if (msg.to === agentId && msg.from !== "user") {
        // 来自其他智能体的消息（暂时跳过，因为格式不统一）
        // 如果需要可以后续处理
      }

      // 注意：web/messages 中不包含 assistant 的回复
      // 因为 assistant 的回复是 LLM 生成的，不是通过消息总线发送的
    } catch (err) {
      console.warn(`  跳过无效消息: ${err.message}`);
    }
  }

  console.log(`转换结果: ${userMessageCount} 条用户消息`);

  // 构建输出对象
  const output = {
    agentId,
    messages,
    tokenUsage: null, // web/messages 不包含 token 使用信息
    updatedAt: new Date().toISOString(),
    source: "converted_from_web_messages", // 标记来源
    incomplete: true, // 标记为不完整（缺少 assistant 回复）
    note: "此会话从 web/messages 转换而来，只包含用户消息，不包含助手回复和工具调用"
  };

  // 确保输出目录存在
  await mkdir(outputDir, { recursive: true });

  // 写入文件
  const outputFile = path.join(outputDir, `${agentId}.json`);
  await writeFile(outputFile, JSON.stringify(output, null, 2), "utf8");

  console.log(`✓ 已保存到: ${outputFile}`);
  console.log(`  总消息数: ${messages.length} (含系统提示词)`);

  return output;
}

/**
 * 从 payload 中提取文本内容
 */
function extractContent(payload) {
  if (!payload) return null;

  if (typeof payload === "string") {
    return payload;
  }

  if (payload.text) {
    return payload.text;
  }

  if (payload.message) {
    return payload.message;
  }

  if (payload.content) {
    return payload.content;
  }

  // 如果是复杂对象，尝试提取 text 字段
  if (typeof payload === "object") {
    return JSON.stringify(payload);
  }

  return null;
}

/**
 * 批量转换所有 web/messages
 */
async function convertAllWebMessages() {
  const webMessagesDir = path.join(__dirname, "..", "agent-society-data", "state", "web", "messages");
  const conversationsDir = path.join(__dirname, "..", "agent-society-data", "runtime", "conversations");

  if (!existsSync(webMessagesDir)) {
    console.error(`错误: web/messages 目录不存在: ${webMessagesDir}`);
    return;
  }

  const files = await readdir(webMessagesDir);
  const jsonlFiles = files.filter(f => f.endsWith(".jsonl"));

  console.log(`找到 ${jsonlFiles.length} 个消息文件\n`);
  console.log("=" .repeat(60));

  let successCount = 0;
  let errorCount = 0;

  for (const file of jsonlFiles) {
    const agentId = file.replace(".jsonl", "");
    const inputFile = path.join(webMessagesDir, file);

    try {
      await convertWebMessagesToConversation(
        agentId,
        inputFile,
        conversationsDir
      );
      successCount++;
    } catch (err) {
      console.error(`✗ 转换失败: ${agentId}`);
      console.error(`  错误: ${err.message}`);
      errorCount++;
    }

    console.log("-".repeat(60));
  }

  console.log("\n" + "=".repeat(60));
  console.log(`转换完成！`);
  console.log(`  成功: ${successCount}`);
  console.log(`  失败: ${errorCount}`);
  console.log(`  总计: ${jsonlFiles.length}`);
  console.log("\n重要提示:");
  console.log("  1. 转换的会话只包含用户消息，不包含助手回复");
  console.log("  2. 这是'不完整'的会话，但至少保留了对话历史");
  console.log("  3. 重启系统后，大模型能看到这些历史用户消息");
  console.log("=".repeat(60));
}

// 主函数
async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    // 批量转换所有
    await convertAllWebMessages();
  } else if (args[0] === "--help" || args[0] === "-h") {
    console.log(`
用法:
  node convert_web_messages_to_conversation.js              # 转换所有智能体
  node convert_web_messages_to_conversation.js <agentId>    # 转换指定智能体

示例:
  node convert_web_messages_to_conversation.js
  node convert_web_messages_to_conversation.js root
    `);
  } else {
    // 转换指定智能体
    const agentId = args[0];
    const webMessagesDir = path.join(__dirname, "..", "agent-society-data", "state", "web", "messages");
    const conversationsDir = path.join(__dirname, "..", "agent-society-data", "runtime", "conversations");
    const inputFile = path.join(webMessagesDir, `${agentId}.jsonl`);

    if (!existsSync(inputFile)) {
      console.error(`错误: 找不到消息文件: ${inputFile}`);
      return;
    }

    try {
      await convertWebMessagesToConversation(
        agentId,
        inputFile,
        conversationsDir
      );
      console.log("\n✓ 转换成功！");
      console.log("\n注意: 转换的会话只包含用户消息，不包含助手回复。");
    } catch (err) {
      console.error(`✗ 转换失败: ${err.message}`);
      process.exit(1);
    }
  }
}

main().catch(console.error);
