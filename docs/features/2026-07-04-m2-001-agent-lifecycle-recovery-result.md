# M2-001 智能体生命周期与恢复结果

## 状态

- Feature: `m2-001-agent-lifecycle-recovery`
- 状态: 已完成审查修复，等待复审
- 分支: `codex/m2-001-agent-lifecycle-recovery`
- 工作区: `/Users/jin/.config/superpowers/worktrees/agent_society/m2-agent-lifecycle-recovery`

## 实现内容

1. 在 `AgentManager` 中新增统一生命周期视图。
   - `getAgentStatus()` 现在复用 `getAgentLifecycleView()`。
   - org 中存在但未加载的 agent 不再返回 `null`。
   - 状态视图区分 `lifecycleStatus`、`computeStatus`、`loaded`、`recoverable` 和 `recoveryStatus`。
   - 完全不存在的 agent 仍返回 `null`，保持旧调用方的存在性判断语义。

2. 补齐按需恢复加载。
   - `getAgentOrLoad()` 恢复时保留 `taskId`、`parentAgentId` 和 `agentName`。
   - 缺少持久化状态但 org metadata 完整时，允许从 org 恢复最小可用 agent。
   - `terminated`、`role_missing`、`state_corrupt` 返回不可恢复状态，不自动加载。
   - 恢复成功后记录 `lastLoadedAt` / `lastRecoveredAt`。

3. 新增保守 idle 卸载入口。
   - 新增 `unloadIdleAgents({ idleMs })`。
   - 只卸载 `active + idle + 无队列 + 非系统 + 非 activeProcessing + 超过 idle 阈值` 的 agent。
   - 卸载前调用 `persistAgentState()`。
   - 卸载后仅移除内存实例，保留 org metadata、runtime meta 和 activity 记录。
   - 记录 `lastUnloadedAt`。

4. 消息处理接入按需恢复。
   - `RuntimeMessaging` 在消费队列前检查未加载 agent。
   - 可恢复 agent 会先通过 `getAgentOrLoad()` 加载，再处理消息。
   - 不可恢复 agent 的 pending 消息会转为 `_blockedMessageDeliveries` 安全阻断记录，并从活跃调度队列移除，避免 `run()` 无限循环。
   - 临时加载失败仍保留队列，并记录 `_agentRecoveryFailures` 安全摘要。
   - paused agent 继续保持“不消费队列，resume 后继续”的 M1-003 语义。

5. `/api/agents` 增加生命周期字段。
   - 增加 `lifecycleStatus`、`loaded`、`recoverable`、`recoveryStatus`、`lastLoadedAt`、`lastUnloadedAt`、`lastRecoveredAt`。
   - 保留旧字段 `status`、`computeStatus`、`availableActions`、`unavailableReasons`。
   - Web `Agent` 类型和 API normalize 逻辑已补充新字段。

## 测试覆盖

新增 `test/platform/agent_lifecycle_recovery.test.ts`，覆盖：

- 已卸载但 org 中存在的 agent 状态视图。
- idle agent 可卸载，root/user、paused、waiting_llm、有队列消息的 agent 不卸载。
- 卸载 agent 可通过 `getAgentOrLoad()` 恢复，并保留任务/父级/姓名元数据。
- queued message 可触发按需恢复后处理。
- `terminated`、`role_missing`、`state_corrupt` 明确不可恢复。
- queued message 指向不可恢复 agent 时，`run()` 有界退出，队列转为安全阻断记录且不记录 payload 正文。

## 验证结果

通过：

```bash
bun test test/platform/agent_lifecycle_recovery.test.ts
bun test test/platform/agent_task_control_actions.test.ts test/platform/runtime_messaging_pause.test.ts
git diff --check
```

未通过但判断为既有环境/基线问题：

```bash
npm run type-check
```

失败原因：`tsconfig.json` 中 `baseUrl` 在当前 TypeScript 版本下触发 TS5101 弃用门禁。临时加 `ignoreDeprecations` 后继续检查，会暴露既有 React/Zustand/Node/DOM 类型依赖缺失等大量基线错误，超出 M2-001 范围。

补充检查：

```bash
npx tsc --noEmit --ignoreDeprecations 6.0 2>&1 | rg "runtime_messaging|agent_lifecycle_recovery|agent_manager|http_server|web/modern/src/services/api|web/modern/src/types/agent"
```

结果：未命中本次改动文件。

```bash
npm run build --prefix web/modern
```

失败原因：当前 worktree 缺少 `vite/client`、`node` 类型定义，并同样触发 TS5101 `baseUrl` 弃用门禁。该问题不是本轮生命周期代码引入。

## M3 边界

M2-001 只恢复 agent 实例和状态可观察性，不做任务断点续跑：

- 不自动重放重启前 LLM 调用。
- 不自动重放可能有副作用的工具调用。
- `pending / waiting / running` 任务的 checkpoint 与恢复策略留给后续任务恢复里程碑。

## 剩余风险

- `_agentRecoveryFailures` 目前是内存安全摘要，后续消息队列可靠性里程碑应接入 dead-letter 或持久化失败记录。
- `_blockedMessageDeliveries` 目前是运行时内存阻断记录，只覆盖 M2-001 的无限循环与可观察性边界；完整 dead-letter、重试和人工恢复入口留给消息队列可靠性里程碑。
- `unloadIdleAgents()` 已实现，但需要后续接入调度器或运行时定时策略后才会自动执行。
- `state_corrupt` 以 JSON 读取失败或 ID 不匹配为判断，尚未做完整 schema 校验。
