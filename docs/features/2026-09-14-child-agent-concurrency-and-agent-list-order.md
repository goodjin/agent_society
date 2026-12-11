# 子智能体并发上限与智能体列表排序

- 日期：2026-09-14
- 影响范围：消息调度器、应用配置、设置页 Agent Loop 标签、智能体列表与工作区侧边栏

## 背景

智能眼镜调研任务中，负责人一次派发 6 位分析师并同时开工。用户要求限制同一个上级
同时工作的子智能体数量（默认 5），并允许在设置界面修改；同时智能体列表要 root
置顶、其余按活跃时间降序。

## 方案

### 并发上限（每个上级最多 N 个子智能体同时工作）

- 配置：`app.local.json` 新增 `concurrency.maxActiveChildrenPerAgent`（整数 1–100，默认 5）。
  归一化逻辑在 `src/platform/runtime/concurrency_settings.ts`，非法值回退默认。
- 执行点：`MessageProcessor.scheduleMessageProcessing` 与 `deliverOneRound`
  在调度某个智能体前调用 `hasChildConcurrencySlot`：读取 `_agentMetaById` 中的
  `parentAgentId`，统计 `_activeProcessingAgents` 里同一上级的子智能体数量，达到上限时跳过，
  消息留在总线队列，等兄弟智能体完成当前处理后自动被调度。没有上级的顶层智能体
  （root、user）不受限制；不同上级各自计数。
- 接口：`GET /api/config/concurrency` 返回当前值、来源和取值范围；
  `POST /api/config/concurrency` 校验后写入 `app.local.json` 并同步更新
  `runtime.config.concurrency`，无需重启即可生效。
- 设置页：Agent Loop 标签下新增"子智能体并发"卡片（`ConcurrencySettings.tsx`）。

不选择在 `spawn_agent_with_task` 处拒绝创建：拒绝会让上级 LLM 收到错误并改变派工行为，
排队方式对上级透明，且同时覆盖"先建后派"和"二合一"两条派工路径。

### 智能体列表排序

- `web/modern/src/utils/workspace.ts` 的 `sortAgentsByActivity`：root 置顶，其余按
  `lastActiveTime` 降序，缺失或相同时按 id 兜底。
- Agents 页 `AgentList` 与工作区侧边栏 `sortWorkspaceAgents` 共用该函数。

## 验证

- vitest：`test/platform/concurrency_settings.test.ts`（4）、
  `test/platform/message_processor_child_concurrency.test.ts`（5）、
  `test/web/concurrency-settings.test.js`（3）、`test/web/agent-loop-settings.test.js`（3）、
  `test/web/workspace-default-session.test.js` 新增排序用例通过。
- `tsc --noEmit`（根）与 `web/modern` 类型检查通过；`npm run build` 通过。
- 重启后端后实测：GET 返回默认 5；POST 0 返回 400；POST 3 后 GET 与
  `app.local.json` 同步为 3；POST 5 恢复默认。
