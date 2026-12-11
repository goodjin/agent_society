# GAP-004 组织权限规则计划

## 范围

明确并测试早期 PRD 中的组织硬约束：`parentAgentId`
自动填充和显式不一致失败、角色归属、跨任务通信、Root 每个 `taskId`
直接子智能体复用。

## 非范围

- 不重写组织模型。
- 不改变已明确的 V1 非目标。
- 不引入多租户权限。

## 涉及文件

- `src/platform/core/org_primitives.ts`
- `src/platform/runtime/tool_executor.ts`
- `src/platform/services/permissions/cross_task_permission_manager.ts`
- `test/platform/org_primitives.test.js`
- `test/platform/cross_task_permission.test.js`
- `test/prd/org_permission_acceptance.test.ts`

## 任务步骤

- `T-01` 把早期 PRD 的组织硬约束整理成测试用例表。
- `T-02` 补 parentAgentId 自动填充和显式冲突失败测试。
- `T-03` 补“只能基于自己创建的子角色生成子智能体”的权限测试。
- `T-04` 补跨任务通信许可和拒绝路径测试。
- `T-05` 补 Root 单 task 直接子智能体复用测试。

## 验收标准

- 越权路径返回明确错误，不是静默忽略。
- 权限失败日志或错误对象包含可定位原因。
- 组织权限测试纳入 PRD 验收入口。

## 验证命令

- `bun test test/platform/org_primitives.test.js`
- `bun test test/platform/cross_task_permission.test.js`
- `bun test test/prd/org_permission_acceptance.test.ts`
- `npm run test:prd`

## 回滚/风险

- 回滚方式：恢复相关权限测试和实现修改。
- 风险：早期 PRD 的工具名与现有实现名不完全一致，执行时应以语义对齐为主，并在文档中记录命名差异。
