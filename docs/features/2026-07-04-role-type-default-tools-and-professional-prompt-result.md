# 角色类型、默认工具集与专业化建角 Prompt 结果

## 完成内容

本次实现为角色系统增加了
`roleType`，并将缺省工具权限从“全部工具组”收敛为“按角色类型默认工具组”。

新增角色类型：

- `coordinator`
- `worker`
- `researcher`
- `developer`
- `multimodal_worker`
- `reviewer`
- `assistant`

默认工具集集中定义在 `src/platform/core/role_types.ts`：

- `coordinator`: `org_management`, `artifact`, `context`
- `worker`: `artifact`, `workspace`, `context`
- `researcher`: `artifact`, `workspace`, `network`, `context`
- `developer`: `artifact`, `workspace`, `command`, `context`
- `multimodal_worker`: `artifact`, `workspace`, `multimodal`, `context`
- `reviewer`: `artifact`, `workspace`, `context`
- `assistant`: `artifact`, `context`

## 行为变化

1. `toolGroups` 显式非空数组时，继续优先使用显式配置。
2. `toolGroups` 为 `null` 或未指定时，按 `roleType` 解析默认工具集。
3. 缺失或未知 `roleType` 时，按 `worker` 处理。
4. `root` 仍保持特殊规则，只拥有 `org_management`。
5. `update_role` 支持更新 `roleType`；`toolGroups: []` 或 `null`
   表示回到角色类型默认工具集。

## Create Role Prompt 优化

`create_role` 工具说明已扩展，明确：

- 角色类型和默认工具集；
- 何时不应授予 `org_management`；
- 何时不应授予 `command`;
- 专业角色提示词应包含使命、职责、边界、输入、输出、质量标准、协作协议和工具使用原则。

`create_role` 现在支持结构化字段：

- `creatorIntent`
- `rawPrompt`
- `roleType`
- `mission`
- `responsibilities`
- `boundaries`
- `inputs`
- `outputs`
- `qualityCriteria`
- `collaborationProtocol`

如果运行时提供
`runtime.rolePromptOptimizer.optimizeRolePrompt`，会尝试用创建者意图、原始 prompt、角色类型、默认工具集和任务上下文生成优化后的
`rolePrompt`。当前没有配置优化器时，会回退到本地标准模板，并在返回值中标记
`promptOptimization.fallback = true`。

旧调用仍兼容：只传 `name` 和 `rolePrompt` 时，角色提示词保持原文。

## API 与类型

`GET /api/roles` 增加：

- `roleType`
- `effectiveToolGroups`

前端共享类型和不可变类型已同步新增 `roleType`。

## 验证

已通过：

```bash
bun test test/platform/org_primitives.test.js test/platform/runtime_tools.test.js test/platform/tool_executor.test.js test/platform/tool_group_manager.test.js
npm run type-check
git diff --check
```

结果：

- 73 tests passed
- `tsc --noEmit` passed
- `git diff --check` passed
