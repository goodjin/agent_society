# 持久 CLI Agent 后端开发计划

## 目标

以 Codex app-server 和 Grok ACP 常驻会话作为 Agent
Society 的主要 Agent 后端，复用本机登录态和订阅能力，同时保留 OpenAI-compatible
API 后端作为兼容与降级路径。

对应架构：`docs/architecture/2026-08-24-persistent-cli-agent-backends.md`。

## 交付批次

| 批次 | Feature                             | 主要结果                                      | 依赖                     |
| ---- | ----------------------------------- | --------------------------------------------- | ------------------------ |
| 1    | feature-cli-backend-foundation      | 后端契约、JSON-RPC、进程监督和 binding 持久化 | -                        |
| 2    | feature-codex-app-server            | Codex 常驻 app-server 多 thread 适配          | foundation               |
| 2    | feature-grok-acp                    | Grok 常驻 ACP 多 session 适配                 | foundation               |
| 3    | feature-society-control-tool-bridge | CLI 调用受治理的 Society 控制工具             | foundation               |
| 4    | feature-provider-managed-runtime    | Runtime 使用 CLI 自有会话和工具循环           | Codex、Grok、tool bridge |
| 5    | feature-cli-service-configuration   | transport 配置、扫描、管理 API 和 UI          | foundation               |
| 6    | feature-cli-resilience-integration  | 重启恢复、fallback、观测和端到端门禁          | runtime、configuration   |

## T-01 后端基础设施

- 新增 `AgentBackend`、`SessionBinding`、turn/event/error 类型。
- 实现无 shell 的常驻子进程监督器和双向 JSON-RPC peer。
- 实现 `<dataDir>/state/cli_agent_sessions.json` 原子存储。
- 为并发请求、通知、server
  request、超时、异常 JSON、进程退出和重启编写 fake-process 测试。

## T-02 Codex App Server

- 一进程承载多个 thread。
- 完成 initialize、account/read、thread start/resume、turn
  start/steer/interrupt。
- 聚合 final message、usage、状态和错误事件。
- 使用版本能力探测；动态工具作为实验能力单独降级。

## T-03 Grok ACP

- 一进程承载多个 ACP session。
- 使用 cached_token 复用本机登录态。
- 完成 initialize/authenticate、session
  new/load/prompt/cancel 和 session/update 聚合。
- 禁用主路径自动更新，避免后台升级改变运行中协议。

## T-04 Society 控制工具桥

- 从现有工具定义中过滤组织、通信、状态和 yield 类工具。
- Codex dynamic tool 直接调用 Runtime ToolExecutor。
- Grok 通过本地 MCP stdio bridge 和受认证 IPC 调用同一个 dispatcher。
- 每次调用绑定 agentId、taskId 和当前 ctx；拒绝跨 Agent 冒用和未授权工具名。

## T-05 Runtime provider-managed 路径

- backend factory 根据 transport 创建 API/Codex/Grok backend。
- RuntimeLlm 对 API 保留现有 tool_calls 循环；对 CLI 每条消息只启动一个 provider
  turn。
- CLI final response 转换为现有 assistant
  message、ConversationTurn、ContextRecord 和 MessageBus 输出。
- 本地 conversation 继续用于 UI/审计，但不向持久 CLI 重放完整历史。

## T-06 配置和管理体验

- service
  schema 增加 transport、executable、profile、sandbox、approval、reasoning
  effort 和 fallback 配置。
- 旧 service 无 transport 时自动按 API 解释。
- 外部模型扫描扩展为 CLI 可执行文件、版本和认证状态扫描，不复制认证数据。
- 设置页支持 CLI service 和 provider 健康/session 状态。

## T-07 可靠性与集成门禁

- fake Codex/Grok 端到端夹具验证 PID/session 复用。
- 验证进程崩溃、session not found、请求超时、中断、插话、服务切换和 API
  fallback。
- 验证 shutdown 不遗留子进程，binding 写入无密钥。
- 添加配置示例、部署说明、排错说明和回滚步骤。

## 非范围

- 修改 Codex 或 Grok CLI 本身。
- 绕过 provider 订阅、配额或认证限制。
- 把 CLI 登录 token 复制进 Agent Society 配置。
- 首版实现跨机器远程 app-server/ACP；仅支持本机 stdio 常驻进程。
- 删除现有 HTTP API 后端。

## 质量门禁

- 所有协议测试必须使用本地 fake server，可重复且不消耗真实订阅额度。
- 真实 CLI smoke test 只做显式 opt-in，不进入默认测试。
- 相关 Bun 测试、TypeScript 检查和前端构建通过；若存在基线失败，必须区分并记录。
- 代码审查重点检查命令注入、权限绕过、跨 Agent
  session 串线、进程泄漏和敏感信息日志。
