/**
 * 修复工具：从 org.json 获取正确的 agentId 映射，然后转换 web messages
 *
 * 问题：
 * - Web Messages 使用别名（如 "root"）作为文件名
 * - Conversation Context 需要使用真实的 UUID（如 "cf0c8526-..."）作为文件名
 * - 之前的转换脚本没有考虑这个映射关系
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 从 org.json 读取 agentId 映射
 */
async function loadAgentMapping() {
  const orgPath = path.join(__dirname, "..", "data", "runtime", "state", "org.json");

  if (!existsSync(orgPath)) {
    console.error(`错误: org.json 不存在: ${orgPath}`);
    return null;
  }

  const content = await readFile(orgPath, "utf8");
  const org = JSON.parse(content);

  // 创建映射：roleId/别名 -> 真实 agentId
  const mapping = new Map();

  for (const agent of org.agents || []) {
    // 映射 roleId -> agentId
    mapping.set(agent.roleId, agent.id);

    // 如果有自定义名称，也映射
    if (agent.customName) {
      mapping.set(agent.customName, agent.id);
    }
  }

  console.log(`✓ 加载了 ${mapping.size} 个智能体映射`);

  return {
    mapping,
    agents: org.agents || []
  };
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

  if (typeof payload === "object") {
    return JSON.stringify(payload);
  }

  return null;
}

/**
 * 转换单个智能体的消息
 */
async function convertAgentMessages(agentId, roleId, webMessagesDir, outputDir) {
  // web messages 文件使用 roleId 或 alias 作为文件名
  const webMessageFile = path.join(webMessagesDir, `${roleId}.jsonl`);

  if (!existsSync(webMessageFile)) {
    return { skipped: true, reason: "web_messages_not_found" };
  }

  console.log(`\n转换智能体: ${roleId} -> ${agentId}`);

  // 读取 JSONL
  const content = await readFile(webMessageFile, "utf8");
  const lines = content.split("\n").filter(line => line.trim());

  console.log(`  源文件: ${roleId}.jsonl (${lines.length} 条消息)`);

  // 构建消息数组
  const messages = [{ role: "system", content: "你是 AI 智能助手" }];
  let userMessageCount = 0;

  for (const line of lines) {
    try {
      const msg = JSON.parse(line);

      // 只处理用户发送的消息
      if (msg.from === "user") {
        const userContent = extractContent(msg.payload);
        if (userContent) {
          messages.push({ role: "user", content: userContent });
          userMessageCount++;
        }
      }
    } catch (err) {
      // 跳过无效消息
    }
  }

  console.log(`  提取用户消息: ${userMessageCount} 条`);

  // 构建输出
  const output = {
    agentId,
    messages,
    tokenUsage: null,
    updatedAt: new Date().toISOString(),
    source: "converted_from_web_messages",
    incomplete: true,
    note: "此会话从 web/messages 转换而来，只包含用户消息，不包含助手回复和工具调用"
  };

  // 保存到正确的文件名（使用真实的 agentId）
  await mkdir(outputDir, { recursive: true });
  const outputFile = path.join(outputDir, `${agentId}.json`);
  await writeFile(outputFile, JSON.stringify(output, null, 2), "utf8");

  console.log(`  ✓ 已保存到: ${agentId}.json`);
  console.log(`    总消息数: ${messages.length} (含系统提示词)`);

  return {
    converted: true,
    agentId,
    roleId,
    userMessageCount,
    totalMessages: messages.length
  };
}

/**
 * 批量转换所有智能体
 */
async function convertAllAgents() {
  const webMessagesDir = path.join(__dirname, "..", "agent-society-data", "state", "web", "messages");
  const conversationsDir = path.join(__dirname, "..", "data", "runtime", "state", "conversations");

  console.log("=== 修复 Conversation Context 映射 ===\n");

  // 1. 加载智能体映射
  const mappingData = await loadAgentMapping();
  if (!mappingData) {
    return;
  }

  const { mapping, agents } = mappingData;

  console.log(`\n找到 ${agents.length} 个智能体`);
  console.log("=".repeat(60));

  // 2. 转换每个智能体
  let successCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  for (const agent of agents) {
    try {
      const result = await convertAgentMessages(
        agent.id,
        agent.roleId,
        webMessagesDir,
        conversationsDir
      );

      if (result.converted) {
        successCount++;
      } else if (result.skipped) {
        skippedCount++;
        console.log(`  ⊘ 跳过: ${result.reason}`);
      }
    } catch (err) {
      errorCount++;
      console.error(`  ✗ 转换失败: ${err.message}`);
    }

    console.log("-".repeat(60));
  }

  // 3. 总结
  console.log("\n" + "=".repeat(60));
  console.log("转换完成！");
  console.log(`  成功: ${successCount}`);
  console.log(`  跳过: ${skippedCount}`);
  console.log(`  失败: ${errorCount}`);
  console.log(`  总计: ${agents.length}`);

  console.log("\n重要提示:");
  console.log("  1. 现在对话历史使用正确的 UUID 文件名");
  console.log("  2. 系统重启后应该能正确加载对话历史");
  console.log("  3. 但对话历史仍不完整（只包含用户消息）");
  console.log("=".repeat(60));

  // 4. 验证
  console.log("\n验证转换结果...");
  const { readdir } = await import("node:fs/promises");
  const files = await readdir(conversationsDir);
  const jsonFiles = files.filter(f => f.endsWith(".json"));

  console.log(`  conversations 目录中的文件数: ${jsonFiles.length}`);

  if (jsonFiles.length > 0) {
    console.log("  示例文件:");
    jsonFiles.slice(0, 5).forEach(f => {
      console.log(`    - ${f}`);
    });
  }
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
