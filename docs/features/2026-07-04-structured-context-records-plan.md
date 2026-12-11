# 结构化上下文记录与分段组装计划

## 背景

当前会话历史主要以 OpenAI-style `messages`
数组保存：`system`、`user`、`assistant`、`tool`
混在同一个顺序列表里。这个结构方便直接提交给 LLM，但不利于在调用前判断每一段语义含义，也不利于按任务、来源、工具链和摘要边界做精细裁剪。

目标是把会话中可能进入模型输入的内容先拆成结构化记录，每个结构单独保存一条记录；每次请求作为一个
`turn`，记录本次请求从输入、模型回复、工具动作到最终结果的完整过程。提交给大模型前再按 turn 和记录顺序合并。合并前对每段增加一句语义描述，明确告诉模型这一段是系统规则、用户输入、其他智能体输入、模型回复、工具执行过程、历史摘要、上下文状态，还是运行时纠偏提示。

## 当前会进入会话的内容结构

### 1. 系统提示词

来源：

- `RuntimeLlm.buildSystemPromptForAgent()`
- root 角色提示词
- base prompt、role prompt、workspace prompt、tool rules

当前形态：

- `{ role: "system", content: systemPrompt }`

语义说明：

- 这是当前智能体的身份、职责、工具规则和运行时约束。

### 2. 运行时信息

来源：

- `agentId`
- `parentAgentId`
- root 可用工具组列表

当前形态：

- 拼接进 system prompt

语义说明：

- 这是平台注入的执行身份信息，不是用户请求，也不是智能体自主推理。

### 3. 任务委托书 TaskBrief

来源：

- `runtime._agentTaskBriefs`
- `formatTaskBrief()`

当前形态：

- 拼接进普通 agent 的 system prompt

语义说明：

- 这是当前智能体被分配的任务边界、验收标准和上下游关系。

### 4. 联系人列表

来源：

- `contactManager.listContacts(agentId)`

当前形态：

- 拼接进 system prompt

语义说明：

- 这是当前智能体可通信对象列表，用于决定是否以及向谁发送消息。

### 5. 上下文状态提示

来源：

- `ConversationManager.buildContextStatusPrompt(agentId)`

当前形态：

- 拼接进当前 user message 后面

语义说明：

- 这是平台提示当前上下文使用情况和压缩建议，不是用户原始输入。

### 6. 用户输入

来源：

- `AgentSociety.submitRequirement()`
- `sendTextToAgent()`
- HTTP/Web UI 消息入口

当前形态：

- 经 `formatMessageForLlm()` / `formatMessageForAgent()` 后写入
  `{ role: "user", content }`

语义说明：

- 这是用户提出的目标、补充、纠正或确认，需要最高优先级保留其意图。

### 7. 其他智能体输入

来源：

- `send_message` 工具
- `MessageBus`
- 子智能体向父智能体或同级智能体发送的消息

当前形态：

- 经 `formatMessageForAgent()` 包装为 `{ role: "user", content }`

语义说明：

- 这是其他智能体的报告、请求、结果或协作消息，不等同于用户输入。

### 8. 附件与多模态内容

来源：

- message payload 的 `attachments`
- `ContentRouter`
- artifact 引用和上传文件内容

当前形态：

- 文本附件可能被展开到 user content
- 图片可能成为多模态 content array 或文本描述

语义说明：

- 这是随消息进入的外部材料，应标明附件类型、文件名、artifactRef、是否已展开原文。

### 9. 模型回复

来源：

- `client.chat()` 返回的 assistant message

当前形态：

- `conv.push(msg)`
- 可能包含 `content`、`reasoning_content`、`tool_calls`、`_usage`

语义说明：

- 这是模型上轮输出。若含 `content`，是对用户或协作方的自然语言回复；若含
  `reasoning_content`，应作为内部过程信息单独记录，避免和事实结果混淆。

### 10. 工具执行意图

来源：

- assistant message 的 `tool_calls`

当前形态：

- 保存在 assistant message 内部

语义说明：

- 这是模型要求平台执行的动作意图。模型可见上下文里不应暴露为孤立的 `tool_call`
  代码结构，而应在组装阶段转为自然语言过程描述。

### 11. 工具执行结果

来源：

- `_executeSingleToolCall()`
- `executeToolCall()`

当前形态：

- `{ role: "tool", tool_call_id, content: JSON.stringify(result) }`

语义说明：

- 这是平台执行工具后的结构化结果，不是模型自然语言，也不是用户输入。提交给模型前应和对应工具执行意图合并成一句或一段语义描述，例如：`调用了工具 read_file，读取 /tmp/a.txt，得到的结果为 ...`。

### 12. 运行时纠偏提示

来源：

- 检测到模型描述工具但未调用
- 检测到模型发起不必要询问
- 工具轮次和中断处理逻辑

当前形态：

- `{ role: "user", content: "【系统提示】..." }`

语义说明：

- 这是平台对模型行为的纠偏指令，应明确标记为 runtime
  guardrail，避免被误认为用户新增需求。

### 13. 插话消息

来源：

- `runtime._state.getAndClearInterruptions(agentId)`

当前形态：

- 追加为新的 `{ role: "user", content }`
- 可能会删除上一条带 tool_calls 的 assistant message

语义说明：

- 这是处理过程中插入的新消息，需要标明其发生在工具执行前、回复完成后或中断恢复点。

### 14. 历史摘要

来源：

- `ConversationManager.compress()`
- `TaskHistoryManager.compressTaskHistory()`

当前形态：

- `{ role: "system", content: "[历史摘要] ..." }`

语义说明：

- 这是旧历史的压缩结果，只能代表摘要覆盖范围内的关键信息，不能等同于完整原文。

### 15. 当前任务信息

来源：

- `TaskHistoryManager.loadContext()`
- `taskObjective`

当前形态：

- `{ role: "system", content: "[当前任务] ..." }`

语义说明：

- 这是当前上下文所属任务目标，用于把模型注意力锚定到本轮任务。

## 目标数据模型

新增两层结构化数据，不直接替代原始消息历史。

第一层是
`ConversationTurn`，表示一次已经闭合的外部请求。这里的外部请求不是只指用户请求，也包括其他智能体发来的消息、插话消息、恢复后继续处理的消息。请求没有结束时不形成 turn，只在内存里维护一个
`TurnDraft`；当本次处理产生最终回复、失败结果或明确中断结果后，才把草稿封存为一个不可变的
`ConversationTurn`。一个 turn 是上下文裁剪和摘要的基本语义单元。

`outcome`
是内部持久化字段，不是模型可见内容。它表示这个已闭合 turn 的处理结果：`replied`
表示产生了自然语言回复，`tool_completed` 表示工具执行后完成，`failed`
表示处理失败，`interrupted` 表示本次请求被中断并以中断结果闭合。`compressed`
不作为 turn 的结果，而是记录在摘要记录或 metadata 中。提交给模型时不输出
`outcome`，避免模型把运行结果当成任务内容。

```ts
type ConversationTurnOutcome =
  | 'replied'
  | 'tool_completed'
  | 'failed'
  | 'interrupted';

interface TurnDraft {
  id: string;
  agentId: string;
  taskId?: string | null;
  trigger: {
    type: 'user_input' | 'agent_input' | 'interruption' | 'runtime_resume';
    messageId?: string | null;
    sourceId?: string | null;
  };
  startedAt: string;
  records: ContextRecord[];
}

interface ConversationTurn {
  id: string;
  agentId: string;
  taskId?: string | null;
  trigger: {
    type: 'user_input' | 'agent_input' | 'interruption' | 'runtime_resume';
    messageId?: string | null;
    sourceId?: string | null;
  };
  sequence: number;
  outcome: ConversationTurnOutcome;
  startedAt: string;
  closedAt: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}
```

第二层是
`ContextRecord`，表示 turn 内部的结构化片段。每条记录只表达一种结构，不把用户输入、工具结果、模型回复混在一个字段里。

建议类型：

```ts
type ContextRecordKind =
  | 'system_prompt'
  | 'runtime_identity'
  | 'task_brief'
  | 'contact_list'
  | 'context_status'
  | 'user_input'
  | 'agent_input'
  | 'attachment'
  | 'assistant_reply'
  | 'assistant_reasoning'
  | 'tool_intent'
  | 'tool_observation'
  | 'tool_execution_summary'
  | 'runtime_guardrail'
  | 'interruption'
  | 'history_summary'
  | 'task_state';

interface ContextRecord {
  id: string;
  turnId: string;
  agentId: string;
  taskId?: string | null;
  kind: ContextRecordKind;
  role: 'system' | 'user' | 'assistant' | 'tool';
  source: {
    type: 'user' | 'agent' | 'runtime' | 'llm' | 'tool' | 'memory' | 'artifact';
    id?: string | null;
  };
  sequence: number;
  turnSequence: number;
  content: unknown;
  semanticDescription: string;
  references?: {
    messageId?: string;
    toolCallId?: string;
    artifactRef?: string;
    parentRecordId?: string;
  };
  metadata?: Record<string, unknown>;
  createdAt: string;
}
```

### Turn 与记录的关系

一个 turn 可以包含多条记录。典型结构如下：

```text
turn: 用户提交一个需求
  1. context_status
  2. user_input
  3. assistant_reply
  4. tool_intent
  5. tool_observation
  6. tool_execution_summary
  7. assistant_reply
```

普通问答可能只有：

```text
turn: 用户问一个问题
  1. context_status
  2. user_input
  3. assistant_reply
```

其他智能体汇报结果时：

```text
turn: 子智能体向父智能体发送结果
  1. agent_input
  2. assistant_reply
```

turn 的价值是让上下文优化有明确边界：优先保留当前 turn 和最近相关 turn；旧 turn 可以整体摘要，而不是在中间随意删几条消息导致语义断裂。

## 提交前组装规则

组装步骤：

1. 先按 `turn.sequence` 选择已闭合的候选 turn。
2. 当前正在处理的请求使用 `TurnDraft`
   单独组装，完整保留，但它还不是持久化 turn。
3. 旧 turn 优先压缩成 `history_summary`，不要在 turn 内部随机删除。
4. 从候选 turn 中按 `record.turnSequence` 取出记录。
5. 按 `taskId`、`agentId`、当前消息、最近窗口、摘要窗口做过滤。
6. 按 `kind` 生成分段标题和一句语义描述。
7. 把相邻同类记录合并为段，但保留内部顺序。
8. 将 `tool_intent` 和 `tool_observation` 合并为 `tool_execution_summary`
   的模型可见表达。
9. 生成提交给 LLM 的 `messages`。

模型可见格式约束：

- 只有最外层使用 XML 标签：`<turn>...</turn>`。
- `turn` 标签只用于标识这是一个完整请求上下文，不输出 `task_id`、`outcome`
  等内部字段。
- turn 内部全部使用自然语言段落，不再使用 XML 子标签。
- 段落之间使用清晰中文标题和说明，避免把内部结构暴露成代码式协议。

单个已闭合 turn 的模型可见格式建议：

```text
<turn>
本 turn 是一次已经闭合的完整请求上下文，包含输入、模型回复、工具执行过程和最终处理结果。以下内容按发生顺序排列。

【用户输入】
以下内容是用户本次输入，代表当前目标或补充要求。
...用户内容...

【模型回复】
以下内容是模型基于当前输入做出的回复或下一步处理意图。
...模型回复...

【工具执行过程】
以下内容是模型请求平台执行的工具动作及其结果。
调用了工具 read_file，参数为 path="/tmp/a.txt"。得到的结果为：文件存在，内容摘要为 "...".

【后续回复】
以下内容是模型基于工具结果继续处理后的回复。
...模型回复...
</turn>
```

段格式建议：

```text
【段落说明】以下内容是用户输入，代表用户当前目标或补充要求，优先级高于历史摘要。
...用户内容...
```

对工具调用：

```text
【段落说明】以下内容是工具执行过程，描述模型请求平台调用了什么工具，以及平台返回了什么结果。
调用了工具 read_file，参数为 path="/tmp/a.txt"。得到的结果为：文件存在，内容摘要为 "...".
```

对工具结果：

```text
【段落说明】以下内容是工具执行过程，供模型基于实际执行结果继续处理任务。
调用了工具 run_command，执行命令 "npm test"。得到的结果为：退出码 1，失败测试为 context_assembler.test.ts。
```

工具执行在内部仍保留
`toolCallId`、原始参数和原始结果，方便审计、重放和 API 配对校验；但模型可见内容默认使用语义描述，不再把
`tool_call` / `tool_result` 两条代码式记录直接暴露给模型。

## 按 Turn 批量摘要压缩

采用 turn 之后，会话压缩也应从“删除旧消息”改为“压缩一批已闭合 turn”。当模型可见上下文超过阈值时，单独发起一次摘要请求，将最早的一批未压缩 turn 汇总成一个摘要 turn
range。

建议规则：

- 只压缩已闭合的 `ConversationTurn`，不压缩当前正在处理的 `TurnDraft`。
- 第一版固定每 10 个 turn 为一个压缩批次，不做动态区间调整。
- 第一次压缩 `turn 1-10`，形成模型可见段 `<turn index="1-10">...</turn>`。
- 第二次压缩 `turn 11-20`，形成模型可见段 `<turn index="11-20">...</turn>`。
- 原始 turn 和 records 不删除，只在组装上下文时用摘要段替代这些旧 turn。
- 如果某个区间已被压缩，不重复压缩；后续继续找下一个未压缩区间。
- 最近 N 个 turn 不压缩，保证当前工作记忆保持细节。

压缩后的模型可见格式：

```text
<turn index="1-10">
以下内容是第 1 到第 10 个已闭合请求的处理过程摘要。它不是逐字记录，而是保留对后续任务仍有用的信息。

这 10 轮里，用户主要要求了……系统完成了……期间形成的关键约束包括……重要结论包括……仍需注意的问题包括……
</turn>
```

摘要请求本身是一次内部 LLM 调用，但不形成业务
`ConversationTurn`；它应记录为压缩任务日志或 `history_summary`
记录。这样可以避免“为了压缩历史而产生新的业务 turn”，导致 turn index 被污染。

摘要提示词要求：

```text
请总结以下 10 个已闭合 turn 的处理过程。

只保留对后续继续处理任务有用的信息，包括：
- 用户明确提出的目标、限制、偏好和修改意见
- 已完成的关键操作和结果
- 已形成的决策、约定、文件路径、接口、配置、错误原因
- 仍未解决的问题、待办事项和风险
- 其他智能体提供的有效结论

可以省略对后续没有帮助的工具调用细节、重复输出、过程性闲聊和失败后已被纠正的中间尝试。
如果工具调用结果对后续判断有价值，请用自然语言概括，例如：
“调用了工具 read_file，确认配置文件存在，并发现 maxTokens 设置为 128000。”

输出应成为这 10 轮处理过程的描述，不要逐条复述原文，不要保留无意义的 tool call / result 配对格式。
```

这套方案的关键点是：摘要是“旧 turn 区间的替代视图”，不是原始历史的唯一存储。原始结构化记录仍可用于审计、回放、重新摘要和 UI 展开。

## 实施计划

### 阶段 1：只建立记录层和组装层

不改变现有 `ConversationManager` 持久化格式，先新增纯内存/测试可控的
`TurnDraftBuilder`、`ContextRecordBuilder` 和 `ContextAssembler`。

改动点：

- 新增 `src/platform/runtime/context_records.ts`
- 新增 `src/platform/runtime/conversation_turns.ts`
- 新增 `src/platform/runtime/context_assembler.ts`
- 在 `RuntimeLlm.doLlmProcessing()` 调用 LLM 前，将当前 `conv`
  转换成带语义说明的临时 messages
- 当前正在处理的消息只创建
  `TurnDraft`，后续 assistant 回复、工具执行和运行时纠偏都先挂到这个草稿下
- 请求结束时再把 `TurnDraft` 封存为 `ConversationTurn`
- 工具执行在记录层保存原始 `tool_intent` / `tool_observation`，在组装层合并为
  `tool_execution_summary`
- 原始 `conv` 仍保持现状，避免破坏历史、UI、工具配对逻辑

验收：

- 普通用户消息、agent 消息、工具调用、工具结果、历史摘要都能生成明确段落说明
- 每次请求结束后都有明确 turn 边界；处理中请求作为 `TurnDraft`
  完整出现在模型输入中
- 工具执行在模型输入中呈现为语义描述，例如“调用了工具 xxx，得到的结果为 xxx”
- 内部 tool id / 参数 / 原始结果仍可追踪，API 配对关系不被破坏
- LLM 请求中能看到分段说明

### 阶段 2：结构化记录持久化

将 `ConversationTurn` 和 `ContextRecord` 单独保存，不再只依赖 OpenAI-style
messages。

改动点：

- 在 conversation 文件或 SQLite 中新增 `turns` 和 `records`，兼容旧 `messages`
- 恢复时优先读 `records`，没有则从 `messages` 迁移
- 查询历史时支持按 `turnId`、`kind`、`taskId`、`source.type` 过滤

验收：

- 旧会话可正常加载
- 新会话同时保存 `messages`、`turns` 和 `records`
- 可以单独查看某个 agent 的用户输入、工具结果、历史摘要

### 阶段 3：按结构做 token 预算

在提交 LLM 前按结构而不是按消息数量裁剪。

优先级建议：

1. system prompt、runtime identity、task brief
2. 当前 `TurnDraft` 的 user input / agent input / runtime guardrail
3. 当前 `TurnDraft` 内未完成工具执行过程及其结果
4. 最近 N 个相关 turn
5. 当前任务摘要
6. 相关历史摘要
7. 低相关旧 assistant reply / reasoning

验收：

- 长会话下优先保留当前任务、当前 `TurnDraft` 和工具执行语义链
- 低相关旧 turn 优先被摘要或移除
- token 使用下降，同时模型仍能理解当前任务边界

### 阶段 4：按 Turn 区间压缩

当上下文超过阈值时，将最早的未压缩闭合 turn 按固定区间摘要。

改动点：

- 新增 `TurnCompressionManager`
- 固定每 10 个闭合 turn 为一个压缩区间
- 维护 `compressedRanges`，例如 `1-10`、`11-20`
- 摘要请求不生成业务 turn，只生成 `history_summary` 记录
- 上下文组装时用 `<turn index="1-10">摘要</turn>` 替代原始 1-10 turn
- 原始 turns / records 保留，可重新摘要

验收：

- 超过阈值时能稳定生成 `1-10`、`11-20` 这样的摘要区间
- 当前 `TurnDraft` 和最近未压缩 turn 不被压缩
- 工具调用细节可按有用性保留或省略
- 摘要段进入 LLM 请求时只用最外层 `<turn index="...">`

### 阶段 5：结构化会话历史 UI

界面上的会话历史也按 `ConversationTurn` 和 `ContextRecord`
展示，不再只渲染一串扁平文本消息。每个 turn 是一个时间顺序容器，turn 内部按结构分类展示，每个结构一个独立内容框。

展示规则：

- 按 turn 顺序展示历史，压缩区间展示为摘要 turn range，例如 `第 1-10 轮摘要`。
- 每个 `ContextRecord`
  独立渲染成一个框，框标题显示结构类型的用户可读名称，例如“用户输入”“其他智能体输入”“工具执行过程”“模型回复”“历史摘要”。
- 每个框根据内容选择合适渲染方案：
  - 普通文本：Markdown / plain text 渲染。
  - 工具执行过程：自然语言摘要优先，原始参数和结果放到“查看原始内容”。
  - JSON / 对象：默认折叠的 JSON viewer。
  - 附件 / artifact：展示文件名、类型、artifactRef 和可打开入口。
  - 历史摘要：摘要文本渲染，并标明覆盖 turn 区间。
  - 模型思考过程：如果允许展示，默认折叠并标记为内部过程。
- 每个框设置合适最大高度，超过高度后框内出现滚动条，不撑开整条会话。
- 每个框右上角提供三个操作：
  - 复制：复制当前框模型可见内容或渲染文本。
  - 展开 / 收起：切换框体高度，展开后显示完整内容。
  - 查看原始内容：打开原始 `ContextRecord.content`、metadata、references。
- 对齐规则：
  - 用户输入和其他智能体输入右对齐。
  - 模型输出、工具执行过程、历史摘要、系统/运行时提示左对齐。
  - 工具调用相关内容无论源自模型，都按“模型/平台处理过程”左对齐。
- 所有框都保留结构类型标识，避免用户误把 runtime
  guardrail、历史摘要或工具结果当成用户输入。

推荐组件拆分：

- `ConversationTurnView`：渲染一个已闭合 turn 或压缩 turn range。
- `TurnDraftView`：渲染当前处理中请求，不显示为已闭合 turn。
- `ContextRecordCard`：统一卡片外壳，提供复制、展开/收起、查看原始内容。
- `RecordRenderer`：根据 `kind`
  和 content 类型选择文本、JSON、附件、摘要等渲染方式。
- `RawRecordModal`：展示原始内容、metadata、references。

验收：

- 会话历史能按 turn 分组展示。
- 每个结构独立成框，并带复制、展开/收起、查看原始内容按钮。
- 长内容在框内滚动，不破坏整体页面布局。
- 用户和其他智能体输入右对齐；模型输出、工具执行和系统类内容左对齐。
- 压缩后的 `1-10`、`11-20` 摘要可作为独立摘要框展示，并可追溯原始 turn 区间。

## 风险与注意点

- 不要把 `assistant_reasoning` 和 `assistant_reply`
  混在一个结构里，否则模型可能把内部过程当成对外承诺。
- 不要把 runtime guardrail 伪装成用户输入，否则会污染用户意图。
- 不要只保存工具结果而丢工具意图。模型可见表达可以是语义描述，但内部仍要保留工具意图和工具结果的可追踪关系。
- 不要在一个已闭合 turn 中间随意裁剪记录。若必须压缩，优先把整个旧 turn 压缩成摘要。
- 批量摘要不要删除原始 turn 和 records，避免摘要质量问题导致历史不可恢复。
- 压缩摘要请求不要形成业务 turn，避免污染 turn index。
- 多模态 content array 不能简单字符串化，需要保留附件类型和 artifactRef。
- UI 展示不能只依赖模型可见摘要，必须能打开原始结构化记录。
- 长工具结果默认不要撑开页面，优先显示摘要，原始 JSON 放在查看原始内容里。
- 第一阶段不要直接替换持久化格式，先验证组装层效果。

## 需要确认的问题

1. 第一阶段是否只在提交 LLM 前临时分段，不改磁盘格式？
2. `assistant_reasoning` 是否需要进入模型上下文，还是只用于日志/UI？
3. 历史摘要是否统一作为 `history_summary` 记录，而不再写成普通 system message？
4. 普通 agent 是否也按 `taskId` 建立记录视图，而不再只按 `agentId` 聚合？
5. `TurnDraft` 是否在每次进入 `RuntimeLlm.doLlmProcessing()`
   时创建，并在产生最终回复、失败结果或明确中断结果后封存为 `ConversationTurn`？
6. 工具执行语义描述是否默认只保留摘要，原始 JSON 只放 metadata / 审计存储？
7. UI 中“查看原始内容”是否需要支持从摘要 turn range 直接展开到原始 10 个 turn？
