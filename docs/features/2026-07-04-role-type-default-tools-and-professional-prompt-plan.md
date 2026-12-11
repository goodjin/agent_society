# 角色类型、默认工具集与专业化建角 Prompt 计划

## 背景

当前角色创建模型主要由 `name`、`rolePrompt`、`llmServiceId`、`toolGroups`
组成。`toolGroups` 为 `null`
时，非 root 角色会获得全部工具组，这方便演示，但不适合作为长期默认行为：执行型角色会意外获得组织管理、命令执行、多模态等能力，角色边界不够清楚。

同时，`create_role`
只要求模型给出角色名和提示词。它可以创建角色，但缺少一套稳定的角色设计结构，容易产生泛化、职责过宽、交付标准不清的智能体。

## 目标

1. 为角色增加 `roleType` 字段，用类型表达角色在组织中的职责定位。
2. 为不同 `roleType` 配置默认工具集，避免未指定 `toolGroups`
   时默认开放全部工具。
3. 优化 `create_role`
   的工具 schema 和系统提示，让 root/协调型智能体创建角色时生成更专业的角色定义。
4. 保持兼容已有角色数据，避免历史 `org.json` 无法加载。

## 非目标

1. 本阶段不改智能体会话模型，不把 Agent 实例重构成独立 session 类型。
2. 本阶段不实现完整自我进化闭环，只为后续 prompt 版本、评测和角色优化打基础。
3. 本阶段不重做管理 UI 的完整角色 CRUD，只保证后端运行时和工具调用链路可用。

## 概念模型

### Role

Role 是智能体模板/能力定义，建议增加：

- `roleType`: 角色类型
- `rolePrompt`: 角色职责与行为边界
- `toolGroups`: 显式工具组，缺省时由 `roleType` 推导
- `llmServiceId`: 可选模型服务

### Agent

Agent 是 Role 的运行实例，保留当前设计：

- 绑定 `roleId`
- 有 `agentId`、父智能体、任务、状态、队列、会话历史和记忆档案
- 不在本阶段增加能力字段，能力仍从 Role 派生

## 角色类型建议

第一阶段先内置少量稳定类型，避免过早复杂化：

| roleType            | 适用场景                 | 默认工具组                                       | 说明                                              |
| ------------------- | ------------------------ | ------------------------------------------------ | ------------------------------------------------- |
| `coordinator`       | 任务拆解、分派、整合结果 | `org_management`, `artifact`, `context`          | 可以创建子角色/子智能体，但不默认给文件和命令执行 |
| `worker`            | 普通执行型角色           | `artifact`, `workspace`, `context`               | 默认不能继续创建智能体                            |
| `researcher`        | 信息检索、资料分析       | `artifact`, `workspace`, `network`, `context`    | 可联网请求，但不能执行命令                        |
| `developer`         | 代码/脚本/工程任务       | `artifact`, `workspace`, `command`, `context`    | 有命令执行能力，需依赖工作区沙箱                  |
| `multimodal_worker` | 图像、视频、语音相关任务 | `artifact`, `workspace`, `multimodal`, `context` | 只在服务配置可用时工具实际可用                    |
| `reviewer`          | 审查、验收、质量评估     | `artifact`, `workspace`, `context`               | 偏读和评估，不默认给命令执行                      |
| `assistant`         | 轻量通用助手             | `artifact`, `context`                            | 最小工具集                                        |

`root` 保持特殊规则：只暴露 `org_management`。

## 默认工具集规则

建议将当前语义从：

```text
role.toolGroups == null -> 所有工具组
```

调整为：

```text
role.toolGroups 是非空数组 -> 使用显式工具组
role.toolGroups 为 null/undefined -> 根据 role.roleType 推导默认工具组
role.roleType 缺失 -> 使用 worker 默认工具组
```

为了兼容历史角色，可以在加载旧数据时：

- 不修改原始数据文件；
- 在运行时解析工具时，如果 `roleType` 缺失，按 `worker` 处理；
- 如需保留旧行为，可增加配置项 `legacyDefaultAllTools`，默认关闭。

## 创建角色 Prompt 优化

### `create_role` 工具参数

建议新增字段：

- `creatorIntent`: 创建者意图，描述为什么需要这个角色、希望它解决什么问题
- `rawPrompt`: 创建者给出的原始角色提示词或草稿
- `roleType`: enum，必填或强建议填
- `mission`: 角色使命，一句话
- `responsibilities`: 字符串数组
- `boundaries`: 字符串数组，说明不做什么
- `inputs`: 字符串数组
- `outputs`: 字符串数组
- `qualityCriteria`: 字符串数组
- `collaborationProtocol`: 字符串或对象
- `toolGroups`: 可选，覆盖 roleType 默认工具集
- `llmServiceId`: 可选

第一阶段可以不全部持久化为结构化字段，只用这些字段帮助生成更稳定的
`rolePrompt`，同时持久化 `roleType` 和最终 `toolGroups`。

### `create_role` 工具说明

工具说明需要直接告诉调用模型如何设计专业角色，而不是只描述字段含义。建议在
`create_role` 的 description 和参数说明中加入：

```text
创建角色时，先判断角色类型，再决定工具边界。

- coordinator：用于任务拆解、分派、验收整合；默认拥有 org_management、artifact、context。
- worker：用于普通执行；默认拥有 artifact、workspace、context，不能继续创建智能体。
- researcher：用于资料查询和分析；默认拥有 artifact、workspace、network、context。
- developer：用于代码和工程任务；默认拥有 artifact、workspace、command、context。
- multimodal_worker：用于图像、视频、语音任务；默认拥有 artifact、workspace、multimodal、context。
- reviewer：用于审查和验收；默认拥有 artifact、workspace、context。
- assistant：用于轻量通用协助；默认拥有 artifact、context。

除非角色职责明确需要组织分派，否则不要给 org_management。
除非任务明确需要命令执行，否则不要给 command。
如果 toolGroups 未指定，系统会按 roleType 使用默认工具集。
如果显式指定 toolGroups，必须说明为什么需要覆盖默认工具集。

rolePrompt 应包含：使命、职责、边界、输入、输出、质量标准、协作协议、工具使用原则。
不要创建职责过宽的角色；一个角色应围绕一个清晰专业能力。
```

这样做的目的不是让 prompt 变长，而是让模型在调用工具时先做角色设计，减少“万能执行者”“全权限助手”这类宽泛角色。

### Prompt 优化器

创建角色时增加一个可配置的 prompt 优化步骤：

```text
creatorIntent + rawPrompt + roleType + defaultToolGroups + task context
  -> LLM prompt optimizer
  -> optimizedRolePrompt
  -> org.createRole(...)
```

优化器职责：

1. 保留创建者原始意图，不擅自扩展角色权限。
2. 将松散的原始 prompt 改写为标准角色提示词。
3. 明确角色边界，避免职责扩散。
4. 根据 `roleType` 和工具集补齐工具使用原则。
5. 输出可审计的优化结果，包括
   `optimizedRolePrompt`、`changesSummary`、`riskNotes`。

建议的优化器输入：

```json
{
  "creatorAgentId": "root",
  "creatorIntent": "需要一个前端开发智能体完成页面状态接入",
  "rawPrompt": "你是前端开发，帮我写页面",
  "roleName": "frontend_developer",
  "roleType": "developer",
  "defaultToolGroups": ["artifact", "workspace", "command", "context"],
  "taskContext": "当前任务需要修改 React/Vite 前端页面"
}
```

建议的优化器输出：

```json
{
  "optimizedRolePrompt": "...",
  "changesSummary": ["补齐输入输出契约", "增加命令执行边界", "增加验收标准"],
  "riskNotes": ["该角色拥有 command 工具，应限制在任务工作区内使用"]
}
```

优化失败时不能阻塞角色创建，应回退到标准模板装配：

```text
rawPrompt 存在 -> 用 rawPrompt 填入标准模板
rawPrompt 不存在 -> 根据 creatorIntent + roleType 生成最小可用 rolePrompt
```

### 角色提示词模板

创建角色时不再只写一段自由文本，建议由运行时装配标准模板：

```text
你是{{roleName}}。

【角色类型】
{{roleType}}

【使命】
{{mission}}

【职责】
{{responsibilities}}

【边界】
{{boundaries}}

【输入】
{{inputs}}

【输出】
{{outputs}}

【质量标准】
{{qualityCriteria}}

【协作协议】
{{collaborationProtocol}}

【工具使用原则】
只使用当前角色可用工具。缺少权限时向上级说明缺口，不自行绕过。
```

## 实施步骤

1. 类型与组织原语
   - 在 `src/types/agent.ts` 增加 `RoleType` 和 `roleType`。
   - 在 `src/platform/core/org_primitives.ts`
     的角色校验、创建、更新、序列化中支持 `roleType`。

2. 默认工具集解析
   - 新增 `RoleTypeDefaultTools` 映射。
   - 修改 `src/platform/runtime/runtime_tools.ts`，将 `toolGroups ?? allGroups`
     改为 `resolveToolGroupsForRole(role)`。
   - 更新注释和 HTTP 输出文案，避免继续把 `null` 解释成“全部工具组”。

3. `create_role` 工具升级
   - 在 `src/platform/runtime/tool_executor.ts` 的 schema 增加 `roleType`
     和专业化字段。
   - 在工具 description 中写清角色类型、默认工具集、工具覆盖原则和专业角色 prompt 结构。
   - 在 `_executeCreateRole` 中根据结构化字段生成标准 `rolePrompt`。
   - 增加可配置 prompt 优化步骤：用创建者意图、原始 prompt、角色类型、默认工具集和任务上下文请求 LLM 生成
     `optimizedRolePrompt`。
   - prompt 优化失败时回退到本地标准模板，不阻塞角色创建。
   - 如果调用方仍传旧版 `rolePrompt`，继续兼容。

4. Prompt 指导
   - 更新 root 可见的工具组/角色类型说明。
   - 强制提示：协调型才使用 `org_management`，执行型默认不应创建子智能体。

5. API 与前端兼容
   - `GET /api/roles` 返回 `roleType` 和解析后的 `effectiveToolGroups`。
   - 暂不要求 UI 完整编辑，但避免现有页面字段缺失报错。

6. 测试
   - 补 `org_primitives` 角色类型兼容测试。
   - 补 `runtime_tools` 默认工具集测试。
   - 补 `tool_executor` 创建角色测试：旧版 `rolePrompt`、新版结构化字段、显式
     `toolGroups` 覆盖默认值。

## 验收标准

1. 创建 `worker` 类型角色且未指定 `toolGroups` 时，不可调用 `create_role` /
   `spawn_agent_with_task`。
2. 创建 `coordinator` 类型角色且未指定 `toolGroups` 时，可以创建子智能体。
3. 显式 `toolGroups` 优先级高于 `roleType` 默认工具集。
4. 历史角色数据不带 `roleType` 时仍能加载，并按 `worker` 默认工具集解析。
5. `create_role`
   生成的角色提示词包含使命、职责、边界、输入、输出、质量标准和协作协议。
6. 当传入 `creatorIntent` 和 `rawPrompt` 时，系统会尝试生成
   `optimizedRolePrompt`，并保留优化摘要或失败兜底记录。
7. 相关单测通过，且不改变 root 只拥有 `org_management` 的规则。

## 风险与注意点

1. 改变 `toolGroups=null`
   语义会影响现有演示链路，需要测试 root 创建的角色是否仍能拿到必要工具。
2. 如果现有任务依赖普通角色默认拥有全部工具，切换后可能暴露权限缺口；这属于预期收敛，但需要错误信息清楚。
3. `tool_executor_new.*` 存在多个历史/生成文件，实施前要确认运行时代码实际使用
   `tool_executor.ts`，避免改错路径。
4. 多模态工具是否可用仍取决于 `multimodal_services.json` 和 API
   key，默认工具集只能暴露入口，不能保证服务可用。
