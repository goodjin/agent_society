# Agent 宿主架构（hostd 模型下的 Agent 使用方式）

## 文档信息

- 项目：Agent Society
- 日期：2026-09-28
- 状态：已实施（本文同时是实现说明与迁移记录）
- 范围：平台使用 Agent 的方式（会话、绑定、帧、账本、恢复、释放、事件拉取）
- 参照：dsh 的 hostd 设计（一个后端一个进程、会话是槽位、帧账本与游标拉取）

## 1. 为什么要改

改之前，平台“使用 Agent”的方式是散的：

- 运行时直接摸协议后端，`openSession` 与 `runTurn` 每轮各调一次，
  会话是不是真的挂在 Agent 上、挂的是哪个原生会话号，没有人统一负责；
- “会话绑定”只是持久化里的一条记录（原生会话号），与“Agent 确实知道这个会话”
  混为一谈，重启后经常出现记录说有、Agent 说没有的静默错位；
- Agent 侧发生的事没有留痕：帧（增量输出、工具权限请求、往返结果）用完即弃，
  界面拿不到“这一轮发生了什么”的增量视图，只能整包重拉；
- 没有恢复三态：挂接失败要么炸要么被当成新会话，调用方分不清“接着来的、
  重建的、还是根本没有”。

hostd 的模型正好解决这四件事：宿主持有事实（会话记录、帧账本、Agent 连接、
帧归属），上层拿投影；一个后端一个进程，会话是槽位；账本给游标；恢复三态显式上报。

## 2. 分层与职责（对照 hostd）

| 参考架构 | 本项目对应物 | 持有什么 |
| --- | --- | --- |
| 界面（浏览器单页） | `web/modern` | 显示与输入，不做任何判断 |
| 网关（dsh 插件） | HTTP 服务 + 运行时控制面（`AgentHostService`） | 目录、转发、对话投影、推送界面 |
| hostd（每机常驻） | **Agent 宿主 `AgentHost`（新增）** | 会话记录、每会话帧账本、Agent 连接、帧归属 |
| Agent（dsh/codex/claude/grok） | 协议后端 `AcpBackend` / `CodexAppServerBackend` | 真正执行 |

分界线：**Agent 侧的一切都在宿主这一层完成，上层不直接接触 Agent。**
网关（运行时 / HTTP）只保留目录与对话投影；它保存的对话正文是从账本与回合
汇总出来的投影，不是 Agent 侧的真相。

## 3. 核心模型：一个后端一个进程，会话是槽位

一个后端（如 Codex）只启动一个进程，该后端的所有会话是这个进程里的若干个
槽位（`SessionSlot`）。槽位持有自己的：

- **记录**（会话清单里的 `SessionRecord`）；
- **序号空间**（帧账本 `SessionLedger`）；
- **状态机**（回合阶段：idle / prompting / awaiting_reply / recovering / released）；
- **待回复的请求表**（Agent 发来的权限、用户输入请求）；
- **提示队列**（同一会话的提示串行，队列在会话对象内，不在进程内）。

资源含义：会话数量增长不带来进程增长。槽位与 Agent 进程是两件事：

| 情况 | 含义 | 动作 |
| --- | --- | --- |
| 槽位在、进程在、已绑定 | 可以直接对话 | 直接发提示 |
| 槽位在、进程在、未绑定 | 先恢复绑定 | 挂接（resume）或重建（rebuild） |
| 槽位在、进程已退出 | 磁盘记录在 | 恢复即可（rebuild） |

## 4. 绑定

“绑定”指槽位在活着的 Agent 那里真正存在。会话记录里写着原生会话号
（`providerSessionId`），但那只是“Agent 知道这个会话”的一个念头，不是事实。

**约束：提示是唯一一条绝不能发给未绑定会话的帧。**
提示在受理之前先确认绑定（`SessionSlot.ensureBound`），未绑定则先完成恢复。
因此“从未挂接过的会话直接收到提示”是自愈路径，不是失败路径。

绑定成功、解除绑定都会在账本里留一笔（`session/bound`），读者能看到绑定变化。

## 5. 会话开始：三段，各有独立进度与超时

1. **准备 Agent 连接**（`agent_connection_prepare`，默认 30 秒）；
2. **初始化 Agent 连接**（`agent_connection_initialize`，默认 30 秒）；
3. **创建原生会话**（`agent_session_create`，默认 60 秒）。

握手只做一次，不是每个会话做一次：`AgentHost.ensureConnection` 里的初始化
对整个进程做一回，后续会话只走第三段。

## 6. 恢复：三种结果，显式上报

| 结果 | 条件 | 行为 |
| --- | --- | --- |
| resume（接着来的） | 进程仍在，Agent 认这个会话 | 直接接上 |
| rebuild（重建的） | 进程已退出，或 Agent 不认了 | 从磁盘记录恢复绑定，账本续写 |
| none（没有） | 磁盘上也没有该会话 | 显式视作新会话 |

恢复失败**显式报错**（`recovery.error` 非空），不会静默改成一个新会话——
除非调用方提供了一份上下文摘要，走“采纳”（`adoptSession`）：
摘要会以 `session/adopted` 留痕在账本里。这是“恢复失败后新建”的唯一通道。

## 7. 帧与帧归属

一帧就是一个方向的 JSON 信封：方向、id、method、params，外加两个归属性字段
（会话号、请求号）。协议差异（ACP 的 `sessionId`、Codex 的 `threadId`、
哪些方法是握手）收敛在连接的 `FrameClassifier` 里。

一帧进入宿主后依次判断，命中即止：

1. 带请求号（对某个请求的回复），且有槽位在等这个号 → 归该槽位；
2. 帧里写了会话号，且我们认这个号 → 归持有该号的槽位（可多于一个，子会话场景）；
3. 帧里写了会话号，但不属于我们任何一个 → 丢弃并记一行诊断
   （Agent 自己派的子任务、后台任务开的会话，不进任何账本）；
4. 帧里根本没写会话号 → 广播给所有槽位。

连接自身发出的请求（握手、建会话、挂接）不属于任何会话，永不写入账本。

## 8. 账本

每个会话一个目录：`ledger.jsonl`（每帧一行，只追加）与 `snapshot.json`（状态快照），
旁边一份全局会话清单（`sessions/index.json`）。

- **序号从 1 开始、稠密**，就是读者的游标；拉取时的“从哪之后开始”是**排他**的。
- **新帧的序号 = 全账本最大值 + 1，不是末行 + 1。** 末行未必是最大值
  （重开过的会话会出现更小的序号），按末行推会让新帧落到读者游标之下。
- **小块文字在 200 毫秒内合并后再落盘**（合并的块数记在 `merged`，共占一个序号）。
- **有裁剪**：裁剪后保留末行作为基线，并声明“缺口起点”（`gapStart`），
  读者据此重建续传。
- **提示正文不经过账本。** 账本记的是 Agent 侧发生的事；用户说的话由网关
  作为对话投影保存。两者分离，账本天然只有 Agent 一侧的视图。

## 9. 并发

- **同一会话的提示串行。** 队列在会话对象内，不在进程内（`SessionSlot.promptQueue`）。
- **Agent 发来的请求不排队**，会把当前这一轮挂起（`awaiting_reply`）等用户答复，
  不计作 Agent 沉默（挂起期间不走“沉默超时”）。
- **不同会话之间不排队**，共享一个 Agent 进程但各自推进。

## 10. 通道状态

每个会话一个通道状态，四态，语义严格区分：

| 状态 | 含义 |
| --- | --- |
| establishing（建立中） | 正在建立，还没做过一次真实往返 |
| open（已开） | 一次真实的往返刚成功过 |
| reconnecting（重连中） | 宿主根本没回答（超时、连接中途断） |
| disconnected（断开） | 宿主回答了“没有这个会话”，或连接确实断了 |

只有真实事件推进状态（`attach_started` / `round_trip_ok` / `no_answer` /
`proven_gone`），没有“顺手置为已开”这种写法。

**硬规矩：持久化的状态是缓存，不是事实。** 进程启动时（`AgentHost.start`），
所有自称“已开”的会话一律降级为断开——刚启动时不可能存在任何活通道——
从而强制走一次真实的挂接。

## 11. 释放

一段会话在无请求且无人跟随时被回收（`isIdleReleasable` / `release`）：
进程里的槽位消失，磁盘账本保留。释放是显式方法，也可由空闲策略触发。

## 12. 界面的呈现规则

界面**不按通道状态报警，按这一轮有没有真出问题报警**：

| 情况 | 呈现 |
| --- | --- |
| 回合进行中、等待确认 | 进行中 / 待确认 |
| 回合失败或被打断 | 红色 |
| 空闲（无论通道是否建立） | 正常，只显示 Agent 名 |

理由是信噪比：多数会话在多数时间是空闲的，空闲时没有活通道属于正常状态。
实现上，会话列表的标记由宿主投影的**回合阶段**（`phase`）与待确认请求数决定，
通道状态（`channel`）只作信息展示，不参与报警。

## 13. 对外接口

宿主暴露给网关的控制方法（HTTP 一比一映射）：

| 方法 | HTTP | 说明 |
| --- | --- | --- |
| 状态 | `GET /api/agent-host/status` | 宿主、会话清单（含绑定/通道/回合） |
| 槽位状态 | `GET /api/agent-host/sessions/:id` | 单会话视图 |
| 事件拉取 | `GET /api/agent-host/sessions/:id/events?cursor=&limit=` | **游标式**增量拉取，无长轮询等待，节奏由轮询方承担 |
| 释放 | `POST .../release` | 槽位消失、账本保留 |
| 重启 | `POST .../restart` | 解绑后重建绑定 |
| 采纳 | `POST .../adopt` | 带上下文摘要接管（唯一的新建通道） |
| 权限应答 | `POST .../permission` | 答复 Agent 的请求 |

宿主内部的控制方法（`AgentHost` / `AgentHostService`）：
`registerSession`（建立）、`openSession`（打开，含恢复三态）、`startSession`
（开始，三段式创建）、`attachSession`（挂接）、`prompt`（提示）、`steer`（插话）、
`cancel`（取消）、`restartSession`（重启）、`release`（释放）、`adoptSession`（采纳）、
`pullEvents`（增量拉取）、`answerRequest`（权限应答）、`state` / `listSessions` /
`status`（查询）。

## 14. 与既有实现的关系（迁移记录）

- **协议后端不改职责，改位置**：`AcpBackend` / `CodexAppServerBackend` 仍是
  “进程 + 协议 + 轮次汇总”，新增 `onFrame`（把线上每一帧递给宿主）与
  `isProcessAlive`（宿主据此判恢复路径）；`JsonRpcPeer` 统一在这里出帧
  （方向、id、method、params），协议差异由 `FrameClassifier` 吸收。
- **运行时只走宿主**：`RuntimeLlm.handleWithProviderManagedBackend` 不再直接
  `openSession` / `runTurn`，改为 `AgentHostService.openOrAttach`（恢复三态上报）
  与 `sendPrompt`（受理前确认绑定）。回滚只需把这两处换回旧调用，账本与清单保留。
- **兼容**：`AgentBackend` 接口保持不变（`onFrame` / `isProcessAlive` 为可选新增），
  旧的 API（openai-compatible）路径不动；CLI 失败仍走既有 API fallback，
  上下文边界仍是 `society-persisted-projection-only`。
- **数据落点**：`<dataDir>/agent_host/sessions/<会话>/ledger.jsonl|snapshot.json`，
  全局清单 `<dataDir>/agent_host/sessions/index.json`。

## 15. 验证

- 新增 `test/platform/agent_host.test.ts`（21 例）：账本序号/排他游标/合并/裁剪缺口、
  帧归属四条规则与握手不入账本、通道状态转移与启动降级、提示前确认绑定（自愈）、
  提示串行、Agent 请求挂起当前轮、恢复三态与显式失败、采纳需摘要、释放保账本、
  游标拉取无等待。
- 既有回归：`provider_managed_runtime.test.js` 等 11 个文件 84 例改为穿过真实宿主层
  断言同一组行为（增量输入、自动回复目标、失败与 fallback），全部通过；
  类型检查（`tsc --noEmit`、`web/modern tsc -b`）通过。

## 16. 已知边界

- 会话清单与账本按“每会话一个目录”落盘，超大规模会话的清单是整文件重写
  （与既有 CLI 会话存储同策略）；需要时再换成分片。
- 帧账本裁剪目前由调用方按需触发（`prune`），空闲回收策略尚未自动裁剪。
- 权限应答在协议后端仍按服务策略自动放行/拒绝；人工审批流走
  `POST .../permission` 的通道已经打通，前端入口待接。
