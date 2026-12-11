# 角色与 Agent Loop 绑定架构

## 文档信息

- 项目：Agent Society
- 日期：2026-08-26
- 状态：已确认需求下的实施架构
- 输出规模：复杂（组织数据、运行时、后端适配、配置 API 与设置界面跨层变更）

## 1. 需求提取

| ID           | 类型     | 内容                                                                             | 状态      |
| ------------ | -------- | -------------------------------------------------------------------------------- | --------- |
| FR-LOOP-001  | 功能     | Root 独立绑定 Agent Loop，并可在设置界面选择 Codex 或 Grok                       | confirmed |
| FR-LOOP-002  | 功能     | 普通智能体只能继承角色的 Agent Loop，创建后不可修改                              | confirmed |
| FR-LOOP-003  | 功能     | 创建角色时必须选择默认 Agent Loop，后续只能在角色上修改                          | confirmed |
| FR-LOOP-004  | 功能     | 模型 Provider 可独立配置，系统内部实现以 Provider Agent Loop 与 Codex、Grok 平级 | confirmed |
| FR-LOOP-005  | 功能     | 每种 Agent Loop 通过统一接口接入，Codex、Grok 和 Provider 各自完成适配           | confirmed |
| FR-LOOP-006  | 功能     | Codex/Grok session/thread 创建时显式传入会话工作目录 cwd                         | confirmed |
| BR-LOOP-001  | 业务规则 | Role 是 Agent 定义，智能体实例是 session；实例只属于创建它的团队/任务上下文      | confirmed |
| NFR-LOOP-001 | 兼容     | 旧角色只有 llmServiceId 时可迁移为 Provider loop，旧智能体可安全恢复             | assumed   |
| NFR-LOOP-002 | 一致性   | 角色修改只影响修改后新建的智能体，不改变已有 session 的 loop/provider 快照       | confirmed |

### 验收标准

| ID          | 验收标准                                                             |
| ----------- | -------------------------------------------------------------------- |
| AC-LOOP-001 | Root 设置只接受 codex 或 grok，保存后新请求按新 loop 执行            |
| AC-LOOP-002 | 新角色缺少 agentLoopId 时创建失败；provider loop 必须有有效 provider |
| AC-LOOP-003 | 创建智能体时把角色的 agentLoopId 和 providerId 写入智能体元数据      |
| AC-LOOP-004 | 修改角色后，既有智能体仍使用原快照，新智能体使用新配置               |
| AC-LOOP-005 | 智能体详情和控制 API 不提供修改 Agent Loop 的入口                    |
| AC-LOOP-006 | Provider、Codex、Grok 均由统一 AgentLoopAdapter 调度                 |
| AC-LOOP-007 | Codex thread/start 和 Grok session/new 收到任务 workspace 的 cwd     |

## 2. 现状与问题

- `Role.llmServiceId` 同时承担模型 provider 和 CLI transport/Agent
  Loop 选择，数据含义混杂。
- `AgentMetadata` 没有执行后端快照，因此角色修改会隐式改变既有智能体下一轮选择。
- `RuntimeLlm`
  直接在 OpenAI-compatible 与 provider-managed 两条路径间分支，没有统一的 loop 调度接口。
- Root 依赖全局默认服务，没有独立、受约束的 Agent Loop 设置。
- Codex/Grok 已分别在 `thread/start`/`session/new`
  传递 cwd，但规则没有进入统一契约和跨适配器测试。

## 3. 核心决策

### DEC-LOOP-001：Agent Loop 与模型 Provider 解耦

定义稳定的 loop 标识：

```ts
type AgentLoopId = 'provider' | 'codex' | 'grok';
```

- `provider`：系统内部 OpenAI-compatible Agent Loop，模型由 `llmServiceId`
  指定。
- `codex`：Codex app-server Agent Loop，实际 CLI service 由 transport 映射解析。
- `grok`：Grok ACP Agent Loop，实际 CLI service 由 transport 映射解析。

`llmServiceId` 保留为 Provider loop 的模型 provider
ID，避免把已有模型配置迁入第二套注册表。

### DEC-LOOP-002：角色配置 + 智能体不可变快照

Role 增加 `agentLoopId`；AgentMetadata 增加：

```ts
agentLoopId: AgentLoopId;
agentLoopServiceId: string | null;
```

创建智能体时从角色复制快照。运行时只读取智能体快照，不回读角色当前值。角色更新仅影响未来创建的智能体。

兼容策略：

- 旧角色缺少 `agentLoopId`：若 `llmServiceId` 指向 codex/grok
  transport，则迁移为对应 loop；否则迁移为 provider。
- 旧智能体缺少快照：加载时根据当时持久化角色补齐并立即持久化；这是唯一一次兼容回填。

### DEC-LOOP-003：Root 使用独立设置

应用配置增加：

```json
{
  "agentLoops": {
    "root": "codex",
    "services": {
      "codex": "codex-local",
      "grok": "grok-local"
    }
  }
}
```

Root 不伪装成普通 Role，也不写入普通 AgentMetadata。Root 设置 API 只允许
`codex|grok`，并校验对应 transport 的启用 service 存在。

### DEC-LOOP-004：统一 AgentLoopAdapter

```ts
interface AgentLoopAdapter {
  readonly id: AgentLoopId;
  execute(input: AgentLoopExecutionInput): Promise<void>;
  interrupt(agentId: string): Promise<boolean>;
}
```

- Provider adapter 调用现有 runtime-managed 工具循环。
- Codex/Grok adapter 通过现有 `AgentBackend` 协议调用 provider-managed
  session/turn。
- RuntimeLlm 只负责解析当前智能体的不可变 binding，并委托 adapter；协议差异留在 adapter/backend 内。

### DEC-LOOP-005：cwd 是 session 开启契约

统一执行输入必须包含已解析的绝对
`workspacePath`。适配器在打开新 session 时传递它；已有 binding 恢复使用 binding 保存的 workspace，禁止随角色或全局默认变化漂移。

## 4. 模块设计

| ID          | 模块               | 职责                                                                  |
| ----------- | ------------------ | --------------------------------------------------------------------- |
| MOD-LOOP-01 | AgentLoopRegistry  | 注册 provider/codex/grok adapter，解析 loop 与 transport service 映射 |
| MOD-LOOP-02 | Role/Agent binding | 验证角色 loop，创建智能体不可变快照，兼容旧数据                       |
| MOD-LOOP-03 | Root loop settings | 读取、校验、持久化 Root loop 和 CLI service 映射                      |
| MOD-LOOP-04 | Runtime dispatch   | 依据 Root 设置或 AgentMetadata 快照选择 adapter                       |
| MOD-LOOP-05 | Settings UI        | Root loop 选择、真实角色管理、Provider 配置入口                       |

## 5. 接口设计

### Root 设置

- `GET /api/config/agent-loops`
  - 返回可用 loops、Root 当前 loop，以及各 loop 解析到的 service 和可用状态。
- `POST /api/config/agent-loops/root`
  - 输入 `{ "agentLoopId": "codex" | "grok" }`。
  - 错误：`invalid_agent_loop`、`agent_loop_service_unavailable`。

### 角色

- `GET /api/roles` 增加 `agentLoopId` 与 `llmServiceId`。
- `POST /api/roles` 创建角色，要求 `agentLoopId`；provider
  loop 要求有效的 OpenAI-compatible `llmServiceId`。
- `POST /api/role/:roleId/agent-loop` 更新角色未来实例的 loop/provider 绑定。
- 旧 `/api/role/:roleId/llm-service` 保留兼容，但只能更新 provider
  loop 的 provider；不得改变既有智能体。

### 智能体

- 列表/详情可只读展示 `agentLoopId` 和 provider/service 快照。
- 不新增任何智能体级修改 endpoint。

## 6. 数据与状态规则

```text
角色 R(provider, provider-A)
  ├─ 创建 S1 -> snapshot(provider, provider-A)
  ├─ 角色改为 codex
  ├─ S1 继续 provider-A
  └─ 创建 S2 -> snapshot(codex, codex-service)
```

- snapshot 在智能体创建事务中与 AgentMetadata 一起持久化。
- session binding 键继续使用
  `agentId + serviceId`，因此同一智能体不会在角色修改后切换 thread。
- 删除/禁用被新角色引用的 provider 时，创建新智能体失败并给出明确错误；既有 session 可继续到后端自然失败或恢复。

## 7. 迁移、回滚与风险

- 读取时迁移、写回后使用新字段；不批量重建 provider session。
- 原 `llmServiceId` 字段保留，降低回滚成本。
- 回滚可忽略 `agentLoopId` 和 AgentMetadata 快照，恢复旧选择逻辑；session
  binding 文件无需删除。
- 风险：当前设置页角色管理是 mock，必须替换为真实 API，不能只加下拉框。
- 风险：旧测试把创建角色时自动模型选择视为默认行为；新规则下需要显式 provider/loop 或由受控兼容默认补齐。

## 8. 需求—架构处置矩阵

| 需求 ID      | 架构元素                       | 处置状态 | 证据或原因                           |
| ------------ | ------------------------------ | -------- | ------------------------------------ |
| FR-LOOP-001  | DEC-LOOP-003, MOD-LOOP-03/05   | covered  | Root 独立设置与 UI                   |
| FR-LOOP-002  | DEC-LOOP-002, MOD-LOOP-02/04   | covered  | 创建快照、运行时只读                 |
| FR-LOOP-003  | DEC-LOOP-002, 角色 API/UI      | covered  | 创建必选、更新只影响未来实例         |
| FR-LOOP-004  | DEC-LOOP-001, Provider adapter | covered  | Provider 与 CLI loops 平级           |
| FR-LOOP-005  | DEC-LOOP-004, MOD-LOOP-01/04   | covered  | 统一 adapter 契约                    |
| FR-LOOP-006  | DEC-LOOP-005                   | covered  | workspacePath 是 open session 必填项 |
| BR-LOOP-001  | DEC-LOOP-002/005               | covered  | session 快照和任务 workspace         |
| NFR-LOOP-001 | 迁移策略                       | covered  | 旧字段推导并写回                     |
| NFR-LOOP-002 | 数据状态规则                   | covered  | 角色修改不触碰既有 snapshot          |

覆盖门禁：PASS。没有阻塞实施的未决需求。
