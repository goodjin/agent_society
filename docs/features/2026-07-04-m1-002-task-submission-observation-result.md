# M1-002 任务提交与观察闭环结果

## 结论

已完成
`m1-002-task-submission-observation`。Web 任务页现在可以提交自然语言需求，后端通过
`submitRequirement`
创建可追踪任务，任务列表刷新后能展示新任务，任务详情可观察委托书、Root/负责人链路、最近消息、结果摘要和工件引用。

## 改动范围

- 后端任务 API
  - `POST /api/tasks` 新增提交入口，复用 `AgentSociety.submitRequirement`。
  - `POST /api/submit` 改为优先调用 `submitRequirement`，保留旧
    `sendTextToAgent` 兜底。
  - `TaskAPIHandler` 兼容传入 `AgentSociety` 或裸 `Runtime`，列表和详情统一从
    `taskStateManager`、root 任务映射、消息缓存、工件存储归一化任务视图。
  - 刚提交但 Root 尚未委派实际负责智能体时，`GET /api/tasks/:taskId`
    不再 404，而是返回 pending 任务、默认委托书和 Root 链路。
- 前端任务页
  - `Tasks.tsx`
    增加提交需求表单、提交失败/成功反馈、提交后列表刷新和自动打开新任务详情。
  - `tasksApi.create` 新增真实 API client，`getById` 接入详情归一化。
  - `TaskDetailModal`
    增加详情加载失败态、负责人链路、结果摘要、最近消息空态和委托书 objective 展示。
- 类型与测试
  - `Task` 类型补充 `ownerChain` 和 `resultSummary`。
  - 新增平台 API 测试和 Web service/UI 合同测试。

## 验证

```bash
bun test test/platform/task_submission_api.test.ts test/web/task-submission-observation.test.js
npm run type-check
npm run build --prefix web/modern
git diff --check
```

结果均通过。

## Live 行为边界

- 本轮验证覆盖提交和观察合同，不依赖真实 LLM 出网执行。
- 真实执行时，任务状态从 pending 到 active/completed 等后续流转仍由 Root 智能体、模型配置和 runtime 消息处理决定。
- 如果 Root 尚未生成具体 `taskBrief`
  或负责人，本轮会展示由提交需求生成的最小委托书和 Root 链路，后续委派后详情会展示实际负责人和消息/工件。
