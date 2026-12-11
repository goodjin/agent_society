# GAP-006 管理界面真实数据结果

## 结论

已完成核心实现：`Agents` 页面移除默认硬编码 mock，改为读取真实
`/api/agents`；`Tasks` 页面继续读取真实 `/api/tasks`，并补齐加载、空态、失败态和
`running -> active` 展示兼容。

`FR-011`、`AC-011-01`、`AC-011-02` 在 PRD manifest 中保持
`pending`。当前覆盖证明了页面与服务层不再依赖默认 mock，但还没有真实浏览器连接后端的组件级或端到端验收，因此不标记为
`pass`。

## 变更

- `web/modern/src/services/api.ts`
  - 新增 `agentsApi.getAll()`。
  - 新增 agents/tasks payload 归一化，兼容 `{ agents, count }`、`{ tasks }`
    和数组回退。
  - Agent 归一化保留后端扩展字段；`createdAt: null` 不再伪造成 1970 时间。
  - 将旧任务状态 `running` 归一化为 API 展示口径 `active`，并提供
    `taskMatchesStatus()` 让 Running 筛选继续命中 `active`。
- `web/modern/src/pages/Agents.tsx`
  - 删除默认 mock agents。
  - 增加真实数据加载、空态、失败态。
- `web/modern/src/pages/Tasks.tsx`
  - 使用归一化后的 tasks。
  - 增加明确空态/筛选空态/失败态文案。
  - 修正 Running 筛选和计数对 `active` 的兼容。
- `web/modern/src/types/agent.ts`
  - 补充后端 `/api/agents` 展示所需的可选字段。
- `test/web/agent-list.test.js`
  - 覆盖 agents 真实载荷、空态、失败态。
  - 覆盖 tasks 真实载荷、空态、失败态和 `running -> active` 筛选兼容。
  - 覆盖页面实际使用的 `getCollectionViewState()`，并静态验证 `Agents.tsx`
    不再包含默认 `mockAgents`。
- `web/modern/src/pages/pageState.ts`
  - 提供 Agents/Tasks 共享的集合页面状态判定函数。
- 构建链路补齐
  - `web/modern/src/components/artifacts/ArtifactFilter.tsx`
    补缺失 JSX 闭合标签。
  - `web/modern/src/hooks/useDashboard.ts` 补 Monitoring 页面既有导入需要的
    `useLogs()`。

## 验证

- `npm run build:web`：通过。
- `bun test test/web/agent-list.test.js`：通过，16 个测试。
- `npm run test:prd`：通过，15 个测试。
- `npm run type-check`：通过。

## 未覆盖边界

- 未新增 React 组件测试框架，避免为 GAP-006 引入大依赖。
- 未执行真实浏览器连接运行中后端的端到端验收。
- 创建智能体按钮保持禁用展示，未实现创建流程；该能力不在本 GAP 范围内。
