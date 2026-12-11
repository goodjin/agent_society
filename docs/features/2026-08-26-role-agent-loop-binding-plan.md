# 角色与 Agent Loop 绑定开发计划

## 文档信息

- 项目：Agent Society
- 日期：2026-08-26
- 对应架构：`docs/architecture/2026-08-26-role-agent-loop-binding.md`
- Mission：`role-agent-loop-binding`

## 1. 目标

将 Agent
Loop 从模型服务中解耦，建立 Root 独立选择、角色默认绑定、智能体创建时不可变快照、Provider/Codex/Grok 统一适配以及 session
cwd 契约。

## 2. 实施批次

| 批次 | Feature                             | 主要结果                                 | 依赖              |
| ---- | ----------------------------------- | ---------------------------------------- | ----------------- |
| 1    | feature-agent-loop-contract         | 统一 loop 契约、注册表和 Root 配置持久化 | -                 |
| 2    | feature-role-session-binding        | 角色绑定、智能体不可变快照和迁移         | contract          |
| 3    | feature-agent-loop-runtime-adapters | Provider/Codex/Grok 统一调度与 cwd       | contract, binding |
| 4    | feature-agent-loop-settings-ui      | Root 与角色真实设置界面                  | contract, binding |
| 5    | feature-agent-loop-integration-gate | 集成回归、迁移与无智能体修改入口审计     | runtime, UI       |

## 3. 验收重点

- Root 只能通过独立设置选择 Codex/Grok。
- 普通角色创建时有明确默认 loop；provider loop 选择模型 provider。
- 智能体创建后使用持久快照，不因角色更新而变化。
- Provider/Codex/Grok 都通过统一 adapter 执行。
- Codex `thread/start`、Grok `session/new` 使用任务 workspace cwd。
- 设置页不再使用角色 mock，也不在智能体详情提供修改 loop 的入口。

## 4. 测试策略

- 组织持久化测试：旧数据迁移、角色更新与实例快照隔离。
- 运行时测试：三种 adapter 路由、Root 独立选择、provider 选择。
- 协议测试：Codex/Grok 创建 session 的 cwd 参数。
- API/UI 合同测试：Root 设置、角色创建/更新、错误校验和无智能体更新入口。
- 最终门禁：定向测试、TypeScript、Web 构建、diff check。

## 5. 兼容与范围

- 保留现有 LLM provider 配置和 `llmServiceId` 数据。
- 保留现有 CLI backend、session store 与 fallback 实现。
- 不增加运行中智能体切换 Agent Loop 的能力。
- 不自动提交、推送或删除现有工作区改动。
