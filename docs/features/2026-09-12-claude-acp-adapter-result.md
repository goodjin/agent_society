# Claude Code ACP 适配结果

## 文档信息

- 项目：Agent Society
- 日期：2026-09-12
- 状态：已实现，单元与契约测试通过；真实消息验证见"验证"一节
- 关联：`docs/architecture/2026-08-24-persistent-cli-agent-backends.md`、
  `docs/architecture/2026-08-26-role-agent-loop-binding.md`

## 目标

在 Codex（app-server）与 Grok（ACP）之外，增加第三种常驻 CLI Agent 后端：Claude
Code，通过官方 ACP 适配器 `@agentclientprotocol/claude-agent-acp` （可执行文件
`claude-agent-acp`）以 stdio JSON-RPC 接入，复用本机 `claude` 登录态，不复制 API
Key。

## 设计

### 通用 ACP 后端

Grok 后端原本已经是一个完整的 ACP v1 客户端。本次把协议部分抽成
`AcpBackend`（`src/platform/services/llm/backends/acp_backend.ts`），通过
`AcpBackendProfile` 描述各 agent 的差异：

| 差异点     | Grok                                      | Claude                                                                  |
| ---------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| transport  | `grok-acp`                                | `claude-acp`                                                            |
| 默认命令   | `grok --no-auto-update agent stdio`       | `claude-agent-acp`                                                      |
| 认证       | `authenticate(cached_token)`              | 不调用 `authenticate`，监听 `_auth/status_update`                       |
| 角色提示词 | 首个 prompt 前注入 `<agent_instructions>` | `session/new._meta.systemPrompt.append`                                 |
| 工具权限   | 无                                        | 应答 `session/request_permission`，按 `permissionPolicy` 自动允许或拒绝 |
| 插话       | 不支持                                    | `_session/steering`（initialize `_meta.steering.supported`）            |

`GrokAcpBackend` 与 `ClaudeAcpBackend`
只剩 profile 与构造函数，行为与既有 Grok 测试完全一致。

### Claude 特有处理

- `claude-agent-acp` 的 `authMethods` 全是 terminal 类型登录方式，`authenticate`
  只实现 gateway 模式，因此后端在 initialize 后直接视为可用，并在收到
  `_auth/status_update` 后以其为准：`kind: "none"` 置为未认证并给出
  `claude /login` 提示；其它 kind 记录 `account.plan` 或 `label` 为账号类型。
- Claude Code 每次调用工具都会向客户端发
  `session/request_permission`。平台按 service 的 `approvalPolicy`
  映射：`never`（默认）自动选择 `allow_always`/`allow_once`，`untrusted`
  自动拒绝。
- Society 控制工具仍通过本地 MCP bridge 以 stdio MCP server 形式挂到
  `session/new.mcpServers`，与 Grok 相同。
- cliVersion 取自 `agentInfo.version`（Grok 取 `_meta.agentVersion`）。

### 触点变更

- 后端：`LLM_TRANSPORTS.CLAUDE_ACP`、`AGENT_LOOP_IDS.CLAUDE`、Root 允许的 loop、
  `agentLoops.services.claude`、`AgentBackendFactory.createClaude`、
  `AgentLoopRegistry`
  列表与推断、Runtime 注册 loop、角色工具与 HTTP 校验、Config/Registry 支持的 transport。
- 扫描器：新增 `scanClaudeAgentAcp()`，探测 `claude-agent-acp`
  可执行文件与本机登录标记（`~/.claude/.credentials.json` 或 `~/.claude.json`
  的账号记录），候选 source 为 `claude-acp`。
- 配置模板：新增 `claude-cli-local` 示例。
- Web：transport 与 loop 类型联合、Root Agent
  Loop 设置增加 Claude 选项、角色管理 loop 标签、模型服务表单 transport 下拉与占位符。

## 测试

- 新增
  `test/platform/claude_acp_backend.test.ts`（6 个用例）：免 authenticate 登录、系统提示词走
  `_meta`、权限自动允许/拒绝、插话、登出状态、进程重启后 `session/resume`。
- 更新 loop 契约、transport 契约、扫描器、Web 契约测试覆盖 Claude。
- Grok 后端既有 6 个用例在抽象后全部通过。

## 验证

- `tsc --noEmit`（后端与 web）通过，`vitest run` 全量通过。
- 真实链路：见本文末尾"真实验证记录"。

## 已知限制

- 未实现模型覆盖：Claude Code 使用其自身默认模型，service 的 `model`
  字段暂不下发。
- 图片/文件输入以本地路径文本形式传给 Claude（与 Grok 相同），未使用 ACP 的 image
  content block。
- `claude-agent-acp` 需要单独安装，扫描器只在 PATH 中找到它时给出候选。

## 真实验证记录

日期：2026-09-12，本机 `claude-agent-acp` 0.76.0、Claude Code 2.1.269。

1. 在 `config/llmservices.local.json` 添加 `claude-cli-local`（transport
   `claude-acp`，executable 为 `command -v claude-agent-acp` 的绝对路径）。
2. 启动后 `/api/config/agent-loops` 返回 `claude` 为 `available: true`，
   `serviceId` 为 `claude-cli-local`。
3. `POST /api/config/agent-loops/root {"agentLoopId":"claude"}` 返回
   `binding.serviceId = claude-cli-local`。
4. 向 Root 发送「请只回复一个词：OK」，约 9 秒后 Root 回复 `OK`。日志显示
   `claude-agent-acp` 常驻进程启动，其子进程 `claude` 的 `--mcp-config` 中包含
   `agent-society-root` stdio MCP server，session binding 状态为 `ready`。
