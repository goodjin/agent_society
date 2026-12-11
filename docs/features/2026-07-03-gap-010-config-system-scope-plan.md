# GAP-010 配置系统范围计划

## 范围

决定是否把配置热加载纳入 PRD，并同步 `FR-010` 的验收口径。

## 非范围

- 不做大规模配置系统重构。
- 不引入远程配置中心。
- 不修改与决策无关的配置项。

## 涉及文件

- `docs/prd/AGENT_SOCIETY_PRD.md`
- `docs/architecture/DETAILED_DESIGN.md`
- `src/platform/utils/config/config.ts`
- `src/platform/utils/config/config_watcher.ts`
- `test/platform/config_service.test.js`
- `test/prd/config_scope_acceptance.test.ts`

## 任务步骤

- `T-01` 做技术决策：热加载是否属于 V1 PRD。
- `T-02` 如果纳入，补 PRD AC、架构说明和最小测试计划。
- `T-03` 如果不纳入，从当前执行范围和验收清单中移除热加载要求，保留后续项记录。

## 验收标准

- `FR-010` 不再存在热加载范围歧义。
- features 和 PRD 验收入口与决策一致。
- 决策有文档记录，后续执行者无需重新判断。

## 验证命令

- `bun test test/platform/config_service.test.js`
- `bun test test/prd/config_scope_acceptance.test.ts`
- `npm run test:prd`

## 回滚/风险

- 回滚方式：恢复 PRD/架构/测试范围修改。
- 风险：热加载是否纳入可能需要产品判断；如果无法确认，应先把 GAP 标为 blocked，而不是自行扩大 V1。
