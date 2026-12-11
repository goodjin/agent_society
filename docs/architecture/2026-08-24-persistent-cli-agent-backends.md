# 持久 CLI Agent 后端架构

## 文档信息

- 项目：Agent Society
- 版本：v1
- 日期：2026-08-24
- 状态：已确认需求下的实施架构
- 范围：Codex CLI、Grok CLI、现有 OpenAI-compatible API 后端

## 1. 需求提取

| ID          | 类型 | 内容                                                                        | 状态      |
| ----------- | ---- | --------------------------------------------------------------------------- | --------- |
| FR-CLI-001  | 功能 | Codex CLI 和 Grok CLI 成为主要 Agent 执行后端                               | confirmed |
| FR-CLI-002  | 功能 | 复用本机 CLI 登录态、订阅额度和原生能力，不要求复制 API Key                 | confirmed |
| FR-CLI-003  | 功能 | 每个 Agent Society 智能体绑定独立的持久 provider session/thread             | confirmed |
| FR-CLI-004  | 功能 | CLI 进程和会话必须复用，不能每轮启动无状态命令                              | confirmed |
| FR-CLI-005  | 功能 | CLI 原生工具负责工作区操作，Society 组织与协作工具仍由平台治理              | confirmed |
| FR-CLI-006  | 功能 | 保留现有 OpenAI-compatible API 后端和故障转移能力                           | confirmed |
| FR-CLI-007  | 功能 | 支持中断、插话、进程重启、会话恢复和有序关闭                                | confirmed |
| FR-CLI-008  | 功能 | 配置和管理界面能选择 CLI/API transport 并查看健康状态                       | assumed   |
| NFR-CLI-001 | 性能 | 热路径不得为每个 turn 新建 CLI 进程；同一服务复用一个常驻进程               | confirmed |
| NFR-CLI-002 | 并发 | 同一 Agent 的 turn 串行，不同 Agent 的 session 可在 provider 允许范围内并发 | assumed   |
| NFR-CLI-003 | 安全 | provider 原生工具受工作区与 sandbox 限制，Society 控制工具执行现有权限校验  | assumed   |
| NFR-CLI-004 | 兼容 | 现有 API 服务配置、角色绑定、消息持久化和前端对话不被破坏                   | confirmed |

### 验收标准

| ID         | 标准                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| AC-CLI-001 | 连续两个 turn 使用相同 provider 进程 PID 和相同 provider session/thread ID                                           |
| AC-CLI-002 | Codex 通过 `account/read` 或等价协议确认本地认证；Grok 通过 ACP `cached_token` 认证                                  |
| AC-CLI-003 | Agent 与 provider session 的映射原子持久化，应用重启后可 resume/load                                                 |
| AC-CLI-004 | Codex 使用 app-server `turn/interrupt`，Grok 使用 ACP cancel 能力或安全终止当前 turn                                 |
| AC-CLI-005 | CLI 可调用 create_role、spawn_agent_with_task、send_message 等 Society 控制工具，调用仍进入现有 Runtime ToolExecutor |
| AC-CLI-006 | API transport 继续返回现有 OpenAI-style assistant/tool_calls 行为                                                    |
| AC-CLI-007 | provider 进程崩溃后仅重建进程并恢复已有会话，不静默创建重复 Society Agent                                            |
| AC-CLI-008 | CLI 最终回复仍进入现有 ConversationTurn、ContextRecord、消息总线和 UI                                                |

## 2. 核心决策

### DEC-CLI-001：使用真正的常驻协议

- Codex：启动一个
  `codex app-server --listen stdio://`，使用其 JSON-RPC/JSONL 协议。
- Grok：启动一个 `grok agent stdio`，使用 ACP JSON-RPC 协议。
- 禁止主路径调用 `codex exec` 或 `grok -p`。
- 一个已启用的 CLI service 对应一个受监督的常驻子进程；进程内承载多个 Agent
  session。

### DEC-CLI-002：provider-managed conversation

CLI Agent 自己持有推理历史、压缩状态和原生工具过程。Agent
Society 继续保存用户可见消息、结构化 turn、任务和组织状态，但不在每个 turn 重发全部 OpenAI-style 历史。

首次创建 session 时注入：

- Agent 身份与角色提示词；
- TaskBrief、联系人和 Society 规则；
- Society 控制工具；
- 当前用户/Agent 输入。

后续 turn 只发送增量输入、插话和必要的运行时状态变更。这样避免重复上下文和随历史增长的延迟。

### DEC-CLI-003：双工具平面

| 工具平面          | Owner         | 示例                                                                                  | 约束                                         |
| ----------------- | ------------- | ------------------------------------------------------------------------------------- | -------------------------------------------- |
| Provider 原生工具 | Codex/Grok    | shell、文件读写、搜索、web、provider skills/subagents                                 | provider sandbox、cwd 和审批策略             |
| Society 控制工具  | Agent Society | create_role、spawn_agent_with_task、send_message、query_agent_status、yield_to_parent | 现有 ToolExecutor、调用 Agent 身份和组织权限 |

Codex 通过 app-server `dynamicTools` 和 `item/tool/call` 直接回调平台。Grok 在
`session/new.mcpServers` 中挂载本地 Society MCP
bridge；bridge 只暴露控制工具，并通过仅本机 IPC 回调当前 Runtime。

### DEC-CLI-004：保留 API 后端

服务配置增加 `transport` 判别字段：

```ts
type LlmTransport = 'openai-compatible' | 'codex-app-server' | 'grok-acp';
```

未设置 `transport` 的旧配置按 `openai-compatible` 解释。只有 API
transport 强制要求 `baseURL` 和 `apiKey`；CLI
transport 要求可执行文件、工作区和会话策略。

## 3. 模块设计

### MOD-CLI-01：AgentBackend 契约

```ts
interface AgentBackend {
  readonly transport: LlmTransport;
  readonly conversationMode: 'runtime-managed' | 'provider-managed';
  start(): Promise<void>;
  health(): Promise<BackendHealth>;
  openSession(input: OpenSessionInput): Promise<SessionBinding>;
  resumeSession(binding: SessionBinding): Promise<SessionBinding>;
  runTurn(input: AgentTurnInput): Promise<AgentTurnResult>;
  steer(agentId: string, input: AgentInput[]): Promise<void>;
  interrupt(agentId: string): Promise<boolean>;
  close(): Promise<void>;
}
```

OpenAI-compatible 后端保留 `runtime-managed`；Codex/Grok 为 `provider-managed`。

### MOD-CLI-02：JSON-RPC Peer 与进程监督器

职责：

- 使用参数数组启动子进程，禁止 shell 拼接；
- 解析逐行 JSON，关联 request/response，分发 notification/server request；
- 请求超时、最大行长、stderr 限流和敏感信息清洗；
- 记录 PID、版本、启动次数、最后心跳和活跃 turn；
- 崩溃退避重启，拒绝在旧进程仍存活时重复启动；
- shutdown 时先中断 turn，再优雅关闭，超时后终止进程组。

### MOD-CLI-03：Codex App Server Adapter

连接建立后只执行一次 `initialize`/`initialized`。每个 Society Agent 使用
`thread/start` 创建 thread，重启后使用 `thread/resume`。每个输入使用
`turn/start`，插话使用 `turn/steer`，中断使用 `turn/interrupt`。

adapter 聚合 `item/agentMessage/delta`、`item/completed`、`turn/completed`
和 token usage。Society dynamic tool request 必须根据 thread
binding 找回 agentId，再调用受限的 ToolDispatcher。

### MOD-CLI-04：Grok ACP Adapter

连接建立后执行 ACP `initialize`，优先选择 `cached_token` 并调用
`authenticate`。每个 Society Agent 调用 `session/new`；恢复使用
`session/load`。输入使用 `session/prompt`，文本来自
`session/update.agent_message_chunk`。

`session/new` 注入 Society MCP bridge。adapter 不使用 `--always-approve`
作为硬编码默认值；审批策略由 service config 显式决定。

### MOD-CLI-05：SessionBindingStore

存储位置：`<dataDir>/state/cli_agent_sessions.json`。

```ts
interface SessionBinding {
  agentId: string;
  serviceId: string;
  transport: LlmTransport;
  providerSessionId: string;
  providerSessionRootId?: string;
  workspacePath: string;
  state:
    | 'starting'
    | 'ready'
    | 'running'
    | 'interrupted'
    | 'recovering'
    | 'failed';
  createdAt: string;
  updatedAt: string;
  lastTurnId?: string;
  protocolVersion?: string;
  cliVersion?: string;
}
```

写入采用临时文件加 rename；不保存 auth token、API key 或 CLI 原始认证数据。

### MOD-CLI-06：Provider-managed Runtime 路径

RuntimeLlm 在选择 backend 后按 `conversationMode` 分流：

- `runtime-managed`：完全保留现有 messages + tool_calls 循环；
- `provider-managed`：构建增量 AgentTurnInput，由 CLI 内部完成原生工具与 Society 工具循环，最终结果转换成标准 assistant
  message 并走现有消息/turn 持久化。

provider-managed 路径不使用本地 OpenAI 消息数量作为硬拒绝条件；上下文上限和压缩由 provider
session 管理，本地 token usage 仅用于展示和审计。

## 4. 状态机

```text
uninitialized → starting → ready → running → ready
                       ↘ failed → recovering → ready
running → interrupting → interrupted → ready
ready/running → stopping → stopped
```

规则：

- 同一 binding 同时最多一个 active turn；新普通消息排队，插话走 steer。
- 进程退出时所有 active turn 失败为
  `provider_process_exited`，但 binding 不删除。
- 恢复必须先重启 provider，再 resume/load；只有明确收到 session not
  found 才新建 session，并记录 replacement 关系。
- API fallback 不得把 CLI 完整私有历史复制到 API；只能使用 Agent
  Society 已持久化的安全上下文构造降级请求。

## 5. 安全边界

- CLI executable 必须由配置给出单一绝对路径或经 `PATH`
  精确解析，不接受用户消息提供命令行。
- CLI 参数以数组传递，不通过 shell。
- 默认 workspace 为当前任务 workspace；禁止把 home、`/`
  或未授权附加目录设为写根。
- Codex/Grok 原生工具的 sandbox/approval 显式配置；危险绕过选项不作为默认值。
- Society bridge 使用随机进程令牌和 Unix socket，仅接受已绑定 agentId；tool
  name 必须在该 Agent 当前可用控制工具集合中。
- 日志不记录 auth 文件、环境 token、完整 CLI 配置或工具返回中的密钥字段。

## 6. 可观测性与性能

至少记录：

- provider PID、CLI 版本、transport、uptime、restartCount；
- agentId ↔ providerSessionId 映射状态；
- queue wait、first event、turn duration、tool duration；
- prompt/output token（协议提供时）、context window、rate-limit 状态；
- active sessions、active turns、失败分类。

性能验收不用固定外部模型响应时延，而验证结构性指标：热 turn 不产生新 CLI 进程；不重放完整历史；同一 Agent 无并发 turn；进程和 session 恢复无重复创建。

## 7. 迁移与回滚

1. 加入 transport 字段和 backend factory，旧配置行为不变。
2. 独立接入 Codex、Grok，默认仍可关闭。
3. 增加 `agentBackend.defaultTransport`，将 CLI 设为主后端，API 作为 fallback。
4. 角色已有 `llmServiceId` 继续生效，指向 CLI
   service 时自动走 provider-managed 路径。
5. 回滚只需把默认 service/transport 切回 API；binding 文件保留但不加载，不修改 CLI 自身登录态。

## 8. 覆盖矩阵

| 需求            | 架构元素                                       | 状态               |
| --------------- | ---------------------------------------------- | ------------------ |
| FR-CLI-001/002  | DEC-CLI-001、MOD-CLI-03/04                     | covered            |
| FR-CLI-003/004  | MOD-CLI-02/05、状态机                          | covered            |
| FR-CLI-005      | DEC-CLI-003、Society ToolDispatcher/MCP bridge | covered            |
| FR-CLI-006      | DEC-CLI-004、MOD-CLI-06                        | covered            |
| FR-CLI-007      | MOD-CLI-02/03/04、状态机                       | covered            |
| FR-CLI-008      | transport 配置、健康管理接口/UI                | covered（assumed） |
| NFR-CLI-001/002 | 常驻进程、增量 turn、串行队列                  | covered            |
| NFR-CLI-003     | 安全边界、双工具平面                           | covered            |
| NFR-CLI-004     | backend factory、兼容分流、回滚                | covered            |

覆盖门禁：`PASS_WITH_NOTES`。唯一假设是配置 UI 和默认审批策略；实现将采用安全默认值并保持可配置，不阻塞后端主路径。
