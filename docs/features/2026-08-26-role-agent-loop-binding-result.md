# 角色与 Agent Loop 绑定交付结果

## 结论

Mission `role-agent-loop-binding`
已完成。Root、角色定义和智能体 session 的 Agent
Loop 绑定已经解耦，Provider、Codex、Grok 通过统一适配接口执行，会话工作目录由 session/thread 创建请求显式传递。

端到端对齐结论：`PASS`。所有已确认且适用的需求都有架构、feature、实现和测试证据，没有阻塞项。

## 已交付行为

- Root 使用独立系统设置，只能选择 Codex 或 Grok；保存后新请求读取新配置。
- 创建角色必须选择默认 Agent Loop。Provider
  loop 额外选择一个 OpenAI-compatible 模型 Provider。
- 创建智能体时固化 `agentLoopId` 和
  `agentLoopServiceId`；角色后续修改只影响新智能体。
- 智能体列表/详情只读展示创建快照，不存在智能体级 Agent Loop 修改 API。
- Provider、Codex、Grok 都实现 `AgentLoopAdapter`，运行时通过注册表统一调度。
- Codex `thread/start.cwd` 与 Grok `session/new.cwd`
  使用任务 workspace 的绝对路径。
- 旧角色和旧智能体在加载时迁移；旧智能体保留原 service 语义，不随当前角色或全局映射漂移。
- 设置页使用真实 Root/角色 API，替换原角色 mock 管理。

## 双向追踪

| 需求                                | 架构/Feature                 | 主要实现                                                | 验证证据                      |
| ----------------------------------- | ---------------------------- | ------------------------------------------------------- | ----------------------------- | ------------------------------- | ----------------------- |
| FR-LOOP-001 Root 独立 Loop          | DEC-LOOP-003 / T-01,T-04     | `AgentLoopRegistry`、Root 配置 API、`AgentLoopSettings` | contract、binding、UI tests   |
| FR-LOOP-002 普通智能体继承且不可改  | DEC-LOOP-002 / T-02,T-03     | `OrgPrimitives` 快照、`RuntimeLlm` 快照路由、只读详情   | binding、runtime、UI tests    |
| FR-LOOP-003 角色默认 Loop           | DEC-LOOP-002 / T-02,T-04     | 角色工具/API 校验、真实 `RoleManager`                   | binding、UI tests             |
| FR-LOOP-004 Provider 平级           | DEC-LOOP-001 / T-01,T-04     | `provider                                               | codex                         | grok` 稳定 ID、Provider adapter | contract、runtime tests |
| FR-LOOP-005 统一适配接口            | DEC-LOOP-004 / T-01,T-03     | `AgentLoopAdapter`、三类 adapter、registry dispatch     | contract、runtime tests       |
| FR-LOOP-006 session cwd             | DEC-LOOP-005 / T-03          | `workspacePath` 执行输入、Codex/Grok backend            | backend protocol tests        |
| BR-LOOP-001 Role/Agent/session 边界 | DEC-LOOP-002/005 / T-02,T-03 | 创建快照与任务 workspace                                | binding、runtime tests        |
| NFR-LOOP-001 旧数据兼容             | 迁移策略 / T-02,T-05         | load migration 与受控持久化                             | legacy migration tests        |
| NFR-LOOP-002 角色修改隔离           | 数据状态规则 / T-02,T-05     | 运行时只读 agent snapshot                               | old/new agent isolation tests |

反向检查未发现无来源的 Agent Loop 设计、实现或测试。

## 验证结果

执行日期：2026-08-26。

- 定向聚合测试：7 个文件，44/44 通过。
- 根项目 TypeScript：`npm run type-check` 通过。
- Web TypeScript 与生产构建：`npm --prefix web/modern run build` 通过。
- 格式门禁：`git diff --check` 通过。
- 代码审查：各 feature 复审及最终只读审查均无剩余 P0/P1。

当前环境没有
`bun`，因此使用仓库已配置的 Node/Vitest 路径执行等价定向测试。Vitest 报告了
`Runtime`
中既有的重复成员警告，Web 构建报告了 browserslist 数据过期提示；两者均未造成测试或构建失败，也不属于本次 Agent
Loop 变更引入的问题。

## 主要文件

- 契约与注册表：`src/platform/services/llm/agent_loops/`
- 角色/智能体持久化：`src/platform/core/org_primitives.ts`
- 运行时路由：`src/platform/runtime/runtime_llm.ts`
- Root/角色 HTTP API：`src/platform/services/http/http_server.ts`
- 设置 UI：`web/modern/src/components/settings/AgentLoopSettings.tsx`、`RoleManager.tsx`
- 架构与计划：`docs/architecture/2026-08-26-role-agent-loop-binding.md`、`docs/features/2026-08-26-role-agent-loop-binding-plan.md`
