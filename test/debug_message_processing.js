#!/usr/bin/env node
/**
 * 消息处理诊断工具
 * 用于诊断消息只持久化但不被处理的问题
 */

import { AgentSociety } from "./src/platform/core/agent_society.js";
import { Config } from "./src/platform/utils/config/config.js";

async function diagnose() {
  console.log("=== 消息处理诊断工具 ===\n");

  // 1. 创建 AgentSociety
  const configService = new Config("config");
  const config = await configService.loadApp({});

  const society = new AgentSociety({
    configService,
    config,
    dataDir: null,
    enableHttp: true,
    httpPort: config.httpPort
  });

  // 2. 初始化系统
  console.log("1. 初始化系统...");
  await society.init();
  console.log("   ✓ 系统初始化完成\n");

  // 3. 检查消息处理循环状态
  console.log("2. 检查消息处理循环状态...");
  const runtime = society.runtime;

  console.log(`   _processingLoopPromise: ${runtime._processingLoopPromise ? "已启动" : "未启动"}`);
  console.log(`   _stopRequested: ${runtime._stopRequested}`);
  console.log(`   _agents.size: ${runtime._agents.size}`);
  console.log(`   _activeProcessingAgents.size: ${runtime._activeProcessingAgents?.size ?? 0}\n`);

  // 4. 检查消息总线状态
  console.log("3. 检查消息总线状态...");
  const bus = runtime.bus;

  console.log(`   hasPending(): ${bus.hasPending()}`);
  console.log(`   getPendingCount(): ${bus.getPendingCount()}`);
  console.log(`   _pendingMessagesCount: ${bus._pendingMessagesCount}`);
  console.log(`   _agentsWithPendingMessages.size: ${bus._agentsWithPendingMessages?.size ?? 0}`);
  console.log(`   _agentsWithPendingMessages内容: ${Array.from(bus._agentsWithPendingMessages ?? [])}\n`);

  // 5. 检查各个智能体的队列深度
  console.log("4. 检查各智能体的队列深度...");
  for (const [agentId, agent] of runtime._agents) {
    const depth = bus.getQueueDepth(agentId);
    const status = runtime.getAgentComputeStatus(agentId);
    const isActive = runtime._activeProcessingAgents?.has(agentId) ?? false;
    console.log(`   ${agentId}: 队列深度=${depth}, 状态=${status}, 正在处理=${isActive}`);
  }
  console.log();

  // 6. 等待5秒，看是否有消息被处理
  console.log("5. 等待5秒，观察消息处理情况...");
  await new Promise((resolve) => setTimeout(resolve, 5000));

  console.log(`   _activeProcessingAgents.size: ${runtime._activeProcessingAgents?.size ?? 0}`);
  console.log(`   hasPending(): ${bus.hasPending()}`);
  console.log(`   getPendingCount(): ${bus.getPendingCount()}\n`);

  // 7. 手动触发一次消息调度
  console.log("6. 手动触发一次消息调度...");

  // 检查消息处理循环是否真的在运行
  if (!runtime._processingLoopPromise) {
    console.log("   ✗ 错误：消息处理循环未启动！");
    console.log("   正在尝试启动...");
    await runtime.startProcessing();
    console.log("   ✓ 消息处理循环已启动\n");
  } else {
    console.log("   ✓ 消息处理循环正在运行\n");
  }

  // 再等待5秒
  console.log("7. 再等待5秒，观察消息处理情况...");
  await new Promise((resolve) => setTimeout(resolve, 5000));

  console.log(`   _activeProcessingAgents.size: ${runtime._activeProcessingAgents?.size ?? 0}`);
  console.log(`   hasPending(): ${bus.hasPending()}`);
  console.log(`   getPendingCount(): ${bus.getPendingCount()}\n`);

  console.log("=== 诊断完成 ===");
  console.log("\n按 Ctrl+C 退出");

  // 保持运行
  return new Promise(() => {});
}

diagnose().catch((err) => {
  console.error("诊断失败:", err);
  process.exit(1);
});
