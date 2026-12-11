# GAP-001 PRD 验收测试基线计划

## 范围

建立 PRD 验收测试入口，覆盖 `FR-001` 到 `FR-011`
的核心路径映射，并输出通过、失败、待补的清单。

## 非范围

- 不修复业务逻辑缺陷。
- 不要求一次性补齐所有缺失测试。
- 不引入真实 LLM 调用。

## 涉及文件

- `package.json`
- `test/prd/README.md`
- `test/prd/prd_acceptance_manifest.test.ts`
- `docs/features/2026-07-03-prd-alignment-audit-report.md`

## 任务步骤

- `T-01` 定义 PRD 验收 manifest，列出 FR/AC 到现有测试或待补测试的映射。
- `T-02` 新增 `npm run test:prd` 或等价脚本。
- `T-03` 增加最小 manifest 测试，确保所有 FR/AC 至少有状态记录。
- `T-04` 生成或维护验收说明文档，说明如何解读 pass/fail/pending。

## 验收标准

- 一条命令可运行 PRD 验收入口。
- `FR-001` 到 `FR-011` 都出现在验收清单中。
- 未覆盖项以 pending 或 todo 形式显式列出，不能静默遗漏。
- 不改变业务代码行为。

## 验证命令

- `npm run test:prd`
- `npm run type-check`
- `bun test test/prd/prd_acceptance_manifest.test.ts`

## 回滚/风险

- 回滚方式：删除新增 `test/prd/` 文件并移除 package script。
- 风险：如果直接把缺口写成跳过测试，后续可能误判完成度；必须在报告中保留 pending 状态。
