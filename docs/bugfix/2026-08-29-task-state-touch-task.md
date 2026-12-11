# Bug Fix: Root 消息处理缺少 touchTask

## 问题描述

- 日期：2026-08-29
- 严重程度：High
- 影响范围：Root 与普通智能体的消息处理、LLM 调用、工具执行

系统启动后向 Root 发送消息，会返回：

`智能体 root 消息处理异常: this.runtime.taskStateManager.touchTask is not a function`

## 根因分析

- 问题位置：`src/platform/services/task/task_state_manager.ts`
- 消息、LLM 和工具运行模块都会调用 `TaskStateManager.touchTask()`
  更新任务活跃时间。
- 当前 `TaskStateManager` 实现保存了 `lastActivityAt` 字段，却遗漏了
  `touchTask()` 公共方法。
- 既有 Agent Loop 测试通过 mock 提供
  `touchTask()`，因此未覆盖真实管理器的接口缺失。

## 修复方案

- 在 `TaskStateManager` 中恢复 `touchTask(taskId)`。
- 通过既有 `updateTask()` 统一更新时间、持久化状态并保留日志行为。
- 增加真实 `TaskStateManager` 回归测试，覆盖存在和不存在的任务。

## 验证步骤

1. ✅ 任务活跃时间回归测试通过（2/2）。
2. ✅ Agent Loop 运行时测试通过（5/5）。
3. ✅ TypeScript 类型检查和后端构建通过。
4. ✅ 重启系统并向 `/api/send`
   发送真实 Root 消息，HTTP 返回 200，消息处理不再抛出 `touchTask` 异常。

真实消息继续执行后报告
`agent_loop_service_unavailable: codex`，这是本机 Codex 服务仍处于禁用状态导致的独立配置问题，不属于本次接口缺失。

## 设计建议

运行时测试应优先使用真实的轻量服务实例，避免 mock 比生产实现拥有更多方法而掩盖接口漂移。
