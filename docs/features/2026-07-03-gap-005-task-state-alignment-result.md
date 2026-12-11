# GAP-005 任务状态对齐结果

## 任务范围

- `feature_id`: `gap-005-task-state-alignment`
- `task_ref`: `T-01~T-05`
- 覆盖目标：`FR-005`、`AC-005-01`、`NFR-006`

## 修改内容

- 在 `TaskStateManager` 中建立唯一状态表：
  - 状态全集：`pending`、`running`、`waiting`、`paused`、`completed`、`failed`、`cancelled`、`timeout`
  - 未完成/可恢复通知状态：`pending`、`running`、`waiting`、`paused`
  - 终态：`completed`、`failed`、`cancelled`、`timeout`
- `TaskRecoveryService` 复用统一终态判定，`timeout`
  会和其他终态一样清理恢复通知记录。
- `TaskAPIHandler.getTasks()` 保持外部展示兼容：内部 `running` 对外映射为
  `active`，不写回内部状态。
- 新增 `docs/features/task-state-model.md`，记录状态表、状态流转图和恢复策略。
- 新增
  `test/prd/task_state_acceptance.test.ts`，覆盖正常流转、失败流转、恢复判定和 API 映射兼容。
- 更新 PRD manifest 和 README，将 `AC-005-01` 纳入 `npm run test:prd`
  的直接验收。

## 状态表结论

| 分类          | 状态                                          |
| ------------- | --------------------------------------------- |
| 未完成        | `pending`、`running`、`waiting`、`paused`     |
| 可恢复通知    | `pending`、`running`、`waiting`、`paused`     |
| 终态/不可继续 | `completed`、`failed`、`cancelled`、`timeout` |

`checkpoint.canResume === true`
仍是断点续传能力判定；它和“未完成任务需要恢复通知”是两个不同维度。

## NFR-006 边界

本次只覆盖任务恢复服务对未完成任务的恢复通知边界，以及终态任务不再继续的判定。智能体进程、消息队列、工具执行中间态的全量自动恢复仍按审计报告保持
`partial`，未在本 GAP 中声明为全部通过。

## 验证结果

- `bun test test/task_recovery_test.mjs`：退出码 0；该文件在 Bun 下未注册
  `bun:test` 用例，输出为 `0 pass / 0 fail`。
- `bun test test/prd/task_state_acceptance.test.ts`：5 pass / 0 fail。
- `npm run test:prd`：15 pass / 0 fail。
- `npm run type-check`：通过。

## 业务代码变更

有最小业务代码变更：

- `task_state_manager.ts`：新增状态表与判定函数，`getIncompleteTasks()`
  改为复用统一判定。
- `task_recovery_service.ts`：终态判断改为统一判定。
- `task_api_handler.ts`：补齐任务状态分支的 `agentId/agentInfo`
  局部变量，并导出 API 状态映射常量。

未修改 web/UI，未处理 GAP-006 及后续项，未提交、未推送。
