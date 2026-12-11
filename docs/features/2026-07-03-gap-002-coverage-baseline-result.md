# GAP-002 覆盖率基线执行结果

## 任务范围

- `T-01` 定义 PRD 核心模块清单，并映射到 `FR-001` 到 `FR-011`、相关 AC 和
  `NFR-012`。
- `T-02` 验证现有 `npm run test:coverage` 与 `npm run test:coverage:check`
  的输出和失败原因。
- `T-03` 扩展覆盖率检查脚本，区分 PRD 核心模块缺口和全局覆盖率，并新增 `report`
  / `enforce` 模式。
- `T-04` 生成覆盖率基线报告，记录当前口径、NFR-015 状态和缺口模块。

## 修改文件

- `package.json`
- `scripts/check-coverage.js`
- `scripts/coverage-baseline.js`
- `test/prd/README.md`
- `docs/features/coverage-baseline-report.md`
- `.claude/orchestration/prd-gap-execution/features.json`
- `docs/features/2026-07-03-gap-002-coverage-baseline-result.md`

## 实现说明

- 新增 `scripts/coverage-baseline.js`，集中维护 PRD 核心模块清单和 `80%`
  阈值。配置相关核心路径使用当前仓库存在的
  `src/platform/core/config_manager.ts`、 `src/platform/config/` 和
  `src/platform/utils/config/`。
- `scripts/check-coverage.js`
  现在解析 LCOV 逐文件记录，输出全局覆盖率、PRD 核心覆盖率、模块明细、missing
  path 和缺口模块。
- 单文件核心路径必须逐项出现在 LCOV
  records 中；目录核心路径至少需要一个 LCOV 文件匹配。任一核心路径 missing 都会让
  `enforce` 模式失败。
- FR-011 管理界面模块覆盖 `web/modern/src/pages/Tasks.tsx`、
  `web/modern/src/pages/Agents.tsx`、`web/modern/src/services/api.ts`，并保留
  `src/frontend/...` 作为旧前端/支撑路径。
- `--mode=report` 为非阻塞基线模式。LCOV 缺失、核心路径 missing 或核心模块未超过
  `80%` 时退出码仍为 0。
- `--mode=enforce`
  为硬检查模式。LCOV 缺失、任一核心路径 missing、任一核心模块无数据或覆盖率未超过阈值时退出码为 1。
- 新增 `npm run test:coverage:report`，保留原有 `test:coverage` 和
  `test:coverage:check` 语义。

## 验证结果

```bash
npm run test:coverage
# exited 0
# 当前默认覆盖率测试通过；输出显示工具参数验证测试 5/5 通过。
```

```bash
npm run test:coverage:check
# exited 1
# Bun 测试部分通过；覆盖率硬检查失败。
# 失败原因：coverage/lcov.info 不存在。
```

```bash
npm run type-check
# exited 0
```

补充验证：

```bash
npm run test:coverage:report
# exited 0
# report 模式在 LCOV 缺失时输出 PRD 核心模块 missing-path/no-data 基线，不阻塞后续。
```

## NFR-015 当前状态

- 当前状态：未达标。
- 当前可执行口径：PRD 核心模块加权覆盖率
  `>80%`，每个核心路径需要进入 LCOV，且每个核心模块需要有 LCOV 数据并超过阈值。
- 当前缺口：全量覆盖率入口没有生成 `coverage/lcov.info`，PRD 核心模块均为
  `missing-path` / `no-data`。
- 本 GAP 未启用新的阻塞门禁，只保留 `test:coverage:check` 的硬失败能力。

## 状态更新

- `gap-002-coverage-baseline.status`: `completed`
- `gap-002-coverage-baseline.test_status`: `passed`
- `gap-002-coverage-baseline.audit_status`: `pending`
- `worker_session_ids` 追加：`task-executor-gap-002`
- `audit_notes`: 记录 report 模式通过、type-check 通过、硬检查因 LCOV 缺失仍失败且未作为本 GAP 阻塞项。

## 说明

本次未修改 `src/` 或 `web/` 业务代码，也未处理 GAP-003 及后续项。
