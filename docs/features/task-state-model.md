# 任务状态模型

GAP-005 将任务系统的内部状态统一为 8 个 PRD 状态。唯一代码来源是
`src/platform/services/task/task_state_manager.ts` 中的 `TASK_STATUS_MODEL`。

## 状态表

| 内部状态    | 含义                     | 是否未完成 | 是否终态 | 是否可恢复 |
| ----------- | ------------------------ | ---------- | -------- | ---------- |
| `pending`   | 已创建，尚未开始执行     | 是         | 否       | 是         |
| `running`   | 正在执行                 | 是         | 否       | 是         |
| `waiting`   | 等待输入、资源或外部条件 | 是         | 否       | 是         |
| `paused`    | 用户或系统主动暂停       | 是         | 否       | 是         |
| `completed` | 正常完成                 | 否         | 是       | 否         |
| `failed`    | 执行失败                 | 否         | 是       | 否         |
| `cancelled` | 已取消                   | 否         | 是       | 否         |
| `timeout`   | 超时终止                 | 否         | 是       | 否         |

`pending`、`running`、`waiting`、`paused` 会进入恢复服务的未完成任务集合。
`completed`、`failed`、`cancelled`、`timeout`
是终态，恢复服务不再继续通知负责人。

## 状态流转图

```mermaid
stateDiagram-v2
  [*] --> pending: createTask
  pending --> running: startTask
  pending --> cancelled: cancelTask
  pending --> timeout: timeout

  running --> waiting: waitTask
  running --> paused: pauseTask
  running --> completed: completeTask
  running --> failed: failTask
  running --> cancelled: cancelTask
  running --> timeout: timeout

  waiting --> running: condition satisfied / resume
  waiting --> cancelled: cancelTask
  waiting --> timeout: timeout

  paused --> running: resume
  paused --> cancelled: cancelTask
  paused --> timeout: timeout

  completed --> [*]
  failed --> [*]
  cancelled --> [*]
  timeout --> [*]
```

## 恢复策略

- 未完成任务：`pending`、`running`、`waiting`、`paused`。系统启动或状态变化时，
  `TaskRecoveryService` 通过 `TaskStateManager.getIncompleteTasks()`
  找到这些任务并通知负责人继续处理。
- 终态任务：`completed`、`failed`、`cancelled`、`timeout`。这些状态表示当前任务实例不再继续执行；如需重试，应创建新的任务或显式把任务重新调度到
  `pending`/`running`，不能由恢复服务自动续跑。
- 检查点恢复：`getResumableTasks()` 仍以 `checkpoint.canResume === true`
  为准，用于断点续传；它和未完成状态不是同一个概念。未完成表示需要处理，检查点表示具备从中间位置恢复的数据。

## API 兼容口径

内部状态始终使用 `running`。`TaskAPIHandler.getTasks()`
为兼容既有任务列表展示，会把内部 `running` 映射为外部
`active`。恢复状态接口仍返回内部状态名，避免把展示兼容值写回持久化状态。
