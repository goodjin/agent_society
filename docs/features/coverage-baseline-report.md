# GAP-002 覆盖率基线报告

## 目标

为 `NFR-015` 的核心测试覆盖率 `>80%`
建立可执行口径。本 GAP 只建立口径、报告和失败原因记录，不把当前低覆盖率直接变成阻塞后续 GAP 的硬门禁。

## 运行入口

```bash
npm run test:coverage
npm run test:coverage:report
npm run test:coverage:check
```

- `test:coverage`：保持原有行为，运行 Bun 覆盖率测试。
- `test:coverage:report`：新增非阻塞基线入口。先尝试生成 LCOV，再以
  `--mode=report`
  输出 PRD 核心模块报告。LCOV 缺失、核心路径 missing 或核心模块未超过阈值时退出码仍为 0，供后续 GAP 继续推进。
- `test:coverage:check`：保持硬检查入口。以 `--mode=enforce`
  执行，LCOV 缺失或 PRD 核心路径 missing、核心模块未超过阈值时退出码为 1。

## 覆盖率口径

阈值配置位于 `scripts/coverage-baseline.js`：

- `PRD_CORE_COVERAGE_THRESHOLD = 80`
- 加权覆盖率 = 行覆盖率 `50%` + 函数覆盖率 `30%` + 分支覆盖率 `20%`
- 单文件核心路径必须逐项出现在 LCOV
  records 中；目录核心路径至少需要一个 LCOV 文件匹配。
- 每个 PRD 核心模块都必须有 LCOV 数据且超过阈值，整体核心覆盖率也必须超过阈值，
  `enforce` 模式才通过。

## PRD 核心模块清单

| 模块                  | 路径                                                                                                                                                                                                                                                | PRD 映射                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `core-org-primitives` | `src/platform/core/org_primitives.ts`, `src/platform/core/context_primitives.ts`                                                                                                                                                                    | `FR-001`, `FR-002`, `AC-001-01`, `AC-002-01`, `AC-002-02`              |
| `agent-runtime`       | `src/agents/`, `src/platform/runtime/agent_manager.ts`, `src/platform/runtime/root_context_builder.ts`, `src/platform/runtime/runtime_state.ts`, `src/platform/runtime/runtime_lifecycle.ts`                                                        | `FR-003`, `FR-004`, `AC-003-01`, `AC-003-02`, `AC-004-01`, `AC-004-02` |
| `task-state`          | `src/platform/runtime/task_history_manager.ts`, `src/platform/runtime/state_machine.ts`, `src/platform/runtime/state_persistence.ts`, `src/platform/routes/task_api_handler.ts`                                                                     | `FR-005`, `AC-005-01`, `AC-005-02`                                     |
| `message-system`      | `src/platform/core/message_bus.ts`, `src/platform/runtime/runtime_messaging.ts`, `src/platform/runtime/message_processor.ts`, `src/platform/services/message/`, `src/platform/utils/message/`                                                       | `FR-006`, `AC-006-01`, `AC-006-02`                                     |
| `workspace-security`  | `src/platform/services/workspace/`, `src/platform/runtime/runtime_tools.ts`                                                                                                                                                                         | `FR-007`, `AC-007-01`, `AC-007-02`, `NFR-012`                          |
| `artifact-reference`  | `src/platform/services/artifact/`, `src/store/artifactStore.ts`                                                                                                                                                                                     | `FR-008`, `AC-008-01`, `AC-008-02`                                     |
| `prompt-config`       | `src/platform/prompt_loader.ts`, `src/platform/utils/tool_description_loader.ts`, `src/platform/core/config_manager.ts`, `src/platform/config/`, `src/platform/utils/config/`                                                                       | `FR-009`, `FR-010`, `AC-009-01`, `AC-009-02`, `AC-010-01`              |
| `management-ui`       | `web/modern/src/pages/Tasks.tsx`, `web/modern/src/pages/Agents.tsx`, `web/modern/src/services/api.ts`, `src/frontend/services/agentService.ts`, `src/frontend/services/taskService.ts`, `src/frontend/types/agent.ts`, `src/frontend/types/task.ts` | `FR-011`, `AC-011-01`, `AC-011-02`                                     |

## 当前验证结果

执行时间：2026-07-03。

```bash
npm run test:coverage
# exited 0
# Bun 运行了当前默认覆盖率测试，输出显示 5 个工具参数验证测试通过。
```

```bash
npm run test:coverage:report
# exited 0
# Bun 测试通过；未生成 coverage/lcov.info。
# report 模式输出 PRD 核心模块 no-data 基线，不阻塞。
```

```bash
npm run test:coverage:check
# exited 1
# Bun 测试通过；硬检查失败原因：
# LCOV 文件不存在: /Users/jin/gitee/agent_society/coverage/lcov.info
```

```bash
npm run type-check
# exited 0
```

## NFR-015 当前状态

`NFR-015` 当前状态：未达标，且全量覆盖率入口没有产生可用于核心模块统计的
`coverage/lcov.info`。

本次 GAP 不伪造达标值。报告模式给出的当前核心模块状态为：

- PRD 核心模块覆盖率：`0 / 0`，加权覆盖率 `0.00%`
- 所有核心模块状态：`missing-path` / `no-data`
- 硬阈值门禁：保留在 `test:coverage:check`，但当前不建议作为后续 GAP 的阻塞条件

## 缺口模块

当前缺口不是单一模块低覆盖，而是核心模块没有进入 LCOV 可统计范围：

- `core-org-primitives`
- `agent-runtime`
- `task-state`
- `message-system`
- `workspace-security`
- `artifact-reference`
- `prompt-config`
- `management-ui`

后续 GAP 可以在补测对应 FR/AC 时逐步让这些模块进入 LCOV，再启用
`test:coverage:check` 的硬门禁。

## 下一步

- GAP-003 及后续专项补测应优先把目标模块纳入可重复测试入口。
- 当 `test:coverage:report` 中核心模块不再是 `no-data` 后，逐步比较各模块距离
  `80%` 的差距。
- 等核心模块覆盖率稳定超过阈值后，再把 `test:coverage:check` 纳入必过门禁。
