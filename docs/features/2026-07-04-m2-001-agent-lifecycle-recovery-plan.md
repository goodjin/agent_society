# M2-001 智能体生命周期与恢复计划

## 背景

M1 已完成管理闭环：模型配置、任务提交、状态观察、控制动作、上下文面板和运行健康监控。接下来进入运行可靠性增强。M2-001 聚焦
`FR-003 智能体系统`、`NFR-006 自动恢复`、`NFR-007 数据持久化`。

PRD 对智能体生命周期的描述是：

```text
创建 -> 运行 -> 空闲（任务完成） -> 加载到内存（新任务） -> 卸载到磁盘（性能优化）
```

当前代码已有基础能力：

- `AgentManager.restoreAgentsFromOrg()`
- `AgentManager.getAgentOrLoad()`
- `AgentManager.persistAgentState()`
- `AgentManager.loadPersistedAgentStates()`
- `AgentManager.checkIdleAgents()`
- `pauseAgent()`、`resumeAgent()`、`terminateAgentByAdmin()`

主要问题不是缺少所有代码，而是状态口径分散：

- `runtime._agents` 表示当前是否有内存实例。
- `runtime.org.getAgent()` 保存组织元数据和 lifecycle status。
- `runtime._state.getAgentComputeStatus()` 保存计算状态。
- `persistAgentState()` 另存一份 agent state 文件。
- `getAgentStatus()` 当前更偏内存中 agent，不能完整表达“存在但未加载”。

本计划目标是收敛这些口径，先形成可测试、可观察、可恢复的生命周期模型。

## 目标

1. 明确智能体生命周期、计算状态、加载状态三类状态的边界。
2. 让状态查询能覆盖内存中、已卸载、已暂停、已终止、不可恢复等情况。
3. 实现保守的 idle agent 卸载策略，避免卸载正在执行或有消息的 agent。
4. 统一按需恢复加载入口，消息处理和状态查询都能复用。
5. 为后续 M3 任务恢复提供稳定的 agent 恢复基础。

## 非目标

1. 不实现完整任务断点续跑。任务恢复属于 M3。
2. 不恢复重启前正在执行中的 LLM 调用或工具调用。M2-001 只恢复 agent 实例和可观察状态。
3. 不改变结构化上下文记录方案。该方向由其他会话推进。
4. 不做角色类型、默认工具集和专业化建角。该方向由其他会话推进。
5. 不重写 Agent、Runtime、MessageBus 的整体架构。

## 状态模型

M2-001 建议把智能体状态拆成三层，而不是继续混用一个 `status`。

### 1. 生命周期状态 lifecycleStatus

来源以 org metadata 为准。

| 状态         | 含义                           | 是否可恢复                         |
| ------------ | ------------------------------ | ---------------------------------- |
| `active`     | 智能体存在且未暂停、未终止     | 是                                 |
| `paused`     | 用户或系统主动暂停             | 是，但恢复后仍保持暂停，不自动执行 |
| `stopped`    | 已停止运行但未终止，保留元数据 | 视恢复记录而定                     |
| `terminated` | 已终止，不再恢复               | 否                                 |

### 2. 计算状态 computeStatus

来源以 runtime state 为准，用于描述当前执行过程。

| 状态          | 含义                          | 卸载策略              |
| ------------- | ----------------------------- | --------------------- |
| `idle`        | 当前没有执行中的 LLM/工具处理 | 可作为卸载候选        |
| `waiting_llm` | 正在等待 LLM 返回             | 不卸载                |
| `processing`  | 正在处理消息或工具结果        | 不卸载                |
| `stopping`    | 正在停止                      | 不卸载                |
| `stopped`     | 计算层停止                    | 可结合 lifecycle 判断 |
| `terminating` | 正在终止                      | 不恢复、不卸载        |

### 3. 加载状态 loaded

来源以 `runtime._agents.has(agentId)` 为准。

| loaded  | 含义                           |
| ------- | ------------------------------ |
| `true`  | 内存中存在 Agent 实例          |
| `false` | org 中存在，但当前未加载到内存 |

### 4. 恢复状态 recoveryStatus

新增为状态视图字段，不一定马上持久化为独立字段。

| 状态            | 含义                              |
| --------------- | --------------------------------- |
| `ready`         | 可按需恢复                        |
| `loaded`        | 已在内存中                        |
| `paused`        | 可恢复状态，但不自动执行          |
| `terminated`    | 不可恢复                          |
| `role_missing`  | 角色缺失，无法恢复                |
| `state_missing` | 缺少持久化状态，但 org 元数据存在 |
| `state_corrupt` | 持久化状态损坏                    |
| `not_found`     | org 和内存中均不存在              |

## 重启后自动恢复原则

M2-001 只处理 agent 实例恢复，不主动推进任务执行。任务状态的自动执行策略记录如下，供 M3 使用：

| 任务状态    | 重启后策略                                                 |
| ----------- | ---------------------------------------------------------- |
| `pending`   | 可自动恢复执行                                             |
| `waiting`   | 自动恢复监听，条件满足后继续                               |
| `paused`    | 恢复暂停态，不自动继续执行                                 |
| `running`   | 只有存在可恢复 checkpoint 时自动恢复；否则转入等待恢复决策 |
| `completed` | 不恢复                                                     |
| `failed`    | 不自动恢复，等待用户重试                                   |
| `cancelled` | 不恢复                                                     |
| `timeout`   | 不恢复                                                     |

M2-001 的实现边界：

- 可以恢复 agent 实例、元数据、活动时间、任务绑定关系。
- 不自动重放重启前进行中的 LLM 请求。
- 不自动重放可能有副作用的工具调用。
- 不主动恢复 `paused` agent 的执行。

## 详细任务

### T-01 状态视图设计与测试夹具

产出：

- 设计统一状态视图结构，例如 `AgentLifecycleView`。
- 新增或更新测试夹具，能构造：
  - 内存中 active agent
  - org 中存在但未加载 agent
  - paused agent
  - terminated agent
  - role missing agent
  - corrupted persisted state

建议字段：

```ts
interface AgentLifecycleView {
  id: string;
  roleId: string | null;
  roleName: string | null;
  parentAgentId: string | null;
  taskId: string | null;
  lifecycleStatus: 'active' | 'paused' | 'stopped' | 'terminated' | 'missing';
  computeStatus: string | null;
  loaded: boolean;
  recoverable: boolean;
  recoveryStatus: string;
  queueDepth: number;
  conversationLength: number;
  lastActiveAt: string | null;
  lastLoadedAt?: string | null;
  lastUnloadedAt?: string | null;
  lastRecoveredAt?: string | null;
}
```

验收：

- 状态视图能表达 loaded=false 但 recoverable=true 的 agent。
- 状态视图不把 terminated agent 误判为可恢复。

### T-02 扩展 AgentManager 状态查询

改动点：

- 增加 `getAgentLifecycleView(agentId)` 或等价方法。
- 调整 `getAgentStatus(agentId)`，避免仅因 `_agents` 中没有实例就返回 `null`。
- 保留旧调用方兼容字段，如 `id`、`roleId`、`roleName`、`queueDepth`。
- 对 role missing、state missing、state corrupt 做明确输出。

验收：

- 内存中 agent 查询显示 `loaded=true`。
- 已卸载但 org 中存在的 agent 查询显示 `loaded=false`、`recoverable=true`。
- 终止 agent 查询显示 `recoverable=false`。

### T-03 安全卸载策略

改动点：

- 新增 `unloadIdleAgents(options)` 或等价方法。
- 只卸载满足全部条件的 agent：
  - 非 `root`
  - 非 `user`
  - `lifecycleStatus === "active"`
  - `computeStatus === "idle"` 或无 compute status
  - queue depth 为 0
  - 不在 LLM 调用中
  - 未处于 terminate/stopping
  - idle 时间超过阈值
- 卸载前调用 `persistAgentState(agentId)`。
- 卸载后从 `_agents` 移除，但保留 org
  metadata、taskId、parentAgentId、lastActiveAt。
- 记录 `lastUnloadedAt` 或等价日志事件。

验收：

- idle agent 可卸载。
- root/user 不卸载。
- processing/waiting_llm/paused/有队列消息的 agent 不卸载。
- 卸载后状态 API 仍能查到该 agent。

### T-04 按需恢复加载

改动点：

- 收敛 `getAgentOrLoad()` 的恢复逻辑。
- 确保恢复时补齐：
  - `agentName`
  - `roleId`
  - `roleName`
  - `parentAgentId`
  - `taskId`
  - `lastActiveAt`
  - `computeStatus`
- 如果状态文件不存在，但 org metadata 完整，可以从 org 恢复最小可用 agent。
- 如果 role 缺失，返回 `null` 并在状态视图中标记 `role_missing`。
- 恢复成功后记录 `lastRecoveredAt` 或等价日志事件。

验收：

- 卸载后的 agent 可通过 `getAgentOrLoad()` 恢复到内存。
- 恢复后的 `_agentMetaById` 保留 taskId 和 parentAgentId。
- role missing 时不崩溃，返回明确不可恢复原因。

### T-05 消息处理接入按需加载

改动点：

- 检查 `RuntimeMessaging` 当前取 agent 的路径。
- 对内存中不存在但 org 中存在且 recoverable 的 agent，处理消息前调用
  `getAgentOrLoad()`。
- 如果恢复失败，消息不应静默丢失；应记录安全失败摘要，为 M4 dead-letter 做准备。

验收：

- 已卸载 agent 收到新消息时能自动加载并处理。
- 恢复失败时消息仍可追踪，不造成无限循环。

### T-06 持久化与恢复边界测试

测试建议：

- `test/platform/agent_lifecycle_recovery.test.ts`
- 如需要，也可拆为：
  - `test/platform/agent_lifecycle_view.test.ts`
  - `test/platform/agent_unload_restore.test.ts`

覆盖场景：

1. agent 创建后状态视图完整。
2. idle agent 被卸载，状态仍可见。
3. 卸载后按需恢复。
4. queued message 触发恢复。
5. paused agent 重启后保持 paused，不自动执行。
6. terminated agent 不恢复。
7. role missing / state corrupt 返回明确状态。

### T-07 管理 API 最小对齐

改动点：

- 如果现有 `/api/agents` 或 agent detail API 已返回状态，补充：
  - `loaded`
  - `recoverable`
  - `recoveryStatus`
  - `lifecycleStatus`
  - `computeStatus`
  - `lastActiveAt`
- 不要求本里程碑做完整 UI 重设，但不能让前端因新增状态缺字段崩溃。

验收：

- Agents 页面或 API 测试能看到 unloaded/recoverable 状态。
- 控制动作继续遵守 M1-003 语义。

### T-08 文档与编排状态

产出：

- `docs/features/2026-07-04-m2-001-agent-lifecycle-recovery-result.md`
- `.claude/orchestration/runtime-reliability-milestones/features.json`
- `.claude/orchestration/runtime-reliability-milestones/state.json`

状态要求：

- M2-001 完成后记录测试、审查和限制。
- 若发现任务恢复依赖缺口，记录到 M3，不在 M2-001 偷做。

## 建议文件范围

预计主要涉及：

- `src/platform/runtime/agent_manager.ts`
- `src/platform/runtime/runtime_messaging.ts`
- `src/platform/services/http/http_server.ts`
- `src/types/agent.ts`
- `src/types/global.ts`
- `test/platform/agent_lifecycle_recovery.test.ts`
- `test/web/agent-lifecycle-status.test.js`（如 API/前端服务需要）

可能只读参考：

- `src/platform/core/org_primitives.ts`
- `src/platform/services/task/task_state_manager.ts`
- `docs/features/task-state-model.md`
- `docs/features/2026-07-04-runtime-reliability-milestone-roadmap.md`

## 验证命令

最小验证：

```bash
bun test test/platform/agent_lifecycle_recovery.test.ts
npm run type-check
git diff --check
```

如涉及 API 或前端服务：

```bash
bun test test/web/agent-lifecycle-status.test.js
npm run build --prefix web/modern
```

建议回归：

```bash
bun test test/platform/agent_task_control_actions.test.ts test/platform/runtime_messaging_pause.test.ts
```

## 审查重点

1. 是否把 lifecycle、compute、loaded 三层状态混淆。
2. 是否误卸载 root/user、paused、processing、waiting_llm 或有队列消息的 agent。
3. 是否在恢复时丢失 taskId、parentAgentId、agentName。
4. 是否把 terminated agent 误恢复。
5. 是否在恢复失败时静默丢消息。
6. 是否在 API 中返回原始错误或敏感状态文件内容。

## 风险

| 风险                                | 影响                   | 缓解                                         |
| ----------------------------------- | ---------------------- | -------------------------------------------- |
| 当前历史代码有多条恢复路径          | 容易恢复字段不一致     | 优先收敛到 `getAgentOrLoad()` 和统一状态视图 |
| 卸载时机过激                        | 可能打断执行           | 第一版只卸载 idle、无队列、非系统 agent      |
| `running` 任务恢复和 agent 恢复混淆 | 可能重复执行副作用工具 | M2-001 不恢复任务执行，只恢复 agent 实例     |
| 状态 API 改动影响前端               | 页面字段兼容风险       | 保留旧字段，只增加新字段                     |
| 持久化状态损坏                      | 启动恢复失败           | 返回 `state_corrupt`，不崩溃                 |

## 待确认问题

1. `stopped` 是否保留为可恢复状态，还是统一视为不可自动恢复？
2. idle 卸载阈值是否沿用现有 `config.agent.lifecycle.idleTimeout`，还是新增单独
   `unloadIdleMs`？
3. 卸载是否删除 `_conversations` 内存缓存，还是只卸载 Agent 实例？
4. 发送到已卸载 agent 的消息是否立即触发恢复，还是由调度循环统一恢复？
5. 管理界面是否需要在 M2-001 中展示“已卸载”标签，还是只补 API 字段？

## 下一步

确认本计划后，开始执行 M2-001。执行时先建立测试和状态视图，再实现卸载与恢复，最后接入消息处理和 API 输出。
