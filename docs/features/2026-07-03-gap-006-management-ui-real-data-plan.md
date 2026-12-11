# GAP-006 管理界面真实数据计划

## 范围

去除 `Agents`、`Tasks` 核心页面默认 mock 依赖，接入真实 API 或明确空状态，覆盖
`FR-011`、`AC-011-01`、`AC-011-02`。

## 非范围

- 不做视觉重设计。
- 不新增复杂管理功能。
- 不把所有监控页面一次性改完。

## 涉及文件

- `web/modern/src/pages/Agents.tsx`
- `web/modern/src/pages/Tasks.tsx`
- `web/modern/src/services/api.ts`
- `src/platform/routes/task_api_handler.ts`
- `test/web/agent-list.test.js`
- `web/modern/src/pages/Agents.test.tsx`
- `web/modern/src/pages/Tasks.test.tsx`

## 任务步骤

- `T-01` 梳理 Agents 和 Tasks 页面当前 mock 数据入口。
- `T-02` 对齐后端真实 API 字段和前端类型。
- `T-03` 实现加载态、空态、失败态，用户可在浏览器中看到明确反馈。
- `T-04` 补页面测试，覆盖真实数据、空态、失败态。
- `T-05` 将 UI 验收加入 PRD 验收说明。

## 验收标准

- 用户能在浏览器里看到真实任务和智能体数据。
- 没有数据时显示明确空态，而不是 mock 样例。
- API 失败时显示错误态。
- 页面测试覆盖三种核心状态。

## 验证命令

- `npm run build:web`
- `bun test test/web/agent-list.test.js`
- `npm run test:prd`
- `npm run type-check`

## 回滚/风险

- 回滚方式：恢复页面和服务层改动。
- 风险：后端 API 字段可能不稳定；执行前应先以 GAP-005 的状态口径为准。
