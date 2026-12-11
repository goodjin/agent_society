# PRD GAP 执行编排总览

## 目标

基于 `docs/features/2026-07-03-prd-alignment-audit-report.md` 第 7 节，将
`GAP-001` 到 `GAP-012`
转换为可执行编排计划。本轮只建立计划和 mission 状态，不实现业务代码。

## 输入源

- `docs/features/2026-07-03-prd-alignment-audit-report.md`
- `docs/prd/AGENT_SOCIETY_PRD.md`
- `requirements/agent_society_prd_v0.1.txt`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/DETAILED_DESIGN.md`

## Mission

- mission_id: `prd-gap-execution`
- 最终状态: `completed`（12/12
  GAP 完成，coverage、implementation、test、review、archive 门禁均通过）
- 运行状态: 已于 2026-08-24 完成收尾并清理
  `.claude/orchestration/prd-gap-execution/`
- 目标: 按依赖顺序执行 PRD 对齐审计报告中的 12 个 GAP。

## 依赖图

```mermaid
flowchart TD
  G1["GAP-001 PRD 验收测试基线"] --> G2["GAP-002 覆盖率基线"]
  G2 --> G3["GAP-003 Root 端到端验收"]
  G3 --> G4["GAP-004 组织权限规则"]
  G4 --> G5["GAP-005 任务状态对齐"]
  G5 --> G6["GAP-006 管理界面真实数据"]
  G6 --> G7["GAP-007 工作空间安全"]
  G7 --> G8["GAP-008 工件引用合同"]
  G8 --> G9["GAP-009 提示词系统边界"]
  G9 --> G10["GAP-010 配置系统范围"]
  G10 --> G11["GAP-011 安全审计合同"]
  G11 --> G12["GAP-012 性能验收"]
```

## 执行原则

- `GAP-001` 是根依赖，先建立 PRD 验收入口。
- `GAP-012` 放在最后，因为性能数据依赖核心路径、测试口径和状态语义稳定。
- 每个 GAP 的 feature 由一个计划文档承载，计划内部可拆 `T-01`、`T-02`
  等原子任务。
- 每个 GAP 完成后都应运行该 GAP 计划里的验证命令，并更新 `features.json` 的
  `status`、`test_status`、`audit_status`。
- 涉及代码实现的 GAP，完成后需要进入测试审计和代码审查门控。

## Feature 清单

| 顺序 | Feature ID                             | 计划文档                                                  | 前置    |
| ---- | -------------------------------------- | --------------------------------------------------------- | ------- |
| 1    | `gap-001-prd-acceptance-test-baseline` | `2026-07-03-gap-001-prd-acceptance-test-baseline-plan.md` | 无      |
| 2    | `gap-002-coverage-baseline`            | `2026-07-03-gap-002-coverage-baseline-plan.md`            | GAP-001 |
| 3    | `gap-003-root-e2e-acceptance`          | `2026-07-03-gap-003-root-e2e-acceptance-plan.md`          | GAP-002 |
| 4    | `gap-004-org-permission-rules`         | `2026-07-03-gap-004-org-permission-rules-plan.md`         | GAP-003 |
| 5    | `gap-005-task-state-alignment`         | `2026-07-03-gap-005-task-state-alignment-plan.md`         | GAP-004 |
| 6    | `gap-006-management-ui-real-data`      | `2026-07-03-gap-006-management-ui-real-data-plan.md`      | GAP-005 |
| 7    | `gap-007-workspace-security`           | `2026-07-03-gap-007-workspace-security-plan.md`           | GAP-006 |
| 8    | `gap-008-artifact-reference-contract`  | `2026-07-03-gap-008-artifact-reference-contract-plan.md`  | GAP-007 |
| 9    | `gap-009-prompt-system-boundary`       | `2026-07-03-gap-009-prompt-system-boundary-plan.md`       | GAP-008 |
| 10   | `gap-010-config-system-scope`          | `2026-07-03-gap-010-config-system-scope-plan.md`          | GAP-009 |
| 11   | `gap-011-security-audit-contract`      | `2026-07-03-gap-011-security-audit-contract-plan.md`      | GAP-010 |
| 12   | `gap-012-performance-acceptance`       | `2026-07-03-gap-012-performance-acceptance-plan.md`       | GAP-011 |

## 验证

本计划生成阶段只做轻量检查：

- `node -e "JSON.parse(...)"` 校验 `state.json` 和 `features.json`。
- `rg` 检查 12 个 GAP 计划文档都存在并包含任务、验收、验证、风险章节。
- 不运行全量实现测试，不修改业务代码。
