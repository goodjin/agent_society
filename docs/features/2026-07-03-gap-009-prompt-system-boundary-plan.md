# GAP-009 提示词系统边界计划

## 范围

明确模板创建、保存、版本、动态加载边界，覆盖
`FR-009`、`AC-009-01`、`AC-009-02`。

## 非范围

- 不设计完整 PromptOps 平台。
- 不引入远程模板市场。
- 不重写所有现有 prompt。

## 涉及文件

- `src/platform/prompt_loader.ts`
- `src/platform/core/runtime.ts`
- `config/`
- `test/platform/prompt_loader.test.js`
- `test/prd/prompt_system_acceptance.test.ts`

## 任务步骤

- `T-01` 梳理当前模板加载、变量替换、缓存和错误处理能力。
- `T-02` 决定创建、保存、版本管理属于 V1 实现还是显式后置。
- `T-03` 对齐 PRD、架构和代码 API 名称。
- `T-04` 补动态加载和变量替换测试。

## 验收标准

- PRD、架构、代码对提示词能力边界一致。
- 动态加载和变量替换有测试证据。
- 不纳入 V1 的能力在文档中明确为非范围或后续项。

## 验证命令

- `bun test test/platform/prompt_loader.test.js`
- `bun test test/prd/prompt_system_acceptance.test.ts`
- `npm run test:prd`
- `npm run type-check`

## 回滚/风险

- 回滚方式：恢复 prompt loader、配置和文档变更。
- 风险：模板版本管理容易扩大范围；执行时优先做边界决策和最小验收。
