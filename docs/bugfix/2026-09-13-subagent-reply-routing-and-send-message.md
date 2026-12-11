# Bug Fix: 子智能体无法向上级汇报（自动回复发给 user、缺少 send_message）

## 问题描述

- 日期：2026-09-13
- 严重程度：High
- 影响范围：所有层级分派场景（coordinator → worker/researcher/reviewer），claude / grok / codex 三种 CLI 后端尤为明显

智能眼镜行业调研任务中，负责人（coordinator，claude loop）派发的 6 位分析师（researcher，claude loop）
全部"零响应"。日志显示分析师其实已完成研究并把结果写入工作区
`research/smart-glasses/`，但：

1. 分析师的最终回复被自动发送给了 `user`，负责人一条都没收到。
2. 分析师会话里没有 `send_message` 工具，无法主动发 ack / result 给负责人。
3. 服务器日志每分钟重复告警 `检查文件修改时间失败 require is not defined`。

## 根因分析

- `src/platform/runtime/runtime_llm.ts`：CLI 后端路径
  `handleWithProviderManagedBackend` 和 API 路径 `doLlmProcessing`
  在 LLM 未调用 `send_message` 时，把纯文本回复硬编码发给 `'user'`。这对 root
  （用户代理）是正确的，对被上级派任务的子智能体则把交付物送错了收件人。
- `src/platform/extensions/tool_group_manager.ts` 把 `send_message` 归入
  `org_management` 工具组；`researcher` / `worker` / `reviewer`
  等角色默认没有该组，因此 `isToolAvailableForAgent` 判定不可用。
  `SocietyToolDispatcher` 只通过 MCP 桥暴露 `SOCIETY_CONTROL_TOOLS`
  中被授权的工具，对这些角色过滤后为空集，claude 会话里完全看不到平台工具。
- `src/platform/utils/tool_description_loader.ts` 在 ESM 模块里用
  `require('node:fs')`，每次定时检查配置文件都抛错并被吞掉，热重载实际失效。
- 重启调研后又暴露第四个问题：`spawn_agent_with_task` 取 taskId 的优先级是
  “消息中的 taskId > 创建者自身任务”。root 的每条后续消息都带新 taskId，负责人在处理这条消息时
  派生的分析师就被归到新任务，与负责人自身任务不同；随后负责人催促分析师、分析师回报负责人都被
  `cross_task_communication_denied` 拦截。而 `request_cross_task_permission` 等工具不在任何工具组里，
  谁也调不到，形成死锁。

## 修复方案

- `role_types.ts` 新增 `BASE_AGENT_TOOLS = ['send_message']`；`runtime_tools.ts`
  的权限检查对非 root 智能体直接放行基础工具，`getToolDefinitionsForAgent`
  补齐其定义。角色 `toolGroups` 只决定扩展能力，不再能剥夺子智能体的汇报能力。
- `runtime_llm.ts` 新增 `resolveAutoReplyTarget(agentId, message)`：
  root 始终回复 `user`；其他智能体优先回复触发本轮的发送者，发送者不可达或是自己
  （延迟提醒）时回退到父智能体，最后兜底 `user`。两处自动发送均改用该目标。
- `tool_description_loader.ts` 改为顶部 `import fs from "node:fs"`。
- `org_management` 工具组描述更新，说明 `send_message` 已是基础工具。
- `tool_executor.ts` 的 spawn taskId 优先级改为 `args.taskId > 非 root 创建者自身任务 > 消息 taskId`，
  子智能体始终与创建者同任务；root 不属于任何任务，仍取消息 taskId。
- `cross_task_permission_manager.ts` 的 `checkPermission` 对直接父子关系直接放行，
  作为历史数据（已错归任务的实例）的兜底。

## 验证步骤

1. ✅ `vitest run test/platform/provider_managed_runtime.test.js test/platform/society_cli_tool_bridge.test.js`
   通过，新增用例覆盖"回复派任务的上级"与"自提醒回退到父智能体"。
2. ✅ `npx bun test test/platform/runtime_tools.test.js` 13 个用例全部通过。新增用例：researcher
   角色可用 `send_message`，仍不可用 `create_role`，工具定义列表含且仅含一个 `send_message`。
   顺带修复该文件的 fixture：spawnAgent 需要一个 openai-compatible 服务来解析 agentLoop
   绑定，此前依赖开发者本机 `config/llmservices.local.json`，本机只配了 CLI 服务时 8 个旧用例
   都会失败；现在测试在临时目录写入自己的 `llmservices_template.json`。
3. ✅ `npx bun test test/platform/tool_executor.test.js` 28 个用例通过。新增用例：负责人在处理带新 taskId
   的 root 消息时派生的子智能体仍归属负责人自身任务，且父子通信权限检查放行。同样补了 provider fixture，
   并给两个旧 create_role 用例补上现已必填的 `agentLoopId`（此前 5 个用例在本机失败）。
4. ✅ `npx bun test test/platform/cross_task_permission.test.js` 10 个用例通过，新增“直接父子跨任务无需权限”用例。
5. ✅ `tsc -p tsconfig.build.json` 类型检查与 `npm run build` 通过。
4. ⚠️ 运行中的服务器（`node start.js`，加载编译产物）需要重启后才会应用本修复；
   验证期间未重启，以免打断正在执行的调研任务。

## 设计建议

- CLI 后端智能体拿不到 `put_artifact` 等非控制类工具，目前只能靠工作区文件交付；
  如需工件语义，应把 artifact 工具纳入 MCP 桥暴露范围。
- 平台自动回复应视为"回信"而非"广播"，后续新增回复路径请统一调用
  `resolveAutoReplyTarget`。
- `acp_backend.ts` 的 `turnTimeoutMs` 固定为 30 分钟且未接入配置。调研类分析师单轮常超过
  30 分钟（本次一位分析师在写完 469 行正文后被 `session/prompt` 超时打断，来源列表未写完）。
  建议把该值接入服务配置，或按角色类型放宽。
- `request_cross_task_permission` 等四个跨任务权限工具不在任何工具组的映射里，任何角色都调不到；
  要么补进 `org_management`，要么删掉提示中的“使用 request_cross_task_permission 申请权限”。
