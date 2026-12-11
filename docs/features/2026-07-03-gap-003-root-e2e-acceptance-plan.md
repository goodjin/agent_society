# GAP-003 Root 端到端验收计划

## 范围

建立“用户需求 -> Root -> 角色/负责人 -> 子智能体 -> 结果”的端到端测试夹具，覆盖
`FR-004`、`AC-004-01`、`AC-005-02`。

## 非范围

- 不接入真实外部 LLM。
- 不优化 Root 提示词质量。
- 不扩展 UI。

## 涉及文件

- `src/platform/core/agent_society.ts`
- `src/platform/runtime/root_context_builder.ts`
- `src/platform/runtime/task_history_manager.ts`
- `test/prd/root_e2e_acceptance.test.ts`
- `test/platform/root_context_builder.test.js`

## 任务步骤

- `T-01` 设计 mock LLM 或固定工具调用序列，避免依赖外部服务。
- `T-02` 构造用户需求提交夹具，覆盖任务创建、Root 接收、角色/子智能体派生。
- `T-03` 验证最终结果能回到任务上下文或历史记录。
- `T-04` 将该测试纳入 PRD 验收入口。

## 验收标准

- 测试可重复运行，不依赖网络和真实密钥。
- 失败时能区分 Root 未启动、角色未创建、子智能体未创建、结果未回传。
- `AC-005-02` 的任务摘要或任务上下文输出有断言。

## 验证命令

- `bun test test/prd/root_e2e_acceptance.test.ts`
- `npm run test:prd`
- `npm run type-check`

## 回滚/风险

- 回滚方式：移除新增测试夹具和 PRD manifest 映射。
- 风险：如果现有 Root 行为不稳定，先把失败固化为验收缺口，不在本 GAP 偷改业务逻辑。
