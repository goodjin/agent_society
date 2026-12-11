/**
 * 诊断工具：检查 Conversation Context 为什么没有保存
 */

import { Runtime } from "../src/platform/core/runtime.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, "../config/app.json");

async function diagnoseConversationSave() {
  console.log("=== 诊断：Conversation Context 为什么没有保存 ===\n");

  // 1. 检查配置
  console.log("【1】检查配置\n");

  const { default: config } = await import(configPath, { assert: { type: "json" } });
  const runtimeDir = config.runtimeDir;
  const conversationsDir = path.join(runtimeDir, "conversations");

  console.log(`配置的 runtimeDir: ${runtimeDir}`);
  console.log(`预期的 conversations 目录: ${conversationsDir}`);
  console.log(`目录是否存在: ${existsSync(conversationsDir) ? '✓ 是' : '✗ 否'}`);

  if (existsSync(conversationsDir)) {
    const { readdir } = await import("node:fs/promises");
    const files = await readdir(conversationsDir);
    console.log(`目录中的文件数: ${files.length}`);
  }
  console.log();

  // 2. 初始化 Runtime
  console.log("【2】初始化 Runtime\n");

  const runtime = new Runtime({ configPath });
  await runtime.init();

  console.log(`✓ Runtime 初始化完成`);
  console.log(`ConversationManager 配置的目录: ${runtime._conversationManager._conversationsDir}`);
  console.log(`Logger 是否设置: ${runtime._conversationManager._logger ? '✓ 是' : '✗ 否'}`);
  console.log();

  // 3. 检查 root 智能体
  console.log("【3】检查 root 智能体\n");

  const rootExists = runtime._agents.has("root");
  console.log(`root 智能体是否存在: ${rootExists ? '✓ 是' : '✗ 否'}`);

  if (rootExists) {
    const rootAgent = runtime._agents.get("root");
    console.log(`root 智能体 ID: ${rootAgent.id}`);

    const hasConversation = runtime._conversations.has("root");
    console.log(`root 会话是否存在: ${hasConversation ? '✓ 是' : '✗ 否'}`);

    if (hasConversation) {
      const conv = runtime._conversations.get("root");
      console.log(`root 会话消息数: ${conv.length}`);
      console.log(`第一条消息: ${conv[0].role} - ${conv[0].content.substring(0, 50)}...`);
    }
  }
  console.log();

  // 4. 模拟保存会话
  console.log("【4】测试保存会话\n");

  if (runtime._agents.has("root")) {
    const testAgentId = "test-save-agent-" + Date.now();

    // 创建测试会话
    runtime._conversationManager.ensureConversation(testAgentId, "测试系统提示词");
    const conv = runtime._conversations.get(testAgentId);
    conv.push({ role: "user", content: "测试消息" });

    console.log(`创建测试会话: ${testAgentId}`);
    console.log(`测试会话消息数: ${conv.length}`);

    // 尝试保存
    console.log("\n尝试保存...");
    const saveResult = await runtime._conversationManager.persistConversationNow(testAgentId);

    console.log(`保存结果: ${saveResult.ok ? '✓ 成功' : '✗ 失败'}`);
    if (!saveResult.ok) {
      console.log(`错误信息: ${saveResult.error}`);
    }

    // 检查文件是否创建
    const expectedFilePath = path.join(runtime._conversationManager._conversationsDir, `${testAgentId}.json`);
    const fileExists = existsSync(expectedFilePath);
    console.log(`文件是否创建: ${fileExists ? '✓ 是' : '✗ 否'}`);
    console.log(`文件路径: ${expectedFilePath}`);

    if (fileExists) {
      const { readFile } = await import("node:fs/promises");
      const content = await readFile(expectedFilePath, "utf8");
      const data = JSON.parse(content);
      console.log(`文件内容验证:`);
      console.log(`  - agentId: ${data.agentId}`);
      console.log(`  - messages 数量: ${data.messages.length}`);
      console.log(`  - updatedAt: ${data.updatedAt}`);
    }
    console.log();
  }

  // 5. 检查日志级别
  console.log("【5】检查日志配置\n");

  const loggingConfig = config.loggingConfigPath ? await import(path.join(__dirname, config.loggingConfigPath), { assert: { type: "json" } }).catch(() => null) : null;

  if (loggingConfig) {
    const logConfig = loggingConfig.default;
    console.log(`日志配置文件: ${config.loggingConfigPath}`);
    console.log(`conversation 模块级别: ${logConfig.modules?.conversation || '未设置'}`);
    console.log(`runtime 模块级别: ${logConfig.modules?.runtime || '未设置'}`);
  } else {
    console.log(`未找到日志配置文件`);
  }
  console.log();

  // 6. 总结
  console.log("【6】诊断总结\n");

  console.log("可能的问题：");
  console.log();

  if (!existsSync(conversationsDir)) {
    console.log("✗ 问题 1: conversations 目录不存在");
    console.log("  解决方案: 系统会自动创建，但可能没有权限");
    console.log();
  }

  if (!runtime._conversationManager._logger) {
    console.log("✗ 问题 2: ConversationManager 没有设置 logger");
    console.log("  影响: 无法记录保存日志，但不影响实际保存");
    console.log();
  }

  if (!existsSync(path.join(runtime._conversationManager._conversationsDir, "root.json"))) {
    console.log("✗ 问题 3: root.json 文件不存在");
    console.log("  可能原因:");
    console.log("    - root 智能体从未处理过消息");
    console.log("    - 每次处理消息后保存失败");
    console.log("    - 文件被意外删除");
    console.log();
  }

  console.log("建议的排查步骤：");
  console.log("1. 查看日志中是否有 '对话历史保存失败' 的错误");
  console.log("2. 检查文件系统权限");
  console.log("3. 手动触发保存并观察日志");
  console.log("4. 检查是否调用了 abortAgentLlmCall 导致处理中断");
  console.log();

  await runtime.shutdown();
}

diagnoseConversationSave().catch(console.error);
