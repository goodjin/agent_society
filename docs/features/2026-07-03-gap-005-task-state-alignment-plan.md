# GAP-005 任务状态对齐计划

## 范围

统一任务状态枚举、状态流转图、恢复策略，覆盖 `FR-005`、`AC-005-01`、`NFR-006`。

## 非范围

- 不新增复杂调度系统。
- 不改变任务业务语义之外的 UI 布局。
- 不处理长期自主运行能力。

## 涉及文件

- `src/platform/services/task/task_state_manager.ts`
- `src/platform/services/task/task_recovery_service.ts`
- `src/platform/routes/task_api_handler.ts`
- `src/platform/runtime/task_history_manager.ts`
- `test/task_recovery_test.mjs`
- `test/prd/task_state_acceptance.test.ts`

## 任务步骤

- `T-01` 提取当前任务状态枚举和 API 返回状态，形成唯一状态表。
- `T-02` 在计划或架构文档中补状态流转图。
- `T-03` 对齐状态管理器、恢复服务、API 的状态命名。
- `T-04` 补正常流转和异常恢复测试。
- `T-05` 将状态验收纳入 `test:prd`。

## 验收标准

- 文档、代码枚举、API、测试使用同一状态集合。
- 恢复策略有明确的可继续、失败、终止判断。
- 测试覆盖至少一个成功流转和一个失败恢复路径。

## 验证命令

- `bun test test/task_recovery_test.mjs`
- `bun test test/prd/task_state_acceptance.test.ts`
- `npm run test:prd`
- `npm run type-check`

## 回滚/风险

- 回滚方式：恢复状态枚举、API 输出和测试。
- 风险：状态名调整会影响前端和外部调用方；执行时需要先兼容旧字段或明确迁移说明。
