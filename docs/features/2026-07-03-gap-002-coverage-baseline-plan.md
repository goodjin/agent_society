# GAP-002 覆盖率基线计划

## 范围

围绕 PRD 核心模块产出覆盖率报告，并为 `NFR-015` 的核心测试覆盖率 `>80%`
建立可执行口径。

## 非范围

- 不要求本 GAP 直接把覆盖率提升到 80%。
- 不重构测试框架。
- 不清理全部历史测试。

## 涉及文件

- `package.json`
- `scripts/check-coverage.js`
- `vitest.config.ts`
- `test/prd/README.md`
- `docs/features/coverage-baseline-report.md`

## 任务步骤

- `T-01` 定义核心模块清单，并映射到 PRD FR/NFR。
- `T-02` 确认 `npm run test:coverage` 和 `npm run test:coverage:check`
  的输出格式。
- `T-03` 让覆盖率检查能区分核心模块未达标和非核心模块未覆盖。
- `T-04` 生成覆盖率基线报告，列出现值、阈值、缺口模块。

## 验收标准

- 覆盖率报告能说明 `NFR-015` 当前是否达标。
- 未达标模块能追溯到具体核心目录。
- 覆盖率命令失败时有明确原因。

## 验证命令

- `npm run test:coverage`
- `npm run test:coverage:check`
- `npm run type-check`

## 回滚/风险

- 回滚方式：恢复 package script 和覆盖率检查脚本到执行前状态。
- 风险：旧测试范围较窄，直接启用硬阈值可能阻塞后续；可先用报告模式，再在计划中明确转为强门禁的条件。
