# M3 任务恢复与断点续跑计划

## 背景

M2-001 已完成智能体生命周期与恢复，解决了 agent 层的可见性、卸载、按需加载和不可恢复消息阻断问题。M3 在此基础上处理任务层恢复：系统重启后，哪些任务可以继续、哪些只能恢复监听、哪些必须等待人工决策。

当前代码已有基础能力：

- `TaskStateManager`
  - 维护 8 个 PRD 任务状态。
  - 提供 `getIncompleteTasks()` 和 `getResumableTasks()`。
  - 支持 `checkpoint.canResume`。
- `TaskRecoveryService`
  - 定期扫描未完成任务。
  - 按负责人分组并发送 `task_recovery_notification`。
  - 提供 `/api/tasks/recovery/status` 的基础服务状态。
- `TaskAPIHandler`
  - 支持任务暂停、恢复、取消、重试等控制动作。

主要缺口：

- `pending`、`waiting`、`paused`、`running`
  被统一当成 incomplete，没有明确不同恢复动作。
- `running`
  任务是否可自动继续缺少 checkpoint 判定，存在重复执行副作用工具的风险。
- 恢复通知只是一段文本，没有结构化 recovery decision / recovery status。
- owner agent 不在内存、不可恢复、任务负责人缺失等场景缺少稳定记录。
- `/api/tasks/recovery/status` 只列 incomplete
  tasks，无法说明每个任务“会自动执行、只监听、保持暂停、等待决策、不可恢复”的原因。

## 目标

1. 为任务恢复建立明确的策略模型。
2. 重启后自动处理 `pending`、`waiting`、`paused`、`running` 的不同恢复语义。
3. 只在安全条件下自动恢复 `running` 任务，避免重复执行 LLM/tool/command 副作用。
4. 在任务状态/API 中暴露 recovery decision 和原因。
5. 给后续 M4 消息队列可靠性提供恢复失败和待人工处理的输入。

## 非目标

1. 不实现完整消息 dead-letter。该内容属于 M4。
2. 不实现工作空间命令幂等恢复。该内容属于 M5。
3. 不自动重放未记录 checkpoint 的 LLM 调用或工具调用。
4. 不改变 M2-001 的 agent lifecycle 状态模型。
5. 不重构整套任务/消息/agent 调度系统。

## 恢复策略模型

建议新增恢复决策层，而不是只复用任务 `status`。

### TaskRecoveryDecision

| decision                  | 含义                            | 自动行为                         |
| ------------------------- | ------------------------------- | -------------------------------- |
| `auto_start`              | `pending` 任务可安全启动        | 发送启动/继续通知给负责人        |
| `resume_waiting`          | `waiting` 任务恢复监听          | 发送监听恢复通知，不强制推进状态 |
| `keep_paused`             | `paused` 任务保持暂停           | 不发送执行通知，只记录恢复状态   |
| `resume_from_checkpoint`  | `running` 且 checkpoint 可恢复  | 发送带 checkpoint 的恢复通知     |
| `needs_recovery_decision` | `running` 但无可恢复 checkpoint | 不自动继续，等待人工恢复/重试    |
| `owner_unavailable`       | 负责人缺失或不可恢复            | 不自动继续，记录阻断原因         |
| `terminal_ignored`        | 终态任务                        | 不参与恢复                       |

### 状态到恢复动作

| 任务状态                                | 恢复动作                         |
| --------------------------------------- | -------------------------------- |
| `pending`                               | 自动恢复执行，通知负责人启动任务 |
| `waiting`                               | 恢复监听，条件满足后继续         |
| `paused`                                | 恢复暂停态，不自动 resume        |
| `running` + `checkpoint.canResume=true` | 按 checkpoint 恢复               |
| `running` + 无 checkpoint               | 标记等待恢复决策，不自动重跑     |
| `completed`                             | 忽略                             |
| `failed`                                | 忽略，等待用户重试               |
| `cancelled`                             | 忽略                             |
| `timeout`                               | 忽略，等待用户显式重试           |

## 数据模型建议

在任务状态中增加或维护以下恢复字段。第一阶段可存在 `metadata.recovery`
下，降低 schema 迁移风险。

```ts
interface TaskRecoveryMetadata {
  decision: string;
  reason: string;
  recoverable: boolean;
  autoExecutable: boolean;
  ownerAgentId: string | null;
  checkpointId?: string | null;
  lastEvaluatedAt: string;
  lastNotifiedAt?: string | null;
  notificationId?: string | null;
  blockedReason?: string | null;
}
```

建议输出到 API 的只包含安全摘要：

- 不返回完整 task payload。
- 不返回 LLM/tool 原始错误正文。
- checkpoint 只返回 `checkpointId`、`summary`、`canResume`
  和时间，不返回可能含敏感内容的 payload。

## 详细任务

### T-01 恢复策略评估器

新增或补充 `TaskRecoveryService.evaluateTaskRecovery(task)`。

输入：

- task state
- owner agent lifecycle view
- checkpoint
- runtime/task manager 状态

输出：

```ts
{
  taskId: string;
  status: string;
  decision: string;
  recoverable: boolean;
  autoExecutable: boolean;
  reason: string;
  ownerAgentId: string | null;
  checkpointId?: string | null;
}
```

验收：

- `pending -> auto_start`
- `waiting -> resume_waiting`
- `paused -> keep_paused`
- `running + canResume -> resume_from_checkpoint`
- `running + no checkpoint -> needs_recovery_decision`
- terminal task -> `terminal_ignored`

### T-02 负责人恢复前置检查

恢复通知前，先确认负责人可用：

- ownerAgentId 从 `ownerAgentId || entryAgentId` 取得。
- 如果 owner agent 在内存中，直接可通知。
- 如果 owner agent 已卸载，调用 M2-001 的 `getAgentOrLoad()`。
- 如果 owner agent `terminated / role_missing / state_corrupt`，标记
  `owner_unavailable`。

验收：

- owner 已卸载时能按需加载并通知。
- owner 不可恢复时不丢任务，记录 blocked reason。
- 不直接把任务转 failed，除非用户明确选择。

### T-03 结构化恢复通知

替换或增强当前纯文本 `task_recovery_notification`。

建议 payload：

```json
{
  "type": "task_recovery_notification",
  "message_type": "system",
  "taskId": "task-1",
  "status": "running",
  "decision": "resume_from_checkpoint",
  "recoveryReason": "checkpoint_can_resume",
  "checkpoint": {
    "checkpointId": "ckpt-1",
    "summary": "已完成需求分析，下一步继续实现",
    "canResume": true
  }
}
```

验收：

- `pending` 通知带 `decision=auto_start`。
- `waiting` 通知带 `decision=resume_waiting`。
- `running + checkpoint` 通知带 checkpoint 安全摘要。
- `paused` 不发送执行通知，只记录状态。
- `running + no checkpoint` 不发送自动继续通知。

### T-04 恢复状态持久化

在每次恢复评估后，更新任务状态中的 `metadata.recovery`。

验收：

- `/api/tasks/:id` 或恢复状态 API 可看到 recovery decision。
- 重启后已经评估过的任务仍保留最近恢复状态。
- 不覆盖任务原有 metadata 中的其他字段。

### T-05 恢复服务状态 API 增强

增强 `GET /api/tasks/recovery/status`。

建议输出：

```json
{
  "service": {
    "isRunning": true,
    "incompleteTaskCount": 3,
    "autoExecutableCount": 1,
    "waitingCount": 1,
    "pausedCount": 1,
    "blockedCount": 0
  },
  "tasks": [
    {
      "id": "task-1",
      "status": "running",
      "decision": "needs_recovery_decision",
      "recoverable": true,
      "autoExecutable": false,
      "reason": "running_without_checkpoint"
    }
  ]
}
```

验收：

- API 能区分 auto executable、waiting、paused、blocked。
- 终态任务不出现在默认恢复列表。
- 不泄漏 task payload、原始错误正文或工具结果。

### T-06 手动恢复/重试边界

明确已有任务控制动作和恢复决策的关系：

- `resume` 用于 `paused/waiting/pending`，可以转为 `running` 并发送继续消息。
- `retry` 用于 `failed/cancelled/timeout` 或 `needs_recovery_decision`
  的 running 任务，但要清 checkpoint 或创建新 checkpoint。
- `running + no checkpoint` 不由恢复服务自动 `resume`。

本阶段可先文档化并通过测试保护现有行为；若需要 API 调整，保持向后兼容。

验收：

- paused 任务不会因为 recovery service 自动变 running。
- running 无 checkpoint 不会自动发送继续执行消息。
- 用户显式 retry/resume 仍按 M1-003 行为工作。

### T-07 测试

建议新增：

- `test/platform/task_recovery_resume.test.ts`
- 如涉及 API：`test/platform/task_recovery_status_api.test.ts`

覆盖：

1. `pending` 自动生成 `auto_start` 通知。
2. `waiting` 生成 `resume_waiting` 通知。
3. `paused` 只记录 `keep_paused`，不发送执行通知。
4. `running + checkpoint.canResume=true` 生成 `resume_from_checkpoint` 通知。
5. `running + no checkpoint` 标记 `needs_recovery_decision`，不发送通知。
6. 终态任务不参与恢复。
7. owner 已卸载时通过 `getAgentOrLoad()` 恢复后通知。
8. owner 不可恢复时记录 `owner_unavailable`。
9. API 输出 recovery decision 且不泄漏原始 payload。

### T-08 文档与编排

产出：

- `docs/features/2026-07-04-m3-task-recovery-resume-result.md`
- `.claude/orchestration/runtime-reliability-milestones/features.json` 追加 M3
  feature，或创建独立 M3 mission。

建议 feature id：

- `m3-task-recovery-resume`

## 建议文件范围

主要涉及：

- `src/platform/services/task/task_recovery_service.ts`
- `src/platform/services/task/task_state_manager.ts`
- `src/platform/routes/task_api_handler.ts`
- `test/platform/task_recovery_resume.test.ts`
- `test/platform/task_recovery_status_api.test.ts`
- `docs/features/2026-07-04-m3-task-recovery-resume-result.md`

可能只读参考：

- `src/platform/runtime/agent_manager.ts`
- `src/platform/runtime/runtime_messaging.ts`
- `docs/features/2026-07-04-m2-001-agent-lifecycle-recovery-result.md`
- `docs/features/task-state-model.md`

## 验证命令

最小验证：

```bash
bun test test/platform/task_recovery_resume.test.ts
bun test test/prd/task_state_acceptance.test.ts
git diff --check
```

如涉及 API：

```bash
bun test test/platform/task_recovery_status_api.test.ts
```

建议回归：

```bash
bun test test/platform/agent_lifecycle_recovery.test.ts
bun test test/platform/agent_task_control_actions.test.ts
```

`npm run type-check` 当前仍受既有 TS5101 `baseUrl`
弃用门禁和类型基线影响；执行时应记录是否命中本次改动文件。

## 审查重点

1. `running` 任务是否被无 checkpoint 自动重跑。
2. `paused` 任务是否被自动 resume。
3. checkpoint 是否只输出安全摘要。
4. owner 不可恢复时是否有明确 blocked 状态，而不是静默丢失。
5. recovery metadata 是否覆盖了用户/业务 metadata。
6. API 是否泄漏 task payload、错误正文、工具结果或 LLM 内容。
7. 是否与 M2-001 的 agent 按需加载语义兼容。

## 风险

| 风险                  | 影响                             | 缓解                                       |
| --------------------- | -------------------------------- | ------------------------------------------ |
| 误恢复 running 任务   | 重复执行命令、文件写入、消息发送 | 只有 checkpoint.canResume=true 才自动恢复  |
| paused 被自动继续     | 违背用户意图                     | paused 只记录 keep_paused                  |
| 恢复通知重复发送      | 负责人收到多次恢复消息           | 使用 taskId + decision + checkpointId 去重 |
| owner 不可用          | 任务无人处理                     | 记录 owner_unavailable，供 UI/API 显示     |
| checkpoint 含敏感内容 | API 或消息泄漏                   | 只传 checkpoint 安全摘要                   |

## 待确认问题

1. `running + no checkpoint` 是否新增内部子状态，如
   `waiting_recovery_decision`，还是只写入 `metadata.recovery.decision`？
2. `retry` 一个 `running + no checkpoint`
   任务时，是复用原 taskId 还是创建新 task？
3. `paused`
   任务是否需要向 owner 发送“已恢复暂停态”的系统消息，还是只在 API 中显示？
4. checkpoint 的 `summary`
   是否必须经过截断/脱敏，还是由写入 checkpoint 的调用方保证安全？
5. 恢复通知去重应按 taskId，还是按 taskId + decision + checkpointId？

## 下一步

确认本计划后，开始执行 M3。实现顺序建议：

1. 先补恢复策略评估器和测试。
2. 再接入 owner agent 可用性检查。
3. 然后改恢复通知和 metadata 持久化。
4. 最后补 API 输出和回归测试。
