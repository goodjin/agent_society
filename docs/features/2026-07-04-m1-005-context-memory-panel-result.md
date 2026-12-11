# M1-005 上下文与记忆管理面板结果

## 任务范围

- `feature_id`: `m1-005-context-memory-panel`
- `task_ref`: `M1-005/T-01~T-04`
- `plan_doc`: `docs/features/2026-07-04-module-enhancement-milestone-plan.md`
- 目标：在智能体详情中展示上下文使用、压缩动作、历史摘要和记忆入口。

## 实现内容

1. 后端上下文状态 API
   - 新增 `GET /api/agent/:agentId/context`。
   - 返回 token 使用量、最大限制、使用比例、状态、阈值、是否建议压缩。
   - 返回历史摘要元数据：消息总数、角色分布、工具调用标记、最近消息元数据。
   - 不返回原始消息正文。

2. 后端上下文压缩 API
   - 新增 `POST /api/agent/:agentId/context/compress`。
   - 校验 `summary` 和 `keepRecentCount`。
   - 复用运行时 `_executeCompressContext` 或 `ConversationManager.compress`。
   - 返回压缩前后状态、消息计数、成功/无需压缩结果。

3. 记忆入口摘要
   - `MemorySystem.getMemoryOverview(agentId)` 返回记忆文件入口。
   - 只返回文件名、由文件名派生的标题、大小和更新时间，不读取或返回记忆正文衍生内容。

4. 前端智能体详情面板
   - `AgentDetailModal` 加载上下文/记忆状态。
   - 展示 token 使用、状态标签、压缩建议、历史摘要和记忆入口。
   - 提供手动压缩按钮，并展示成功结果或失败原因。

## 验证

- `bun test test/platform/context_memory_panel.test.ts test/web/context-memory-panel.test.js`
  - 8 pass / 0 fail
- `npm run type-check`
  - passed
- `npm run build --prefix web/modern`
  - passed
  - 构建时存在 Browserslist 数据较旧提示，未影响构建。
- `git diff --check`
  - passed

## 安全边界

- `/api/agent/:id/context` 不返回原始会话消息正文。
- `/api/agent/:id/context` 不返回记忆文件正文。
- `/api/agent/:id/context` 不返回从记忆正文提取的 Markdown heading。
- 压缩接口响应不回显用户提交的 `summary`。
- 无智能体、无历史、非法 summary 均返回明确错误。

## 审查修复

- 已处理 Blocker：`MemorySystem.getMemoryOverview()` 不再读取 `.md`
  正文，也不再返回 `memory.entries[].headings`。
- 已处理 Major：`test/web/context-memory-panel.test.js`
  改为可执行行为测试，覆盖 API
  endpoint/method/body、loading/error/success 状态和 compress 成功/失败路径。
- 当前 `audit_status` 已恢复为 `pending`，等待重新审查。

## 限制

- 手动压缩摘要由前端生成管理摘要，当前未调用 LLM 生成语义级历史总结。
- 记忆入口当前只展示文件级摘要，不提供记忆正文查看或编辑。
- 上下文面板依赖 `ConversationManager` 内存中已有会话；无会话时返回
  `conversation_not_found`。

## 后续审查关注点

- 确认手动压缩摘要语义是否足够，是否需要接入 LLM 摘要生成。
- 确认 `context_not_found` 在 UI 上是否需要更温和的空态。
- 确认后续 M1-006 健康监控是否应复用 `GET /api/agent/:id/context` 的状态结构。
