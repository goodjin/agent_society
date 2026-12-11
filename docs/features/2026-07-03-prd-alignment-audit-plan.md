# PRD Alignment Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `alignment-work` for the
> audit rules and use `superpowers:executing-plans` to execute this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a PRD-to-code/test gap report that maps every PRD FR/AC to
architecture, implementation evidence, test evidence, and remaining executable
work.

**Architecture:** This is a documentation and evidence audit only. The audit
treats the PRD as the source of truth, checks architecture/code/tests as
evidence, and outputs a traceability matrix plus prioritized implementation
backlog.

**Tech Stack:** Markdown, `rg`, Git, TypeScript source inspection, existing
Bun/npm verification commands.

---

## Context

The user direction is:

```text
先完成 PRD 的需求，先不做其他优化。
```

Therefore, this audit must answer:

1. Which PRD requirements are already implemented?
2. Which are partially implemented?
3. Which have code but no tests?
4. Which have tests but unclear implementation coverage?
5. Which are missing or out of current scope?
6. What is the smallest executable backlog to make V1.0 align with PRD?

## Source Documents

Primary source of truth:

- `docs/prd/AGENT_SOCIETY_PRD.md`

Supporting context:

- `requirements/agent_society_prd_v0.1.txt`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/DETAILED_DESIGN.md`
- `README.md`
- `docs/features/2026-07-03-project-improvement-baseline.md`
- `docs/features/2026-07-03-engineering-baseline-result.md`
- `docs/features/2026-07-03-lint-baseline-result.md`

Implementation evidence roots:

- `src/platform/core/`
- `src/platform/runtime/`
- `src/platform/services/`
- `src/platform/routes/`
- `src/agents/`
- `web/modern/src/`
- `config/`

Test evidence roots:

- `test/platform/`
- `test/integration/`
- `test/api/`
- `test/modules/`
- `test/web/`
- `test/unit/`
- `test/*.test.js`
- `test/*.mjs`

## Deliverables

Create:

- `docs/features/2026-07-03-prd-alignment-audit-report.md`
  - Human-readable report with requirement matrix, gap analysis, evidence, and
    backlog.

Optional only if it helps during execution:

- `/tmp/agent-society-prd-requirements.tsv`
  - Temporary extraction table for sorting and counting.

Do not create:

- New source code.
- New tests.
- New architecture decisions.
- New feature implementation tasks outside the audit report.

## Requirement Status Definitions

Use these exact statuses in the audit report:

| Status                   | Meaning                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `verified`               | Code and test/runtime evidence both support the requirement.                  |
| `implemented_unverified` | Code exists, but test or runtime evidence is missing or weak.                 |
| `partial`                | Some implementation exists, but it does not cover the whole PRD requirement.  |
| `missing`                | No credible implementation evidence found.                                    |
| `out_of_scope_v1`        | PRD explicitly places it outside V1.0.                                        |
| `ambiguous`              | PRD, architecture, or code disagree enough that a product decision is needed. |

Use these exact severity levels for gaps:

| Severity | Meaning                                              |
| -------- | ---------------------------------------------------- |
| `P0`     | Blocks core PRD mission or core execution loop.      |
| `P1`     | Blocks V1.0 acceptance for a required module.        |
| `P2`     | Important quality, observability, UI, or test gap.   |
| `P3`     | Documentation mismatch, cleanup, or future-proofing. |

## Audit Matrix Columns

Every requirement row in the audit report must use this table shape:

```markdown
| ID  | Requirement | PRD Location | Architecture Evidence | Code Evidence | Test Evidence | Status | Gap | Next Action |
| --- | ----------- | ------------ | --------------------- | ------------- | ------------- | ------ | --- | ----------- |
```

Evidence rules:

- `PRD Location` must include a file path and a section or line reference where
  possible.
- `Architecture Evidence` must cite architecture file paths and sections when
  present.
- `Code Evidence` must cite concrete files and functions/classes when present.
- `Test Evidence` must cite concrete test files and test names when present.
- `Gap` must say `none` when status is `verified`; otherwise it must explain the
  missing part.
- `Next Action` must be executable, scoped, and tied to one requirement.

## PRD Requirement Inventory

The audit must include all of the following PRD items.

### Functional Requirements

| ID       | Requirement                                           |
| -------- | ----------------------------------------------------- |
| `FR-001` | 组织原语系统：18 个核心原语 + 浏览器/多模态扩展原语。 |
| `FR-002` | 角色系统：角色定义、能力配置、指标统计。              |
| `FR-003` | 智能体系统：生命周期、内存管理、状态管理。            |
| `FR-004` | Root 智能体：任务分发、协调机制、上下文隔离。         |
| `FR-005` | 任务系统：任务状态管理、任务委托书。                  |
| `FR-006` | 消息系统：异步通信、消息队列、跨任务通信控制。        |
| `FR-007` | 工作空间系统：文件操作、命令执行、沙箱隔离。          |
| `FR-008` | 工件存储系统：工件存储、引用传递。                    |
| `FR-009` | 提示词系统：模板管理、版本控制、动态加载。            |
| `FR-010` | 配置系统：多配置文件管理、本地覆盖。                  |
| `FR-011` | 管理界面：Web UI 可视化管理系统。                     |

### Acceptance Criteria

| ID          | Requirement                                                                |
| ----------- | -------------------------------------------------------------------------- |
| `AC-001-01` | 核心原语可用：createRole、spawnAgent、sendMessage 等可执行并返回预期结果。 |
| `AC-001-02` | 浏览器自动化原语可用：配置 chrome 工具组后能控制浏览器执行操作。           |
| `AC-002-01` | 角色创建：角色应持久化存储并包含指定属性和能力。                           |
| `AC-002-02` | 角色指标统计：角色指标应返回创建数、活跃数、完成数、成功率。               |
| `AC-003-01` | 智能体生命周期：spawnAgent 后智能体进入 idle 状态并持久化。                |
| `AC-003-02` | 智能体内存管理：任务分配时加载到内存，完成后可卸载释放内存。               |
| `AC-004-01` | Root 任务分发：用户提交新需求后创建或找到任务负责人并传递委托书。          |
| `AC-004-02` | Root 上下文隔离：Root 只包含任务级元信息，不包含具体业务上下文。           |
| `AC-005-01` | 任务状态流转：pending -> running -> completed/failed 等状态正确。          |
| `AC-005-02` | 任务委托书：包含目标、约束、输入输出规范、完成标准。                       |
| `AC-006-01` | 异步消息传递：发送消息进入目标队列，发送方不阻塞等待。                     |
| `AC-006-02` | 跨任务通信控制：不同 taskId 智能体之间通信应被拒绝。                       |
| `AC-007-01` | 工作空间文件操作：同任务智能体可读写任务工作空间文件。                     |
| `AC-007-02` | 工作空间命令执行：命令在工作空间目录下执行。                               |
| `AC-008-01` | 工件存储：写入工件后持久化并返回引用 ID。                                  |
| `AC-008-02` | 工件引用：通过工件引用可读取工件内容。                                     |
| `AC-009-01` | 提示词加载：系统启动时加载提示词模板。                                     |
| `AC-009-02` | 提示词变量替换：模板变量可在运行时正确替换。                               |
| `AC-010-01` | 配置加载：系统加载主配置和本地覆盖配置。                                   |
| `AC-011-01` | 管理界面访问：用户可通过 Web UI 查看任务、智能体、角色、工件等信息。       |
| `AC-011-02` | 管理界面操作：用户可执行 PRD 声明的管理操作。                              |

Execution note: the formal PRD only contains 21 AC rows. `FR-010` has
`AC-010-01` only; config hot reload should be treated as a potential FR-010 gap
or PRD amendment, not as `AC-010-02`.

If the PRD contains additional AC rows after the currently reviewed section, add
them to the report during execution and mark the source location.

### Quality And Non-Functional Requirements

| ID        | Requirement                      |
| --------- | -------------------------------- |
| `NFR-001` | 消息处理延迟 < 100ms。           |
| `NFR-002` | 消息吞吐量 ≥ 100 msg/s。         |
| `NFR-003` | 智能体并发数 ≥ 50。              |
| `NFR-004` | 单个智能体上下文 < 100K tokens。 |
| `NFR-005` | 系统可用性 ≥ 99.5%。             |
| `NFR-006` | 智能体故障后可自动恢复。         |
| `NFR-007` | 所有状态变更 100% 持久化。       |
| `NFR-008` | RESTful API 设计。               |
| `NFR-009` | 支持插件方式扩展系统能力。       |
| `NFR-010` | 支持自定义工具组。               |
| `NFR-011` | 智能体间通信权限控制。           |
| `NFR-012` | JavaScript 代码沙箱隔离。        |
| `NFR-013` | 敏感数据加密存储。               |
| `NFR-014` | 操作审计和日志记录。             |
| `NFR-015` | 核心模块单元测试覆盖率 > 80%。   |

## Task 1: Extract PRD Requirement Checklist

**Files:**

- Read: `docs/prd/AGENT_SOCIETY_PRD.md`
- Read: `requirements/agent_society_prd_v0.1.txt`
- Create: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Read PRD sections 1-4**

Run:

```bash
sed -n '1,520p' docs/prd/AGENT_SOCIETY_PRD.md
```

Expected:

```text
Output includes background, goals, scope, users, scenarios, and FR-001 through FR-011.
```

- [ ] **Step 2: Read PRD sections 5-9**

Run:

```bash
sed -n '520,1180p' docs/prd/AGENT_SOCIETY_PRD.md
```

Expected:

```text
Output includes UI, data model, NFRs, technical constraints, and acceptance criteria.
```

- [ ] **Step 3: Read early PRD for principle-level constraints**

Run:

```bash
sed -n '1,180p' requirements/agent_society_prd_v0.1.txt
```

Expected:

```text
Output includes system-minimalism, self-organization, one-task-object binding, artifact-first collaboration, and hard constraints.
```

- [ ] **Step 4: Create report header and requirement inventory**

Create `docs/features/2026-07-03-prd-alignment-audit-report.md` with:

```markdown
# PRD Alignment Audit Report

日期：2026-07-03

## Scope

This audit maps PRD requirements to architecture, implementation, and test
evidence. It does not implement missing requirements.

## Source Documents

- `docs/prd/AGENT_SOCIETY_PRD.md`
- `requirements/agent_society_prd_v0.1.txt`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/DETAILED_DESIGN.md`

## Status Legend

| Status                   | Meaning                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `verified`               | Code and test/runtime evidence both support the requirement.                  |
| `implemented_unverified` | Code exists, but test or runtime evidence is missing or weak.                 |
| `partial`                | Some implementation exists, but it does not cover the whole PRD requirement.  |
| `missing`                | No credible implementation evidence found.                                    |
| `out_of_scope_v1`        | PRD explicitly places it outside V1.0.                                        |
| `ambiguous`              | PRD, architecture, or code disagree enough that a product decision is needed. |
```

## Task 2: Map PRD To Architecture

**Files:**

- Read: `docs/architecture/SYSTEM_ARCHITECTURE.md`
- Read: `docs/architecture/DETAILED_DESIGN.md`
- Modify: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Extract architecture FR mapping**

Run:

```bash
sed -n '1,260p' docs/architecture/DETAILED_DESIGN.md
```

Expected:

```text
Output includes the PRD 功能需求对照表 and subsystem sections.
```

- [ ] **Step 2: Search architecture for each FR**

Run:

```bash
for id in FR-001 FR-002 FR-003 FR-004 FR-005 FR-006 FR-007 FR-008 FR-009 FR-010 FR-011; do
  echo "===== $id ====="
  rg -n "$id|${id#FR-}" docs/architecture docs/prd
done
```

Expected:

```text
Each FR prints one or more architecture references, or prints no match for gaps.
```

- [ ] **Step 3: Add architecture coverage section**

Append this section to the audit report:

```markdown
## Architecture Coverage

| PRD ID | Architecture Evidence | Status | Notes |
| ------ | --------------------- | ------ | ----- |
```

Fill one row per `FR-*`. Use:

- `covered` when architecture has a direct subsystem mapping.
- `partial` when architecture mentions the topic but lacks concrete design.
- `missing` when no architecture evidence is found.

## Task 3: Map Functional Requirements To Code Evidence

**Files:**

- Read: `src/platform/core/`
- Read: `src/platform/runtime/`
- Read: `src/platform/services/`
- Read: `src/platform/routes/`
- Read: `src/agents/`
- Read: `web/modern/src/`
- Modify: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Search core requirement symbols**

Run:

```bash
rg -n "createRole|create_role|spawnAgent|spawn_agent|sendMessage|send_message|putArtifact|put_artifact|getArtifact|get_artifact|readFile|read_file|writeFile|write_file|listFiles|list_files|runCommand|run_command|runJavascript|run_javascript|getContextStatus|get_context_status|compressContext|compress_context|httpRequest|http_request|schedule_task|scheduleDelayedTask|queryAgentStatus|query_agent_status" src config test
```

Expected:

```text
Output shows implementation and tests for organization primitives and tool definitions.
```

- [ ] **Step 2: Search core classes and services**

Run:

```bash
rg -n "class AgentSociety|class Runtime|class MessageBus|class OrgPrimitives|class Artifact|class Workspace|class Config|class Prompt|class HTTPServer|TaskStateManager|ConversationManager|ToolGroupManager|ModelSelector|LlmServiceRegistry" src test
```

Expected:

```text
Output shows source files and test files for key PRD subsystems.
```

- [ ] **Step 3: Search Web UI pages and API routes**

Run:

```bash
rg -n "Tasks|Agents|Artifacts|Messages|Settings|Monitoring|Dashboard|/api/tasks|/api/agents|/api/artifacts|/api/roles|/api/config|/api/messages|/api/org" web/modern/src src/platform/services/http src/platform/routes
```

Expected:

```text
Output shows UI pages and backend routes for management interface coverage.
```

- [ ] **Step 4: Add functional traceability matrix**

Append this section to the audit report:

```markdown
## Functional Requirement Traceability

| ID  | Requirement | PRD Location | Architecture Evidence | Code Evidence | Test Evidence | Status | Gap | Next Action |
| --- | ----------- | ------------ | --------------------- | ------------- | ------------- | ------ | --- | ----------- |
```

Add one row for each `FR-001` through `FR-011`.

Status rules:

- Use `verified` only when code and test evidence both exist.
- Use `implemented_unverified` when code exists but test evidence is absent or
  weak.
- Use `partial` when code evidence covers only part of the PRD.
- Use `missing` when no implementation evidence exists.

## Task 4: Map Acceptance Criteria To Code And Tests

**Files:**

- Read: `docs/prd/AGENT_SOCIETY_PRD.md`
- Read: `test/`
- Read: `src/`
- Modify: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Search for acceptance-test candidates by subsystem**

Run:

```bash
rg -n "createRole|create_role|spawnAgent|spawn_agent|sendMessage|send_message|workspace|artifact|prompt|config|root|taskId|cross.*task|permission|queue|status|completed|failed|browser|chrome" test src
```

Expected:

```text
Output shows candidate tests and source evidence for AC mapping.
```

- [ ] **Step 2: Add AC traceability matrix**

Append this section to the audit report:

```markdown
## Acceptance Criteria Traceability

| ID  | Requirement | PRD Location | Code Evidence | Test Evidence | Status | Gap | Next Action |
| --- | ----------- | ------------ | ------------- | ------------- | ------ | --- | ----------- |
```

Add one row for every `AC-*` listed in this plan and every additional AC found
in PRD section 9.

- [ ] **Step 3: Flag ACs that require runtime evidence**

For AC rows involving user-visible or runtime behavior, add a note in `Gap` if
evidence is only unit-level.

Runtime-evidence ACs include:

- `AC-004-01`
- `AC-004-02`
- `AC-006-01`
- `AC-006-02`
- `AC-007-02`
- `AC-011-01`
- `AC-011-02`

## Task 5: Map Non-Functional Requirements

**Files:**

- Read: `docs/prd/AGENT_SOCIETY_PRD.md`
- Read: `test/performance/`
- Read: `test/bench/`
- Read: `src/platform/services/monitoring/`
- Read: `src/platform/services/security/`
- Modify: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Search performance, monitoring, security, and coverage
      evidence**

Run:

```bash
rg -n "100 msg|throughput|benchmark|latency|concurrency|50|coverage|audit|encrypt|rbac|permission|sandbox|monitor|availability|recovery|persist" src test docs scripts package.json
```

Expected:

```text
Output shows performance tests, monitoring services, security modules, and coverage scripts if present.
```

- [ ] **Step 2: Add NFR matrix**

Append this section to the audit report:

```markdown
## Non-Functional Requirement Traceability

| ID  | Requirement | PRD Location | Evidence | Status | Gap | Next Action |
| --- | ----------- | ------------ | -------- | ------ | --- | ----------- |
```

Add rows for `NFR-001` through `NFR-015`.

Status guidance:

- Performance targets require actual benchmark or load-test evidence, not just
  code.
- Coverage target requires a current coverage report or runnable coverage
  command.
- Security targets require both implementation and tests or clear config
  evidence.

## Task 6: Identify Out-Of-Scope And Ambiguous Items

**Files:**

- Read: `docs/prd/AGENT_SOCIETY_PRD.md`
- Read: `requirements/agent_society_prd_v0.1.txt`
- Modify: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Extract explicit out-of-scope V1 items**

Run:

```bash
rg -n "不在本期范围|未来规划|V2.0|V3.0|后续规划|待定|不包含" docs/prd/AGENT_SOCIETY_PRD.md requirements/agent_society_prd_v0.1.txt
```

Expected:

```text
Output lists distributed deployment, commercial licensing, multi-tenancy, agent marketplace, mobile app, and long-term autonomous operation items.
```

- [ ] **Step 2: Add out-of-scope section**

Append:

```markdown
## Explicitly Out Of Scope For V1

| Item | Source | Notes |
| ---- | ------ | ----- |
```

Add rows for:

- 分布式部署
- 商业授权机制
- 多租户支持
- 智能体市场
- 移动端 App
- 长期无监督自治
- 完全自治的自我治理/自我监控/自我修复

- [ ] **Step 3: Add ambiguity section**

Append:

```markdown
## Ambiguities And Product Decisions Needed

| ID  | Ambiguity | Source | Why It Matters | Decision Needed |
| --- | --------- | ------ | -------------- | --------------- |
```

Check at least these ambiguity candidates:

- PRD says V1.0 modules are `已实现`, but current audit may find missing tests
  or partial implementation.
- Formal PRD says Root can identify task type and create/find task负责人; early
  PRD says Root should create exactly one direct child per task and not do
  business work.
- Formal PRD includes UI operations such as pause/resume/cancel/retry; code may
  expose only read views for some parts.
- Formal PRD names `spawnAgent`; code/tooling may use `spawn_agent_with_task` or
  equivalent names.

## Task 7: Produce Executable Backlog

**Files:**

- Modify: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Add gap summary**

Append:

```markdown
## Gap Summary

| Severity | Count | Requirement IDs |
| -------- | ----: | --------------- |
| P0       |     0 | none            |
| P1       |     0 | none            |
| P2       |     0 | none            |
| P3       |     0 | none            |
```

Replace counts and IDs with measured audit results.

- [ ] **Step 2: Add executable backlog**

Append:

```markdown
## Executable Backlog

| Order | Requirement ID | Severity | Work Item | Evidence Needed To Close |
| ----: | -------------- | -------- | --------- | ------------------------ |
```

Rules:

- Sort `P0` first, then `P1`, `P2`, `P3`.
- Each `Work Item` must be small enough to become its own
  `docs/features/*-plan.md`.
- Each `Evidence Needed To Close` must name test, runtime command, or UI
  verification.

- [ ] **Step 3: Add next-step recommendation**

Append:

```markdown
## Recommended Next Step

Start with the highest-severity requirement that blocks the core loop:

1. Submit natural-language requirement.
2. Root creates or reuses task负责人.
3. Task负责人 coordinates work.
4. Result returns through user endpoint.
5. Artifact/workspace evidence exists.

If no P0/P1 core-loop gap exists, start with the smallest
`implemented_unverified` item that can become verified with tests.
```

## Task 8: Validate Audit Report Quality

**Files:**

- Read: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Check every FR appears once in functional matrix**

Run:

```bash
for id in FR-001 FR-002 FR-003 FR-004 FR-005 FR-006 FR-007 FR-008 FR-009 FR-010 FR-011; do
  count=$(rg -o "$id" docs/features/2026-07-03-prd-alignment-audit-report.md | wc -l | tr -d ' ')
  echo "$id $count"
done
```

Expected:

```text
Each FR appears at least once. If an FR appears zero times, add the missing row.
```

- [ ] **Step 2: Check every AC appears**

Run:

```bash
for id in AC-001-01 AC-001-02 AC-002-01 AC-002-02 AC-003-01 AC-003-02 AC-004-01 AC-004-02 AC-005-01 AC-005-02 AC-006-01 AC-006-02 AC-007-01 AC-007-02 AC-008-01 AC-008-02 AC-009-01 AC-009-02 AC-010-01 AC-011-01 AC-011-02; do
  count=$(rg -o "$id" docs/features/2026-07-03-prd-alignment-audit-report.md | wc -l | tr -d ' ')
  echo "$id $count"
done
```

Expected:

```text
Each AC appears at least once. If an AC appears zero times, add the missing row or record why the PRD uses a different AC list.
```

- [ ] **Step 3: Check statuses are from the allowed set**

Run:

```bash
rg -n "verified|implemented_unverified|partial|missing|out_of_scope_v1|ambiguous" docs/features/2026-07-03-prd-alignment-audit-report.md
```

Expected:

```text
All matrix status values use the allowed vocabulary.
```

- [ ] **Step 4: Run existing project health checks**

Run:

```bash
npm run type-check
npm run build:verify
bun test
```

Expected:

```text
All commands exit 0. Since the audit is docs-only, failures indicate an unrelated baseline issue that must be recorded before proceeding.
```

## Task 9: Commit And Push Audit Plan Or Report

This task is only for the execution phase. Do not run it while merely creating
this plan.

**Files:**

- Create: `docs/features/2026-07-03-prd-alignment-audit-plan.md`
- Create later: `docs/features/2026-07-03-prd-alignment-audit-report.md`

- [ ] **Step 1: Stage audit documents**

Run:

```bash
git add docs/features/2026-07-03-prd-alignment-audit-plan.md docs/features/2026-07-03-prd-alignment-audit-report.md
```

- [ ] **Step 2: Commit**

Run:

```bash
git commit -m "docs: add prd alignment audit"
```

Expected:

```text
Commit succeeds. Pre-commit may format Markdown; if it changes files, review the diff and commit again.
```

- [ ] **Step 3: Push current branch**

Run:

```bash
git push
```

Expected:

```text
Current branch pushes to its upstream.
```

## Acceptance Criteria

The PRD alignment audit is complete when:

1. Every `FR-*` from the PRD has a row with architecture, code, test, status,
   gap, and next action.
2. Every `AC-*` from the PRD has a row with code evidence, test evidence,
   status, gap, and next action.
3. Every `NFR-*` in this plan has evidence or a documented gap.
4. Out-of-scope V1 items are separated from missing V1 work.
5. Ambiguities are listed as product decisions, not silently treated as
   implementation gaps.
6. The backlog is sorted by severity and can drive the next implementation plan.
7. Existing health checks still pass.

## Non-Goals

- Do not implement missing PRD requirements during the audit.
- Do not clean lint debt during the audit.
- Do not update PRD wording during the audit.
- Do not change architecture docs during the audit.
- Do not create tests during the audit.
- Do not claim `verified` without both implementation and test/runtime evidence.

## Execution Handoff

Plan complete and saved to:

```text
docs/features/2026-07-03-prd-alignment-audit-plan.md
```

Recommended execution:

1. Execute inline with `superpowers:executing-plans`.
2. Commit the report as a docs-only commit.
3. Use the report backlog to choose the first PRD requirement implementation
   plan.
