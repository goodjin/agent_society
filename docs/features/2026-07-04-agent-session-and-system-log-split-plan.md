# 智能体会话日志与系统日志分离优化计划

## 背景

当前日志相关能力主要有两类来源：

- 系统日志流：`GET /api/system/logs` 从内存错误/重试事件和 `logsDir` 下的
  `platform.log`、历史 `system.log` / `structured.log` 读取尾部日志，前端
  `MonitoringPage` 以“系统日志”列表方式展示。
- 会话结构记录：结构化上下文方案已经引入
  `ConversationTurn`、`ContextRecord`、`compressionSummaries`，并通过
  `ConversationManager` 持久化到 per-agent conversation
  JSON。`/api/messages?view=structured` 已能返回结构化会话历史。

本次优化目标是把日志系统明确拆成两部分：

1. **智能体会话日志**：用户先查看会话列表，再进入某个会话查看该会话自己的结构化日志。它复用会话结构记录，但要求持久化、不可变、可审计。
2. **系统日志流**：直接查看平台运行日志流，保持按时间倒序、可搜索、可按级别过滤的系统观察视图。

这两个入口在 UI 的日志模块中通过标签切换。它们的语义不同，不应混用数据源。

## 目标

- 日志模块增加两个标签：
  - `智能体会话日志`
  - `系统日志流`
- 智能体会话日志通过“两级视图”浏览：
  - 会话列表：展示 agent、task、turn 数、记录数、最近更新时间、压缩区间数量等摘要。
  - 会话详情：展示该会话内不可变结构记录，按 turn / record 展示。
- 系统日志流继续使用
  `/api/system/logs`，保留自动刷新、级别过滤、搜索和来源展示。
- 会话日志持久化复用 `ConversationManager`
  的结构化记录，但需要明确不可变写入语义：
  - 追加写入，不就地修改已有 `ConversationTurn` / `ContextRecord`。
  - 压缩摘要作为新 `history_summary` record 和 `compressionSummary`
    metadata 写入。
  - 如果需要纠正历史，只追加 correction/metadata record，不覆盖原 record。
- 前端 raw 查看不能绕过已有脱敏策略，避免暴露 token、apiKey、secret、artifact
  body 或超大内容。

## 非目标

- 不把所有系统日志迁移到会话结构记录里。
- 不把智能体会话日志改成 SQLite。
- 不替换现有 `platform.log` 文件日志机制。
- 不在本阶段实现 WebSocket 实时日志推送；系统日志流仍可轮询。
- 不删除 `/api/messages?view=structured`，它仍作为消息页结构化历史入口。

## 当前实现基线

### 系统日志

后端：

- `src/platform/services/http/http_server.ts`
  - `_handleGetSystemLogs()`
  - `_readLogFilesTail()`
  - `_parseLogFileLine()`
- 路由：`GET /api/system/logs`
- 数据来源：
  - `_recentErrors`
  - `_recentRetries`
  - `logsDir/platform.log`
  - 历史 run 目录的 `system.log` / `structured.log`

前端：

- `web/modern/src/pages/MonitoringPage.tsx`
- `web/modern/src/hooks/useDashboard.ts`
  - `useLogs(limit, autoRefresh)`

### 智能体会话结构记录

后端：

- `src/platform/services/conversation/conversation_manager.ts`
  - `turns`
  - `contextRecords`
  - `compressionSummaries`
- `src/platform/runtime/conversation_turns.ts`
- `src/platform/runtime/context_records.ts`
- `src/platform/runtime/turn_compression_manager.ts`

前端：

- `web/modern/src/services/api.ts`
  - `messagesApi.getStructured`
- `web/modern/src/components/messages/StructuredConversationHistory.tsx`
- `web/modern/src/pages/Messages.tsx`

## 建议数据模型

### 会话日志列表项

```ts
interface AgentSessionLogSummary {
  sessionId: string;
  agentId: string;
  taskId?: string | null;
  firstTurnSequence?: number | null;
  lastTurnSequence?: number | null;
  turnCount: number;
  recordCount: number;
  compressionSummaryCount: number;
  startedAt?: string | null;
  updatedAt?: string | null;
  lastOutcome?: string | null;
}
```

`sessionId` 第一版可以使用 `agentId`，因为当前 conversation 文件是 per-agent
JSON。后续如果引入真正 session 概念，再迁移为独立 session id。

### 会话日志详情

```ts
interface AgentSessionLogDetail {
  session: AgentSessionLogSummary;
  turns: ConversationTurn[];
  records: ContextRecord[];
  compressionSummaries: CompressionSummary[];
}
```

### 不可变记录约束

`ConversationManager` 当前已支持结构记录持久化。本次需要补充不可变 API 约束：

- `appendConversationTurn(agentId, turn)`：只追加，不替换同 id turn。
- `appendContextRecords(agentId, records)`：只追加，不覆盖同 id record。
- `appendCompressionSummary(agentId, summary)`：只追加，重复 range 由 compression
  manager 去重。
- `getAgentSessionLogSummaries()`：只读汇总。
- `getAgentSessionLogDetail(sessionId)`：只读详情。

如果现有 `addConversationTurn` / `addContextRecords`
已经存在，需要审查是否会覆盖同 id；若会覆盖，应改为追加不可变语义，或新增 immutable
API 并把 runtime 写入切过去。

## API 设计

### `GET /api/logs/agent-sessions`

返回智能体会话日志列表。

查询参数：

- `agentId`
- `taskId`
- `limit`
- `offset`
- `search`

响应：

```json
{
  "sessions": [],
  "count": 0,
  "total": 0,
  "pagination": {
    "limit": 100,
    "offset": 0,
    "hasMore": false
  }
}
```

### `GET /api/logs/agent-sessions/:sessionId`

返回某个会话的结构化日志详情。

查询参数：

- `kind`
- `turnId`
- `limit`
- `offset`

响应：

```json
{
  "session": {},
  "turns": [],
  "records": [],
  "compressionSummaries": []
}
```

### `GET /api/system/logs`

保持现有接口和语义。后续只做安全和展示增强，不改变数据来源。

## UI 设计

### 日志模块标签

在 `MonitoringPage` 或独立日志页面中增加顶部标签：

- `智能体会话日志`
- `系统日志流`

如果现有路由仍叫
`MonitoringPage`，页面标题可从“系统日志”调整为“日志”，标签内部再说明数据来源。

### 智能体会话日志标签

左侧或上方展示会话列表：

- Agent
- Task
- turn 数
- record 数
- 压缩摘要数
- 最近更新时间
- 最近结果

点击列表项后展示详情：

- 按 turn 顺序展示。
- 每个 record 独立框，复用 `StructuredConversationHistory` 的 record 渲染能力。
- 保留复制、展开/收起、查看原始内容按钮。
- 原始内容 modal 使用后端已脱敏字段，不请求未脱敏内容。

### 系统日志流标签

保留当前体验：

- 自动刷新 / 暂停
- 手动刷新
- 级别过滤
- 搜索 message/source
- 最大高度滚动列表

系统日志流不显示 turn/record 结构，避免误导。

## 实施步骤

### 阶段 1：计划与接口合同

- 新增本文档。
- 明确会话日志与系统日志的边界。
- 明确会话结构记录的不可变写入要求。

验收：

- 文档可作为实现依据。
- API、UI、数据模型和安全边界清楚。

### 阶段 2：后端会话日志 API

改动点：

- `ConversationManager`
  - 补只读汇总 API。
  - 审查并强化 `turns/contextRecords/compressionSummaries` 的追加不可变语义。
- `HttpServer`
  - 新增 `GET /api/logs/agent-sessions`
  - 新增 `GET /api/logs/agent-sessions/:sessionId`
  - 响应中复用结构化历史脱敏策略。

验收：

- 可以列出已有 per-agent conversation 作为会话日志列表。
- 可以查看单个会话的 turns/records/compressionSummaries。
- 旧 conversation JSON 可正常加载。
- 同 id record 不被覆盖或静默改写。

### 阶段 3：前端日志标签和会话详情

改动点：

- `web/modern/src/hooks/useDashboard.ts`
  - 保留 `useLogs`
  - 新增 `useAgentSessionLogs`
  - 新增 `useAgentSessionLogDetail`
- `web/modern/src/pages/MonitoringPage.tsx`
  - 增加日志类型标签。
  - 系统日志流沿用现有列表。
  - 智能体会话日志展示会话列表和详情。
- 复用或抽取 `StructuredConversationHistory` 的展示组件。

验收：

- 标签切换不会互相污染筛选状态。
- 会话日志先展示列表，点击后展示详情。
- 系统日志流仍可自动刷新。
- 用户/其他智能体输入右对齐，模型/工具/系统/摘要左对齐。

### 阶段 4：测试与审查

后端测试：

- `test/platform/agent_session_logs.test.js`
  - session list 汇总正确。
  - session detail 返回 turns/records。
  - 旧格式兼容。
  - 不可变追加语义：重复 id 不覆盖已有 record。
  - 脱敏字段不泄漏 token/apiKey/artifact body。

前端测试：

- `test/web/logs-module-tabs.test.js`
  - 页面有两个标签。
  - 系统日志流继续调用 `/api/system/logs`。
  - 会话日志调用 `/api/logs/agent-sessions`。
  - 会话详情渲染 record 控件。

验证命令：

```bash
bun test test/platform/agent_session_logs.test.js
bun test test/web/logs-module-tabs.test.js test/web/structured-history-api.test.js
npm --prefix web/modern run type-check
npm run type-check
```

## 风险与处理

- **风险：会话记录被当作可编辑日志。**
  - 处理：后端 API 只读；写入 API 使用 append-only，不提供 update/delete。

- **风险：raw modal 泄漏敏感内容。**
  - 处理：会话日志 API 复用 `_sanitizeInspectorPayload`
    或等价脱敏函数；测试覆盖 token/apiKey/artifact body。

- **风险：当前 per-agent conversation 不等于真正 session。**
  - 处理：第一版 `sessionId = agentId`，UI 文案称“智能体会话”；后续引入 session
    id 后兼容迁移。

- **风险：系统日志和会话日志搜索语义不同。**
  - 处理：两个标签各自维护筛选状态；系统日志按 level/source/message 搜索，会话日志按 agent/task/kind 搜索。

- **风险：不可变约束和现有 add API 冲突。**
  - 处理：优先新增 append API；旧 add API 保持兼容但 runtime 新写入切到 append
    API。

## 待确认

1. 第一版是否接受 `sessionId = agentId`，后续再升级为独立 session id？
2. 会话日志列表是否只展示有结构化 records 的会话，还是也展示旧 messages-only 会话并标记“未结构化”？
3. 会话日志详情是否需要提供“导出 JSON”按钮？本计划默认不做。
4. 系统日志流是否继续放在 `MonitoringPage`，还是新建独立
   `LogsPage`？本计划默认复用现有日志页。
