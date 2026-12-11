# GAP-004 组织权限规则结果

## 结论

已补充 PRD 入口验收测试
`test/prd/org_permission_acceptance.test.ts`，覆盖早期 PRD 组织硬约束中的可验证路径：

| 约束                                                  | 结果 | 证据                                                                                                                        |
| ----------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------- |
| `parentAgentId` 由系统按调用者自动填充                | pass | `spawnAgentAs(parent.id, { roleId })` 创建的子智能体元数据 `parentAgentId` 等于调用者                                       |
| 显式传入不一致 `parentAgentId` 失败                   | pass | `spawnAgentAs(parent.id, { parentAgentId: 'root' })` 抛出 `invalid_parentAgentId`                                           |
| 非 root 智能体只能基于自己创建/拥有的角色生成子智能体 | pass | 使用他人 `createdBy` 角色调用 `spawn_agent_with_task` 返回 `role_ownership_denied`，包含 `roleId`、`createdBy`、`creatorId` |
| 不同 `taskId` 智能体默认不能通信                      | pass | `send_message` 返回 `cross_task_communication_denied`，包含 sender/recipient taskId 和申请权限 hint                         |
| 跨任务审批/授权后允许通信                             | pass | `request_cross_task_permission` + `approve_cross_task_permission` 后 `send_message` 返回 `messageId`                        |
| 同一 `taskId` 智能体允许通信                          | pass | 同任务父子智能体 `send_message` 返回 `messageId`                                                                            |
| Root 同一 `taskId` 和角色直接子智能体复用             | pass | 第二次 `spawn_agent_with_task` 返回同一 `id` 且 `reused: true`                                                              |

## 角色归属口径

`spawn_agent_with_task`
已在创建前强制校验角色归属：root 可使用/复用任意角色；非 root 调用者使用带
`createdBy` 的角色时，`createdBy` 必须等于调用者 ID，否则返回
`role_ownership_denied`。无 `createdBy` 的历史角色按兼容口径允许使用。

manifest 将直接通过的 `AC-002-01`、`AC-006-02` 标为
`pass`，并记录早期 PRD 组织权限硬约束已覆盖。`AC-004-02`
属于 Root 上下文隔离，要求验证 Root 只包含任务级元信息、不包含具体业务上下文；GAP-004 的跨任务通信控制不等同于该项，因此
`AC-004-02` 和 `FR-004` 保持 `pending`。`FR-002` 保持
`pending`，原因是角色指标统计仍缺少稳定 API/UI 输出验收。

## 修改范围

- 新增 `test/prd/org_permission_acceptance.test.ts`
- 最小修改 `src/platform/runtime/tool_executor.ts`
- 更新 `test/prd/prd_acceptance_manifest.ts`
- 更新 `test/prd/README.md`
- 更新 `.claude/orchestration/prd-gap-execution/features.json`

业务代码修改原因：T-03 和验收标准要求角色归属越权路径明确失败，现有实现缺少该强制校验。

## 验证

- `bun test test/prd/org_permission_acceptance.test.ts`：通过，4 tests / 35
  expects
- `bun test test/prd/root_e2e_acceptance.test.ts`：通过，1 test / 17 expects
- `bun test test/platform/tool_executor.test.js`：未启动测试，阻塞于既有模块解析错误
  `Cannot find module '../services/llm/dot_llm_config.js' from 'src/platform/core/runtime.ts'`
- `bun test test/platform/cross_task_permission.test.js`：通过，9 tests / 24
  expects
- `npm run test:prd`：通过，10 tests / 181 expects
- `npm run type-check`：通过
