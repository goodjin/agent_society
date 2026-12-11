/**
 * 紧急修复：从 web messages 批量转换所有智能体的会话
 * 不依赖 org.json，直接从 web/messages 目录扫描
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

  if (typeof payload === "object") {
    return JSON.stringify(payload);
  }

  return null;
}

/**
 * 转换单个智能体的消息
 */
async function convertAgentMessages(agentId, webMessagesFile, outputDir) {
  console.log(`\n转换智能体: ${agentId}`);

  if (!existsSync(webMessagesFile)) {
    console.log(`  ⊘ 跳过: 文件不存在`);
    return { skipped: true };
  }

  // 读取 JSONL
  const content = await readFile(webMessagesFile, "utf8");
  const lines = content.split("\n").filter(line => line.trim());

  console.log(`  源文件: ${path.basename(webMessagesFile)} (${lines.length} 条消息)`);

  // 构建消息数组
  const messages = [{ role: "system", content: "你是 AI 智能助手" }];
  let userMessageCount = 0;
  let assistantMessageCount = 0;

  for (const line of lines) {
    try {
      const msg = JSON.parse(line);

      // 处理用户消息
      if (msg.from === "user") {
        const userContent = extractContent(msg.payload);
        if (userContent) {
          messages.push({ role: "user", content: userContent });
          userMessageCount++;
        }
      }

      // 处理智能体回复（如果有）
      if (msg.from !== "user" && msg.to === agentId && msg.payload && msg.payload.text) {
        messages.push({ role: "assistant", content: msg.payload.text });
        assistantMessageCount++;
      }
    } catch (err) {
      // 跳过无效消息
    }
  }

  console.log(`  用户消息: ${userMessageCount}, 助手回复: ${assistantMessageCount}`);

  // 构建输出
  const output = {
    agentId,
    messages,
    tokenUsage: null,
    updatedAt: new Date().toISOString(),
    source: "converted_from_web_messages",
    incomplete: assistantMessageCount === 0, // 如果没有助手回复，标记为不完整
    note: assistantMessageCount === 0
      ? "此会话从 web/messages 转换而来，只包含用户消息，不包含助手回复"
      : "此会话从 web/messages 转换而来，包含用户消息和部分助手回复"
  };

  // 保存文件
  await mkdir(outputDir, { recursive: true });
  const outputFile = path.join(outputDir, `${agentId}.json`);
  await writeFile(outputFile, JSON.stringify(output, null, 2), "utf8");

  console.log(`  ✓ 已保存: ${agentId}.json (${messages.length} 条消息)`);

  return {
    converted: true,
    agentId,
    userMessageCount,
    assistantMessageCount,
    totalMessages: messages.length
  };
}

/**
 * 批量转换所有智能体
 */
async function convertAllAgents() {
  const webMessagesDir = path.join(__dirname, "..", "agent-society-data", "state", "web", "messages");
  const conversationsDir = path.join(__dirname, "..", "data", "runtime", "state", "conversations");

  console.log("=== 批量转换所有智能体的会话 ===\n");
  console.log(`源目录: ${webMessagesDir}`);
  console.log(`目标目录: ${conversationsDir}\n`);

  // 扫描所有 JSONL 文件
  const { readdir } = await import("node:fs/promises");
  const files = await readdir(webMessagesDir);
  const jsonlFiles = files.filter(f => f.endsWith(".jsonl"));

  console.log(`找到 ${jsonlFiles.length} 个消息文件\n`);
  console.log("=".repeat(60));

  let successCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  for (const file of jsonlFiles) {
    const agentId = file.replace(".jsonl", "");
    const inputFile = path.join(webMessagesDir, file);

    try {
      const result = await convertAgentMessages(agentId, inputFile, conversationsDir);

      if (result.converted) {
        successCount++;
      } else if (result.skipped) {
        skippedCount++;
      }
    } catch (err) {
      errorCount++;
      console.error(`  ✗ 转换失败: ${err.message}`);
    }

    console.log("-".repeat(60));
  }

  // 总结
  console.log("\n" + "=".repeat(60));
  console.log("转换完成！");
  console.log(`  成功: ${successCount}`);
  console.log(`  跳过: ${skippedCount}`);
  console.log(`  失败: ${errorCount}`);
  console.log(`  总计: ${jsonlFiles.length}`);

  console.log("\n✓ 现在重启系统，所有智能体都应该能看到历史会话了！");
  console.log("=".repeat(60));
}

// 主函数
async function main() {
  try {
    await convertAllAgents();
  } catch (error) {
    console.error("\n错误:", error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

main();
