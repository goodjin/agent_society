# M3 任务恢复与断点续跑结果

## 状态

- feature_id: `m3-task-recovery-resume`
- status: `completed`
- test_status: `passed`
- audit_status: `pending`
- 分支: `codex/m3-task-recovery-resume`

## 实现内容

1. 在 `TaskRecoveryService` 中新增恢复决策模型：
   - `auto_start`
   - `resume_waiting`
   - `keep_paused`
   - `resume_from_checkpoint`
   - `needs_recovery_decision`
   - `owner_unavailable`
   - `terminal_ignored`

2. 新增 `evaluateTaskRecovery(task)`：
   - `pending` 评估为 `auto_start`
   - `waiting` 评估为 `resume_waiting`
   - `paused` 评估为 `keep_paused`
   - `running + checkpoint.canResume=true` 评估为 `resume_from_checkpoint`
   - `running + no checkpoint` 评估为 `needs_recovery_decision`
   - owner 缺失或不可恢复时评估为 `owner_unavailable`

3. 恢复通知改为结构化 payload：
   - 只对 `auto_start`、`resume_waiting`、`resume_from_checkpoint` 发送通知。
   - `paused` 不自动 resume，也不发送执行通知。
   - `running + no checkpoint` 不自动重跑。
   - checkpoint 只包含 `checkpointId`、`canResume`、`createdAt`，不返回原始
     `checkpoint.summary`。

4. owner 可用性检查：
   - owner 已加载时直接通知。
   - owner 已卸载时通过 M2-001 的 `getAgentOrLoad()` 按需恢复。
   - owner 不可恢复时记录 blocked reason，不把任务直接置为 failed。

5. 恢复状态持久化：
   - 恢复结果写入 `task.metadata.recovery`。
   - 保留原有 `metadata` 字段，不覆盖业务元数据。

6. `/api/tasks/recovery/status` 改为返回安全恢复摘要：
   - 输出 service 计数和 `tasks[]` 的 recovery decision。
   - 不返回 task objective、progress、checkpoint
     summary、完整 checkpoint、payload、工具结果或 LLM 原文。

7. 审查修复：
   - `safeCheckpointSummary()` 不再读取或截断 `checkpoint.summary`。
   - 通知 payload 和 recovery status API 都只返回 checkpoint 元数据。
   - 补充 `SECRET_CHECKPOINT_SUMMARY_TOKEN` 回归测试，防止任意 checkpoint
     summary 外泄。

## 验证

已通过：

```bash
bun test test/platform/task_recovery_resume.test.ts
bun test test/platform/task_recovery_status_api.test.ts
bun test test/prd/task_state_acceptance.test.ts
bun test test/platform/agent_lifecycle_recovery.test.ts test/platform/agent_task_control_actions.test.ts
npx prettier --check src/platform/services/task/task_recovery_service.ts src/platform/routes/task_api_handler.ts test/platform/task_recovery_resume.test.ts test/platform/task_recovery_status_api.test.ts
git diff --check
```

`npm run type-check` 未通过，失败点仍是既有 TS5101 `baseUrl` 弃用门禁：

```text
tsconfig.json(20,5): error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0.
```

补充运行：

```bash
npx tsc --noEmit --ignoreDeprecations 6.0 2>&1 | rg "task_recovery_service|task_state_manager|task_api_handler|task_recovery_resume|task_recovery_status_api"
```

结果未命中本次改动文件。

## 边界

- 未实现 M4 消息 dead-letter。
- 未实现 M5 工作空间命令幂等恢复。
- 未改变 M2-001 agent lifecycle 模型。
- 未改变 M1-003 `resume` / `retry` 控制动作语义。
