# M1-003 智能体与任务控制动作结果

## 范围

本轮只实现 `m1-003-agent-task-control-actions`：

- 任务控制：`cancel`、`pause`、`resume`、`retry`
- 智能体控制：`pause`、`resume`、`terminate`
- 非法状态返回明确错误和 `allowedActions`
- 前端详情页按后端 `availableActions` 启用按钮，并对控制动作做确认和错误提示

未实现 M1-005 上下文/记忆面板，未实现 M1-006 运行健康面板。

## 状态与错误合同

任务动作：

| 动作   | 合法状态                          | 结果状态  | 非法错误             |
| ------ | --------------------------------- | --------- | -------------------- |
| cancel | pending, running, waiting, paused | cancelled | task_not_cancellable |
| pause  | pending, running, waiting         | paused    | task_not_pausable    |
| resume | paused, waiting, pending          | running   | task_not_resumable   |
| retry  | failed, timeout, cancelled        | running   | task_not_retryable   |

智能体动作：

| 动作      | 合法状态                           | 结果状态                    | 非法错误                                                                 |
| --------- | ---------------------------------- | --------------------------- | ------------------------------------------------------------------------ |
| pause     | active/idle/processing/waiting_llm | paused                      | agent_already_paused, agent_already_terminated, agent_not_found          |
| resume    | paused                             | active + idle computeStatus | agent_not_paused, agent_already_terminated, agent_not_found              |
| terminate | 非 root/user 且未 terminated       | terminated                  | cannot_terminate_system_agent, agent_already_terminated, agent_not_found |

错误响应包含 `ok:false`、`error`、`message`、当前状态和
`allowedActions`。前端不会在 `availableActions` 缺失时显示可操作按钮为可点击。

## 后端实现

- `src/platform/routes/task_api_handler.ts`
  - 增加任务控制动作状态守卫。
  - `cancel` 会清理 owner agent 队列并尝试中止 LLM。
  - `resume/retry` 会更新 taskState 并向 owner/root 发送继续处理消息。
  - 序列化任务时返回 `availableActions`。
- `src/platform/services/http/http_server.ts`
  - 增加 `/api/tasks/:taskId/pause|resume|retry` 路由。
  - 增加 `/api/agent/:agentId/pause|resume|terminate` 路由。
  - `/api/agents` 返回 `availableActions` 和 `unavailableReasons`。
  - 修复 agent
    pause 语义：只中止当前 LLM 调用并写入 paused 状态，不清空普通待处理队列；terminate 继续清理队列。
- `src/platform/runtime/agent_manager.ts`
  - 增加可复用的 agent 控制状态、暂停、恢复、管理员终止方法。
  - 与 HTTP 控制入口保持一致，agent pause 保留未消费消息。
- `src/platform/runtime/runtime_messaging.ts`
  - 调度入口在 `receiveNext()` 前跳过 paused agent，暂停期间不消费队列消息。
  - `_processAgentMessage()`
    增加 paused 二次保护；若消息已被取出则重新放回队列头部，resume 后继续处理。

## 前端实现

- `web/modern/src/services/api.ts`
  - 增加任务/智能体控制 API client 和结果类型。
  - 错误信息读取后端 `message` 或 `error`。
- `web/modern/src/components/tasks/TaskDetailModal.tsx`
  - 增加 pause/resume/retry/cancel 按钮、确认流程、失败/成功提示。
  - resend 成功后刷新详情，不再整页 reload。
- `web/modern/src/components/agents/AgentDetailModal.tsx`
  - 增加 pause/resume/terminate 按钮、确认流程、不可操作原因提示。
  - “发送消息”保留为禁用占位，避免显示未实现动作可用。
- `web/modern/src/pages/Agents.tsx`、`AgentList.tsx`
  - 控制动作完成后刷新智能体列表。

## 验证

已通过：

```bash
bun test test/platform/agent_task_control_actions.test.ts test/web/agent-task-actions.test.js test/platform/runtime_messaging_pause.test.ts
npm run type-check
npm run build --prefix web/modern
```

待最终提交前已计划运行：

```bash
git diff --check
```

## 边界与剩余风险

- 任务 `resume/retry`
  是最小运行时合同：更新 taskState 并向 owner/root 投递继续处理消息，真实继续执行仍依赖当前 runtime 消息循环、owner
  agent 存活和模型配置。
- 任务 `pause` 只暂停 taskState，不冻结底层已经进入同步执行中的代码块；`cancel`
  会清队列和尝试中止 owner LLM。
- 智能体 `pause`
  只中止当前 LLM 并保留未消费队列；resume 后依赖 RuntimeMessaging 继续调度这些消息。
- 智能体 `terminate` 复用 org
  termination 记录并清理运行时注册表；root/user 只允许暂停/恢复，不允许终止。

## 审查修复记录

2026-07-04 修复代码审查失败项：

- paused agent 在真实 RuntimeMessaging 调度路径中不会再被 `receiveNext()`
  消费消息。
- 若 agent 在消息取出后、`onMessage` 前进入 paused，消息会重新放回队列头部。
- HTTP agent pause 和 `AgentManager.pauseAgent()`
  不再清空普通待处理队列；terminate/cancel 的队列清理语义保持不变。
- 新增 `test/platform/runtime_messaging_pause.test.ts`
  覆盖暂停保留队列、恢复继续处理和取出后暂停的二次保护。

2026-07-04 复审 Minor 补齐：

- `AgentDetailModal`
  暂停按钮 tooltip 改为“暂停智能体并中止当前 LLM 调用”，与保留普通待处理队列的语义一致。
- `test/platform/agent_task_control_actions.test.ts` 已按 Prettier 格式化。
