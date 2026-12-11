/**
 * 验证会话是否被正确加载
 */

import { Runtime } from "../src/platform/core/runtime.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, "../config/app.json");

async function verifyConversations() {
  console.log("=== 验证会话加载 ===\n");

  // 1. 初始化 Runtime
  const runtime = new Runtime({ configPath });
  await runtime.init();

  console.log("【1】检查内存中的会话\n");

  // 检查有多少个会话被加载
  const loadedCount = runtime._conversationManager.conversations.size;
  console.log(`已加载的会话数: ${loadedCount}`);

  if (loadedCount > 0) {
    console.log("\n前 5 个会话:");
    let count = 0;
    for (const [agentId, messages] of runtime._conversationManager.conversations) {
      if (count >= 5) break;
      console.log(`  - ${agentId}: ${messages.length} 条消息`);
      count++;
    }
  }

  console.log("\n【2】检查 root 智能体\n");

  // 检查 root 是否在 agents 中
  const hasRoot = runtime._agents.has("root");
  console.log(`root 智能体存在: ${hasRoot ? '✓ 是' : '✗ 否'}`);

  if (hasRoot) {
    const rootAgent = runtime._agents.get("root");
    console.log(`root 智能体 ID: ${rootAgent.id}`);
    console.log(`root 智能体实际使用的 ID: ${rootAgent.id}`);

    // 检查会话
    const hasConv = runtime._conversations.has("root");
    console.log(`root 会话存在: ${hasConv ? '✓ 是' : '✗ 否'}`);

    if (hasConv) {
      const conv = runtime._conversations.get("root");
      console.log(`root 会话消息数: ${conv.length}`);
      console.log(`第一条用户消息: ${conv[1]?.content}`);
    }
  }

  console.log("\n【3】检查其他智能体\n");

  // 列出所有智能体
  const allAgentIds = Array.from(runtime._agents.keys());
  console.log(`总智能体数: ${allAgentIds.length}`);

  // 检查有多少智能体有会话
  let withConv = 0;
  for (const agentId of allAgentIds) {
    if (runtime._conversations.has(agentId)) {
      withConv++;
    }
  }
  console.log(`有会话的智能体数: ${withConv}`);

  console.log("\n【4】检查文件系统\n");

  const { readdir } = await import("node:fs/promises");
  const convDir = path.join(__dirname, "..", "data", "runtime", "state", "conversations");
  const files = await readdir(convDir);
  const jsonFiles = files.filter(f => f.endsWith(".json"));

  console.log(`文件系统中的会话文件数: ${jsonFiles.length}`);

  console.log("\n【5】诊断结论】\n");

  if (loadedCount === 0) {
    console.log("✗ 问题: 会话没有被加载到内存！");
    console.log("  原因: loadAllConversations() 可能没有被调用");
    console.log("  解决: 检查启动日志中是否有 '对话历史加载完成'");
  } else if (loadedCount < jsonFiles.length) {
    console.log(`⚠️ 问题: 只加载了 ${loadedCount}/${jsonFiles.length} 个会话`);
    console.log("  原因: 可能有些 agentId 不匹配");
  } else {
    console.log("✓ 会话已正确加载到内存");
    console.log("  如果前端看不到，可能是:");
    console.log("    1. 前端API调用问题");
    console.log("    2. taskId 和 agentId 不匹配");
    console.log("    3. 前端缓存问题");
  }

  await runtime.shutdown();
}

verifyConversations().catch(console.error);
