# M1-003 暂停智能体调度修复计划

## 背景

M1-003 的初步实现已提交，但代码审查发现两个阻塞问题：

- RuntimeMessaging 在取队列消息前未跳过 `computeStatus === "paused"` 的智能体。
- 智能体 pause 会清空普通待处理队列，resume 后无法恢复未消费消息。

## 修复范围

- `src/platform/runtime/runtime_messaging.ts`
  - 调度入口在 `receiveNext()` 前跳过 paused agent。
  - `_processAgentMessage()` 增加 paused 二次保护；若消息已被取出，则重新放回队列头部，避免暂停状态消费消息。
- `src/platform/services/http/http_server.ts`
  - agent pause 只中止当前 LLM 调用并写入 paused 状态，不清空普通队列。
  - terminate 保持清理队列。
- `src/platform/runtime/agent_manager.ts`
  - 与 HTTP 控制入口保持一致，pause 不清空普通队列。
- 测试与状态文档
  - 补 RuntimeMessaging pause/resume 队列语义测试。
  - 更新 M1-003 结果文档和里程碑状态。

## 不做范围

- 不实现 M1-005/M1-006。
- 不改任务 pause/cancel 的现有合同，task cancel 仍清理 owner 队列。
- 不改 unrelated legacy service。

## 验证

计划运行：

```bash
bun test test/platform/agent_task_control_actions.test.ts test/web/agent-task-actions.test.js test/platform/runtime_messaging_pause.test.ts
npm run type-check
npm run build --prefix web/modern
git diff --check
```
