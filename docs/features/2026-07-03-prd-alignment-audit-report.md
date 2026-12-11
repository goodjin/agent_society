# PRD 对齐审计报告

日期：2026-07-03

分支：`codex/prd-alignment-audit`

## 1. 审计范围

本报告只审计 PRD 需求与当前代码、测试、文档之间的对齐情况，不包含业务代码修改。

主要输入：

- `docs/prd/AGENT_SOCIETY_PRD.md`
- `requirements/agent_society_prd_v0.1.txt`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/DETAILED_DESIGN.md`
- `src/`
- `web/modern/src/`
- `test/`

状态口径：

- `verified`：有实现、有直接测试，并且本轮基线命令覆盖或可作为当前可执行证据。
- `implemented_unverified`：有明确实现和测试文件，但当前项目默认测试入口没有完整执行该覆盖面。
- `partial`：有部分实现或部分测试，但与 PRD 描述存在能力缺口、口径差异或 UI/运行态未打通。
- `missing`：未发现可对应实现或验证证据。
- `out_of_scope_v1`：PRD 明确不属于 V1。
- `ambiguous`：PRD 或设计口径不足，需要产品/架构补充定义。

## 2. 总体结论

当前项目已经具备 Agent
Society 的主体骨架：组织原语、角色、智能体、Root、任务、消息、工作空间、工件、提示词、配置、HTTP 服务和管理界面均能找到对应代码。架构文档也按 FR-001 到 FR-011 做了直接映射。

主要差距不在“完全没做”，而在三类问题：

1. PRD 宣称多个模块“已实现”，但当前可执行基线只跑了很小一部分测试，无法支撑这些验收项全部通过。
2. 管理界面存在页面与组件，但多处仍使用 mock 数据或 TODO，不能视为已完成 PRD 的任务/智能体运行态管理。
3. NFR 的性能、可用性、覆盖率等指标缺少当前可复现的验收报告，尤其是 `<100ms`
   消息延迟、`>=100 msg/s` 吞吐、`>=50 agents` 并发、`99.5%`
   可用性、核心测试覆盖率 `>80%`。

正式 PRD 只有 21 个 AC：`AC-001-01` 到 `AC-011-02`，其中 `FR-010` 仅包含
`AC-010-01`。此前计划中提到的 `AC-010-02`
不属于正式 PRD，应改为 FR-010 下的潜在补充需求或后续 PRD 修订项。

## 3. FR 对齐矩阵

| ID     | PRD 需求     | 架构映射                                    | 代码证据                                                                                                                                                                                                                | 测试证据                                                                                                                                                                              | 状态                   | 优先级 | 缺口                                                                                                                                                   |
| ------ | ------------ | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-001 | 组织原语系统 | `DETAILED_DESIGN.md` 将其映射到核心子系统 0 | `src/platform/runtime/tool_executor.ts` 定义 `find_role_by_name`、`create_role`、`spawn_agent_with_task`、`send_message`、`put_artifact`、`run_javascript` 等工具；`src/platform/runtime/runtime_tools.ts` 做工具组映射 | `test/platform/tool_executor.test.js`、`test/platform/runtime_tools.test.js`、`test/modules/chrome.test.js` 等                                                                        | partial                | P1     | PRD 描述“18 个核心原语 + 浏览器/多模态/计划任务”等，代码工具名和能力边界与 PRD 原语清单不完全同名；当前默认测试未覆盖完整工具族。                      |
| FR-002 | 角色系统     | 核心子系统 2                                | `src/platform/core/org_primitives.ts`、`src/platform/runtime/tool_executor.ts` 的 `create_role`、`update_role`、`find_role_by_name`                                                                                     | `test/platform/org_primitives.test.js`、`test/platform/tool_executor.test.js`                                                                                                         | partial                | P1     | 角色创建/查询/更新有实现，角色指标统计的运行态来源和 UI/API 输出证据不足。                                                                             |
| FR-003 | 智能体系统   | 核心子系统 4                                | `src/platform/runtime/agent_manager.ts`、`src/platform/core/agent_society.ts`、`src/platform/runtime/tool_executor.ts` 的 `spawn_agent_with_task`、`query_agent_status`                                                 | `test/platform/agent_manager.test.js`、`test/platform/agent_society.test.js`、`test/platform/query_agent_status.test.js`                                                              | partial                | P1     | 生命周期能力有基础实现，但“内存加载/卸载、状态完整流转、异常回收”的验收链路未形成单一可执行场景。                                                      |
| FR-004 | Root 智能体  | 核心子系统 4 / Root 设计                    | `src/platform/core/agent_society.ts` 的 `_registerRootAgent`、`submitRequirement`；`src/platform/runtime/root_context_builder.ts`                                                                                       | `test/platform/root_context_builder.test.js`、`test/platform/task_history_manager.test.js`、`test/platform/agent_society.test.js`                                                     | partial                | P1     | Root 注册、上下文隔离、任务入口存在；“根据需求自动判断并委派负责人”的 LLM 驱动验收缺少稳定测试。                                                       |
| FR-005 | 任务系统     | 核心子系统 5                                | `src/platform/services/task/task_state_manager.ts`、`src/platform/services/task/task_recovery_service.ts`、`src/platform/routes/task_api_handler.ts`                                                                    | `test/task_recovery_test.mjs`、`test/platform/task_brief.test.js`、`test/platform/task_history_manager.test.js`                                                                       | partial                | P1     | 状态与恢复有实现；PRD 要求的完整状态流转、任务委托书生成、API/UI 串联仍需端到端验收。                                                                  |
| FR-006 | 消息系统     | 核心子系统 1                                | `src/platform/core/message_bus.ts`、`src/platform/runtime/runtime_messaging.ts`、`src/platform/runtime/tool_executor.ts` 的 `send_message`                                                                              | `test/platform/message_bus.test.js`、`test/platform/cross_task_permission.test.js`、`test/platform/message_validator.test.js`                                                         | implemented_unverified | P1     | 消息发送、队列、跨任务控制有代码和测试文件；默认基线未跑全量消息测试，性能指标也未绑定验收。                                                           |
| FR-007 | 工作空间系统 | 核心子系统 8                                | `src/platform/services/workspace/workspace_manager.ts`、`src/platform/services/workspace/command_executor.ts`、`src/platform/runtime/tool_executor.ts` 的 `read_file`、`write_file`、`list_files`、`run_command`        | `test/platform/workspace_manager.test.js`、`test/platform/command_executor.test.js`、`test/platform/runtime_workspace.test.js`                                                        | implemented_unverified | P1     | 文件与命令能力较完整，但沙箱、安全策略和实际任务工作区隔离需要端到端验收。                                                                             |
| FR-008 | 工件存储系统 | 服务子系统 1                                | `src/platform/services/artifact/artifact_store.ts`、`src/platform/services/artifact/artifact_manager.ts`、`src/platform/runtime/tool_executor.ts` 的 `put_artifact`、`get_artifact`、`show_artifacts`                   | `test/platform/artifact_store.test.js`、`test/platform/artifact_manager.test.js`、`test/platform/show_artifacts.test.js`、`test/platform/artifact_binary_routing_integration.test.js` | partial                | P2     | 存储/读取/展示有实现；“只传引用、不传全文”的跨智能体协作口径需要明确验证。                                                                             |
| FR-009 | 提示词系统   | 核心子系统 9                                | `src/platform/prompt_loader.ts`、`src/platform/utils/tool_description_loader.ts`                                                                                                                                        | `test/platform/prompt_loader.test.js`、`test/platform/utils/tool_description_loader.test.js`                                                                                          | partial                | P1     | 动态加载和变量替换有证据；模板创建、保存、版本管理与热加载口径不完整。                                                                                 |
| FR-010 | 配置系统     | 服务子系统 4                                | `src/platform/utils/config/`、`src/platform/utils/config/config_sources.ts`                                                                                                                                             | `test/platform/config_service.test.js`、`test/platform/config_concurrency.test.js`、`test/unit/config/config_manager.test.ts`                                                         | implemented_unverified | P2     | 配置加载/合并有证据；正式 PRD 只有 `AC-010-01`，热加载如需验收应补 PRD。                                                                               |
| FR-011 | 管理界面     | 核心子系统 8 / Web UI                       | `web/modern/src/pages/Tasks.tsx`、`Agents.tsx`、`Messages.tsx`、`Settings.tsx`、`Monitoring.tsx`；`web/modern/src/services/api.ts`                                                                                      | `test/web/agent-list.test.js`、`test/web/message.test.js`、`test/web/app-view-switch.test.js` 等                                                                                      | partial                | P0     | 多个页面仍有 mock/TODO：`Agents.tsx` 使用 `mockAgents`，`Messages.tsx` 回退 `mockMessages`，`Settings.tsx` 保存逻辑 TODO，`Monitoring.tsx` 多处 TODO。 |

## 4. AC 对齐矩阵

| AC        | 验收项           | 状态                   | 优先级 | 当前证据                                                                                                    | 主要缺口                                                      |
| --------- | ---------------- | ---------------------- | ------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| AC-001-01 | 核心原语可用性   | partial                | P1     | `tool_executor.ts` 定义核心工具；`runtime_tools.ts` 做工具组映射；存在 `tool_executor`/`runtime_tools` 测试 | PRD 的原语清单、代码工具名、默认测试入口未完全对齐。          |
| AC-001-02 | 浏览器自动化原语 | implemented_unverified | P2     | `test/modules/chrome.test.js`、`chrome_save_resource.test.js`、`chrome_selector_sanitization.test.js`       | 需要确认实际浏览器模块运行依赖和端到端可用性。                |
| AC-002-01 | 角色创建         | implemented_unverified | P1     | `org_primitives.ts`、`create_role`、`org_primitives.test.js`                                                | 默认测试未跑全量；需补一条从 Root/LLM 到角色创建的验收场景。  |
| AC-002-02 | 角色指标统计     | partial                | P1     | `statistics_monitoring.test.js`、Web Monitoring 页面存在                                                    | 未发现稳定映射到“角色指标”的 API/UI 输出。                    |
| AC-003-01 | 智能体生命周期   | partial                | P1     | `agent_manager.ts`、`agent_manager.test.js`、`agent_termination_integration.test.js`                        | 生命周期状态机与 UI/API 端到端验证不足。                      |
| AC-003-02 | 智能体内存管理   | partial                | P1     | `conversation_manager`、`auto_compression` 相关实现和测试                                                   | “卸载/加载智能体内存”的 PRD 语义与代码模块边界需要澄清。      |
| AC-004-01 | 任务分发         | partial                | P1     | `submitRequirement`、`spawn_agent_with_task`、`task_history_manager.test.js`                                | 自动判断需求并分发给负责人依赖 LLM 行为，缺少可复现验收夹具。 |
| AC-004-02 | 上下文隔离       | implemented_unverified | P1     | `root_context_builder.ts`、`root_context_builder.test.js`、`cross_task_permission.test.js`                  | 当前默认测试未覆盖；需接入回归套件。                          |
| AC-005-01 | 任务状态流转     | partial                | P1     | `task_state_manager.ts`、`task_recovery_test.mjs`、`lifecycle/pause_resume.test.ts`                         | 需要覆盖 PRD 状态全集和异常恢复路径。                         |
| AC-005-02 | 任务委托书       | implemented_unverified | P1     | `task_brief.test.js`、`task_history_manager.test.js`                                                        | 需绑定 Root 委派场景生成委托书。                              |
| AC-006-01 | 异步消息传递     | implemented_unverified | P1     | `message_bus.ts`、`message_bus.test.js`、`runtime_messaging.test.js`                                        | 默认基线未跑全量消息测试；性能目标未验收。                    |
| AC-006-02 | 跨任务通信控制   | implemented_unverified | P1     | `cross_task_permission.test.js`、`message_validator.test.js`                                                | 需补 API/UI 层拒绝路径验证。                                  |
| AC-007-01 | 文件操作         | implemented_unverified | P1     | `workspace_manager.ts`、`read_file`/`write_file`/`list_files`、`workspace_manager.test.js`                  | 需确认任务工作区隔离和越权路径拒绝。                          |
| AC-007-02 | 命令执行         | implemented_unverified | P1     | `command_executor.ts`、`run_command`、`command_executor.test.js`                                            | 需补命令白名单、cwd、超时、输出截断的验收口径。               |
| AC-008-01 | 工件存储         | implemented_unverified | P2     | `artifact_store.ts`、`artifact_manager.ts`、相关测试                                                        | 默认基线未跑；需补 API/UI 端验收。                            |
| AC-008-02 | 工件引用         | partial                | P2     | `show_artifacts`、`artifact_content_router`、二进制路由测试                                                 | 需要明确“引用传递”的数据结构和跨智能体场景。                  |
| AC-009-01 | 模板管理         | partial                | P1     | `prompt_loader.ts`、`prompt_loader.test.js`                                                                 | 加载存在；创建/保存/版本管理证据不足。                        |
| AC-009-02 | 动态加载         | implemented_unverified | P2     | `prompt_loader.test.js`、工具描述加载测试                                                                   | 热加载或运行时刷新边界需确认。                                |
| AC-010-01 | 配置加载         | implemented_unverified | P2     | `config_service.test.js`、`config_concurrency.test.js`、`config_sources.ts`                                 | 默认基线未跑；需补配置优先级和错误配置验收。                  |
| AC-011-01 | 任务管理界面     | partial                | P0     | `web/modern/src/pages/Tasks.tsx`、`task_api_handler.ts`                                                     | UI 与后端能力未完整证明；需补真实 API 流程测试。              |
| AC-011-02 | 智能体管理界面   | partial                | P0     | `web/modern/src/pages/Agents.tsx`、`agent-list.test.js`                                                     | `Agents.tsx` 当前使用 mock 数据，无法满足真实智能体管理验收。 |

## 5. NFR 对齐矩阵

| NFR     | 指标                  | 状态                   | 优先级 | 当前证据                                                                                         | 缺口                                                     |
| ------- | --------------------- | ---------------------- | ------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| NFR-001 | 消息延迟 `<100ms`     | missing                | P0     | `test/bench/message_bench.ts` 存在                                                               | 无当前可复现报告证明达标。                               |
| NFR-002 | 吞吐 `>=100 msg/s`    | implemented_unverified | P0     | `test/performance/`、`test/bench/message_bench.ts`                                               | 性能脚本未纳入本轮基线，缺结果阈值。                     |
| NFR-003 | 并发 `>=50 agents`    | partial                | P0     | `llm_client_concurrency`、`concurrency_controller` 相关测试                                      | 未发现 50 agent 端到端压力验收。                         |
| NFR-004 | 上下文 `<100K tokens` | implemented_unverified | P1     | `auto_compression`、`compress_context`、`get_context_status`                                     | 需补真实 token 统计与超限压缩验收。                      |
| NFR-005 | 可用性 `>=99.5%`      | missing                | P1     | 无可用性报告                                                                                     | 需要定义测量窗口、故障模型和运行监控。                   |
| NFR-006 | 自动恢复              | partial                | P1     | `task_recovery_test.mjs`、`recovery` 单测                                                        | 任务恢复有测试；智能体/消息/工具执行恢复未成体系。       |
| NFR-007 | 数据持久化 `100%`     | partial                | P1     | artifact、storage、conversation、message store 测试                                              | 需要明确哪些运行态必须持久化，并做断电/重启恢复验收。    |
| NFR-008 | RESTful API           | partial                | P1     | `http_server.ts`、`task_api_handler.ts`、`api/documentation.test.ts`                             | 需补 OpenAPI/路由覆盖和前端真实调用验收。                |
| NFR-009 | 插件扩展              | implemented_unverified | P2     | `module_loader.ts`、`module_loader.test.js`                                                      | 默认基线未跑；插件生命周期验收不足。                     |
| NFR-010 | 自定义工具组          | implemented_unverified | P2     | `tool_group_manager.ts`、`tool_group_manager.test.js`                                            | 需补 UI/API 配置入口和运行时权限验收。                   |
| NFR-011 | 通信访问控制          | implemented_unverified | P1     | `cross_task_permission.test.js`、`message_validator.test.js`                                     | 需补跨任务 API/工具调用拒绝路径。                        |
| NFR-012 | JS 沙箱隔离           | partial                | P1     | `javascript_executor.ts`、`browser_javascript_executor.test.js`、`run_javascript_canvas.test.js` | 需补危险 API、文件系统、网络边界的安全验收。             |
| NFR-013 | 加密                  | implemented_unverified | P2     | `test/unit/security/crypto.test.ts`                                                              | 需明确加密对象：配置、存储、传输或密钥。                 |
| NFR-014 | 审计日志              | implemented_unverified | P2     | `test/unit/security/audit*.test.ts`                                                              | 需补关键操作审计字段和查询入口。                         |
| NFR-015 | 核心测试覆盖率 `>80%` | missing                | P0     | `test/coverage-config.md`、`test/reporting/coverage.ts`                                          | 当前没有本轮覆盖率报告；默认 `bun test` 不覆盖大量测试。 |

## 6. 早期 PRD 约束对齐

`requirements/agent_society_prd_v0.1.txt`
对产品方向提供了更强的约束，这些约束应进入后续 PRD 修订或验收补充。

| 约束                                                      | 当前判断               | 优先级 | 说明                                                                              |
| --------------------------------------------------------- | ---------------------- | ------ | --------------------------------------------------------------------------------- |
| 系统只提供能力，不预设组织社会规则                        | partial                | P1     | 代码提供工具能力，但提示词和 Root 策略是否引入固定组织模式需要专项审计。          |
| 不预设角色，角色由运行时创建                              | implemented_unverified | P1     | `create_role` 和角色持久化存在；需补 Root 端到端验收。                            |
| Root ID 固定为 `root`，用户端点固定为 `user`              | implemented_unverified | P1     | `AgentSociety` 注册 Root/User 入口；需补外部 API 不可篡改验收。                   |
| Root 不应持久化到 `org.json`                              | ambiguous              | P1     | 需要确认当前存储格式和 Root 注册策略。                                            |
| `spawn_agent` 的 parentAgentId 自动填充，显式不一致则失败 | partial                | P1     | `spawn_agent_with_task` 有上下文继承逻辑，但名称和校验口径与早期 PRD 不完全一致。 |
| 智能体只能基于自己创建的子角色生成子智能体                | ambiguous              | P1     | 未在本轮检索中找到明确的角色归属权限验收。                                        |
| Root 每个 taskId 只创建 1 个直接子智能体并复用            | partial                | P1     | `spawn_agent_with_task` 有复用日志和实现迹象；需补稳定测试。                      |
| 长期自主运行不属于 V1                                     | out_of_scope_v1        | P3     | 可作为后续路线，不纳入当前差距清单。                                              |

## 7. 可执行差距清单

建议按下面顺序补齐。编号已经按依赖关系重排：前面的 GAP 是后续 GAP 的验收基础或口径基础，后续执行时可以从
`GAP-001` 开始逐项推进。

| 编号    | 优先级 | 类型         | 工作项                                                                    | 关联需求                     | 完成标准                                                             |
| ------- | ------ | ------------ | ------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------- |
| GAP-001 | P0     | 测试基线     | 建立 PRD 验收测试入口，至少覆盖 FR-001 到 FR-011 的核心路径               | 全部 FR/AC                   | `npm run test:prd` 或等价脚本可一键运行，并输出通过/失败清单。       |
| GAP-002 | P0     | 覆盖率       | 产出核心覆盖率报告并设定阈值                                              | NFR-015                      | 覆盖率报告显示核心模块是否达到 `>80%`，未达标列出缺口模块。          |
| GAP-003 | P1     | Root 验收    | 建立“用户需求 -> Root -> 角色/负责人 -> 子智能体 -> 结果”的端到端测试夹具 | FR-004、AC-004-01、AC-005-02 | 可用 mock LLM 或固定工具调用序列稳定复现。                           |
| GAP-004 | P1     | 组织权限     | 明确并测试 parentAgentId、角色归属、跨任务通信、Root 复用规则             | 早期 PRD、FR-001/002/003/006 | 越权路径返回明确错误，日志和测试覆盖。                               |
| GAP-005 | P1     | 任务状态     | 对齐任务状态枚举、状态流转图、恢复策略                                    | FR-005、AC-005-01、NFR-006   | 文档、代码枚举、API、测试使用同一状态集合。                          |
| GAP-006 | P0     | 管理界面     | 去除任务/智能体核心页面 mock 依赖，接入真实 API 或明确空状态              | FR-011、AC-011-01、AC-011-02 | `Agents`、`Tasks` 页面可展示真实运行态；测试覆盖加载、空态、失败态。 |
| GAP-007 | P1     | 工作空间安全 | 补任务工作区隔离、路径穿越、命令超时/白名单验收                           | FR-007、NFR-012              | 文件/命令越权场景有失败测试。                                        |
| GAP-008 | P2     | 工件引用     | 明确 artifact reference 数据结构和跨智能体传递方式                        | FR-008、AC-008-02            | 端到端测试证明传引用不传全文。                                       |
| GAP-009 | P1     | 提示词系统   | 明确模板创建、保存、版本、动态加载边界                                    | FR-009、AC-009-01/02         | PRD/架构/代码 API 一致，并有单测。                                   |
| GAP-010 | P2     | 配置系统     | 决定是否把热加载加入 PRD                                                  | FR-010                       | 如果纳入，补 AC；如果不纳入，从计划中移除。                          |
| GAP-011 | P2     | 安全审计     | 明确加密对象和审计字段                                                    | NFR-013/014                  | 安全测试覆盖密钥、敏感配置、关键操作审计记录。                       |
| GAP-012 | P0     | 性能验收     | 补消息延迟、吞吐、50 agent 并发的可复现基准                               | NFR-001/002/003              | 生成固定格式性能报告，失败时 CI 或本地校验可返回非 0。               |

## 8. 下一步建议

下一步不要直接做功能扩展，建议先执行
`GAP-001`：建立 PRD 验收测试入口和最小验收清单。原因是当前项目已有很多实现与测试文件，如果没有一个稳定的 PRD 验收入口，后续每补一个功能都很难判断是否真的让 PRD 更接近完成。

建议下一份计划文档：

- 文件：`docs/features/2026-07-03-prd-acceptance-test-baseline-plan.md`
- 目标：建立 PRD 验收测试基线，不修改业务逻辑，先把现有测试分组、脚本化、报告化。
- 输出：测试脚本、验收清单、初始运行报告。
