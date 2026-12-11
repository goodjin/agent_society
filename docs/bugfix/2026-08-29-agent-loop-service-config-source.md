# Bug Fix: Codex Agent Loop 无法读取已导入服务

## 问题描述

- 日期：2026-08-29
- 严重程度：High
- 影响范围：Root Codex/Grok Agent Loop、设置页模型服务导入与热加载

Root 选择 Codex 后处理消息失败：

`agent_loop_service_unavailable: codex`

本机 Codex CLI 已安装并登录，通过设置 API 导入后，服务列表能看到 Codex，但 Agent
Loop 状态仍显示不可用。

## 根因分析

- 设置 API 的 `Config` 服务读取和写入 `config/llmservices.local.json`。
- 运行时 `LlmServiceRegistry` 只合并模板和旧版
  `~/.agent-society/llm_services.json`，没有读取设置 API 的项目级配置。
- 热加载路径还会丢失 CLI 的 `transport`、`executable` 和协议参数。

因此同一系统存在两个互相不可见的模型服务配置来源。

## 修复方案

- 注册表加载顺序统一为：模板、旧版用户配置、项目级受管配置。
- `llmservices.local.json` 优先于 `llmservices.json`，与 `Config.getServices()`
  一致。
- 热加载保留 Codex/Grok CLI transport、可执行文件、协议参数及认证状态。
- 增加设置 API 本地配置进入运行时注册表的回归测试。

## 验证步骤

验证日期：2026-09-12（Node 24，本机 Codex CLI 0.148.0）

1. ✅ CLI 服务配置、Agent
   Loop 契约/运行时、角色绑定、Codex 后端与集成测试通过（vitest：cli*service_config
   6/6、agent_loop*\* 与 role_agent_loop_binding 34/34、codex_app_server_backend
   8/8、cli_agent_backends.integration 43/43）。
2. ✅ `tsc --noEmit` 与 `tsc -p tsconfig.build.json` 通过。
3. ✅ 重启系统后日志出现 `加载项目模型服务配置`，路径为
   `config/llmservices.local.json`。
4. ✅ `/api/config/agent-loops` 中 Codex 为 `available: true`，`serviceId`
   指向导入的服务。
5. ⚠️ 向 Root 发送真实消息：HTTP 200，Codex
   app-server 进程启动并恢复既有 thread， `turn/start` 已发出。原错误
   `agent_loop_service_unavailable: codex`
   不再出现。最终 turn 被 provider 拒绝，原因是 ChatGPT 账号 Codex 用量已达上限（提示 2026-10-09 后重试），属于账号配额问题，与本次代码修复无关。额度恢复后应再跑一次真实消息确认 Root 回复。

## 验证过程中发现并一并修复的问题

真实消息验证暴露了两个被原 bug 掩盖的缺陷：

- **错误信息丢失**：`RuntimeLlm.handleWithProviderManagedBackend`
  把 provider 返回的错误对象直接拼进字符串，日志只显示
  `Provider turn failed: [object Object]`。新增 `formatProviderError()` 提取
  `message` 或序列化为 JSON。
- **恢复线程时模型漂移**：`CodexAppServerBackend` 只在 `thread/start`
  传模型，`thread/resume`（含进程启动时的
  `restoreBindings`）不传，导致 service 修改模型后旧线程仍用创建时的模型。两处 resume 统一走
  `buildResumeParams()`，与 `thread/start` 一样附带当前 service 的
  `model`。Codex app-server v2 的 `ThreadResumeParams` 支持 `model`
  覆盖。新增回归测试覆盖新建与恢复线程的模型参数。

另有一个本机配置问题：从 `~/.codex/config.toml` 导入的服务 `model` 为
`gpt-5.6-sol`，Codex 已不再对 ChatGPT 账号提供该模型（以及 config.toml 当前的
`gpt-6-astra`）。已把本机 `config/llmservices.local.json` 的模型改为
`~/.codex/models_cache.json` 中列出的 `gpt-5.6-terra`。该文件不入库。

## 设计建议

- 模型服务应只有一个规范持久化入口；旧版用户目录文件仅作为兼容读取源，后续迁移到项目级本地配置。
- 导入外部 CLI 配置时应对照 `models_cache.json`
  校验模型是否对当前账号可用，或在设置页展示 provider 返回的原始错误，避免用户只看到通用失败提示。
