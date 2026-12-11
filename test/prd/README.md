# PRD 验收测试入口

本目录维护 PRD 验收 manifest 和最小结构测试，用来给后续 GAP 补测提供统一入口。

## 运行方式

```bash
npm run test:prd
```

等价的定向命令：

```bash
bun test test/prd/prd_acceptance_manifest.test.ts
```

GAP-003 Root 端到端验收夹具可定向运行：

```bash
bun test test/prd/root_e2e_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它用固定工具调用序列覆盖“用户需求 -> Root
-> 角色/负责人 -> 子智能体 -> 结果”闭环，并断言 TaskBrief 包含目标、约束、输入、输出和完成标准。

GAP-004 组织权限规则验收可定向运行：

```bash
bun test test/prd/org_permission_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它覆盖 `parentAgentId`
由调用者自动填充、显式冲突失败、非 root 智能体使用他人创建角色时明确拒绝、跨
`taskId` 通信默认拒绝/审批后允许/同任务允许，以及 Root 对同一 `taskId`
和角色复用直接子智能体。无 `createdBy`
的历史角色按兼容口径允许使用；manifest 不把 `FR-002`
整体标记为通过，是因为角色指标统计仍未覆盖。

GAP-007 工作空间安全验收可定向运行：

```bash
bun test test/prd/workspace_security_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它覆盖当前任务工作区文件读写边界、路径穿越和绝对路径拒绝、传入
`workspaceId` 不能改写当前任务归属、命令相对 `cwd` 限制、allow/deny
list、路径参数逃逸拒绝和超时结果。该覆盖不代表容器级沙箱或 `run_javascript`
的全量安全验收。

GAP-008 工件引用合同验收可定向运行：

```bash
bun test test/prd/artifact_reference_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它覆盖 `artifact_reference`
引用对象结构、跨智能体消息只携带引用和必要元数据且不携带完整
`content`、授权接收方通过引用读取内容，以及缺失引用、无权限和版本冲突的明确失败路径。

GAP-009 提示词系统验收可定向运行：

```bash
bun test test/prd/prompt_system_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它覆盖提示词模板按 `type/name.txt` 保存到
`promptsDir`、生成 `id/type/variables/version`
元数据、按类型列出模板、动态重读磁盘模板，以及 `{{variable}}` 变量替换。V1 通过
`PromptLoader`
提供模板创建、保存、版本递增和渲染边界；远程模板市场、审批流和完整 PromptOps 管理后台不在本 GAP 通过口径内。

GAP-010 配置系统范围验收可定向运行：

```bash
bun test test/prd/config_scope_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它覆盖 `AC-010-01`
的 V1 口径：启动时先加载 `app.json`，再用 `app.local.json` 深度覆盖；并验证
`config/app.local.json`、`config/llmservices.local.json` 默认在 `.gitignore`
中。本 GAP 已明确：配置热加载保留为后续增强，不纳入 `FR-010` 当前验收通过口径。

GAP-011 安全审计合同验收可定向运行：

```bash
bun test test/prd/security_audit_acceptance.test.ts
```

该夹具不接真实 LLM，不依赖网络或密钥。它覆盖 `NFR-013`
敏感配置加密存储合同，以及 `NFR-014`
关键操作审计字段合同。当前通过口径是本地安全合同：敏感配置字段以加密包裹对象持久化，不保留明文；审计记录包含
`actor`、`action`、`target`、`time`、`result` 和可选 `reason`。

GAP-012 性能验收可定向运行：

```bash
npm run test:perf
bun test ./test/bench/message_bench.ts
bun test test/performance/prd_performance_acceptance.test.ts
```

该基准不接真实 LLM，不依赖网络或密钥。它覆盖 `NFR-001`、`NFR-002` 和 `NFR-003`
的本地 MessageBus 验收口径：平均消息处理延迟 `<100ms`、吞吐 `>=100 msg/s`、`50`
个 agent 队列完整收发消息。固定报告结构为 `prd-performance-report/v1`；未达标时
`npm run test:perf` 返回非 0。

## 覆盖率基线

GAP-002 为 PRD 核心模块建立覆盖率口径，非阻塞报告入口：

```bash
npm run test:coverage:report
```

硬阈值检查入口保持为：

```bash
npm run test:coverage:check
```

当前 `NFR-015` 口径以 `scripts/coverage-baseline.js`
的 PRD 核心模块清单为准，阈值为核心模块加权覆盖率
`>80%`。单文件核心路径必须出现在 LCOV
records 中，目录核心路径至少需要一个匹配文件。`report`
模式用于基线和后续 GAP 迭代，不会因为当前覆盖率、missing
path 或 LCOV 缺失阻塞；`enforce` 模式保留失败能力，用于未来启用门禁。

详细现状见 `docs/features/coverage-baseline-report.md`。

## 状态含义

- `pass`：PRD 验收入口已直接执行并验证通过。
- `fail`：PRD 验收入口已直接执行并验证失败。
- `pending`：已有实现或测试线索，但尚未纳入 PRD 验收入口直接验证。
- `todo`：存在 PRD 能力缺口、口径缺口或需要后续专项补测。

## 当前基线

- manifest 覆盖正式 PRD 的 `FR-001` 到 `FR-011`。
- manifest 覆盖正式 PRD 的 21 个 AC：`AC-001-01` 到 `AC-011-02`，其中 `FR-010`
  只有 `AC-010-01`。
- `AC-010-02` 不属于正式 PRD，测试会显式阻止它进入正式 AC 列表。
- GAP-003 已将 `test/prd/root_e2e_acceptance.test.ts` 纳入入口，直接验证
  `AC-004-01` 和 `AC-005-02`。`FR-004` 仍为 `pending`，因为 `AC-004-02`
  Root 上下文隔离还待专项验收。
- GAP-004 已将 `test/prd/org_permission_acceptance.test.ts` 纳入入口，直接验证
  `AC-002-01`、`AC-006-02` 和早期 PRD 组织权限硬约束。`FR-002` 仍为
  `pending`，因为角色指标统计仍是实现或验收缺口。
- 本入口不改变业务代码行为，也不把未执行的业务测试标记为通过。
- GAP-005 已将 `test/prd/task_state_acceptance.test.ts` 纳入入口，直接验证
  `AC-005-01` 的 PRD 状态全集、`pending -> running -> completed`
  正常流转、`running -> failed`
  失败路径、未完成/终态/可恢复判定，以及任务列表API 对 `running -> active`
  的外部展示兼容。`NFR-006`
  当前只覆盖任务恢复服务对未完成任务的恢复通知边界，不代表智能体、消息队列和工具执行状态的全量自动恢复。
- GAP-006 已移除 Agents 页面默认 mock，Tasks/Agents 通过
  `web/modern/src/services/api.ts` 消费真实 `/api/tasks`、`/api/agents`
  响应，并用 `test/web/agent-list.test.js` 覆盖真实载荷归一化、空态、失败态和
  `running -> active` 筛选兼容。由于当前未加入浏览器级真实后端联调，
  `FR-011`、`AC-011-01`、`AC-011-02` 暂保持 `pending`，不标记为 `pass`。
- GAP-007 已将 `test/prd/workspace_security_acceptance.test.ts`
  纳入入口，直接验证 `FR-007`、`AC-007-01` 和 `AC-007-02`。`NFR-012`
  只覆盖到工作区文件/命令边界，不声明 JS 沙箱、网络隔离或容器级隔离已完成。
- GAP-008 已将 `test/prd/artifact_reference_acceptance.test.ts`
  纳入入口，直接验证 `FR-008`、`AC-008-01` 和
  `AC-008-02`。当前通过口径覆盖平台工件持久化和引用传递合同；API/UI 端展示联调仍属于后续集成验收范围。
- GAP-009 已将 `test/prd/prompt_system_acceptance.test.ts` 纳入入口，直接验证
  `FR-009`、`AC-009-01` 和
  `AC-009-02`。当前通过口径覆盖本地文件模板管理、版本元数据、动态加载和变量替换；不声明远程模板仓库、审批流或完整可视化 PromptOps 已完成。
- GAP-010 已将 `test/prd/config_scope_acceptance.test.ts` 纳入入口，直接验证
  `FR-010` 和
  `AC-010-01`。当前通过口径只覆盖启动时配置加载顺序、本地覆盖和本地配置 gitignore；配置热加载作为后续增强记录，不标为 V1 完成项。
- GAP-011 已将 `test/prd/security_audit_acceptance.test.ts` 纳入入口，直接验证
  `NFR-013` 和 `NFR-014`
  的本地合同。当前通过口径覆盖敏感配置加密包裹、明文不落盘判断，以及标准审计字段结构；不声明外部 KMS、多租户合规审计或集中审计平台已完成。
- GAP-012 已将 `test/performance/prd_performance_acceptance.test.ts` 和
  `npm run test:perf` 纳入性能验收入口，直接验证 `NFR-001`、`NFR-002` 和
  `NFR-003` 的本地 MessageBus 基准。当前通过口径覆盖本地消息延迟、吞吐和 50
  agent 队列并发；不声明真实 LLM、网络传输、浏览器渲染或生产部署性能已完成。
