# GAP-010 配置系统范围执行结果

## 目标

对齐 PRD `FR-010` 和 `AC-010-01`，消除“配置热加载是否属于当前验收范围”的歧义。

## 范围决策

V1 当前通过口径只覆盖启动时配置加载：

- 先加载 `config/app.json`。
- 再用 `config/app.local.json` 做本地深度覆盖。
- 本地配置文件默认不提交到 git。

配置热加载保留为后续增强能力，不纳入当前 `AC-010-01` 的验收通过口径。

## 变更摘要

- `docs/prd/AGENT_SOCIETY_PRD.md`
  - 将 FR-010 下的热加载描述改为 V1 范围决策。
  - 明确热加载不属于当前 `AC-010-01`。
- `docs/architecture/DETAILED_DESIGN.md`
  - 将配置服务目标调整为启动时默认配置 + 本地覆盖。
  - 将 `ConfigWatcher` 标注为后续热加载增强。
- `test/prd/config_scope_acceptance.test.ts`
  - 验证 `app.json` 先加载、`app.local.json` 深度覆盖。
  - 验证 `config/app.local.json` 和 `config/llmservices.local.json` 在
    `.gitignore` 中、能被 `git check-ignore` 命中，且当前未被 git 跟踪。
- `test/prd/prd_acceptance_manifest.ts`
  - 将 `FR-010`、`AC-010-01` 更新为 `pass`。
- `test/prd/README.md`
  - 增加 GAP-010 定向运行说明和通过口径。

## 验证命令

```bash
bun test test/platform/config_service.test.js
bun test test/prd/config_scope_acceptance.test.ts
npm run test:prd
npm run type-check
```

验证结果：

- `bun test test/prd/config_scope_acceptance.test.ts`：2 pass。
- `bun test test/platform/config_service.test.js`：33 pass。
- `npm run test:prd`：24 pass。
- `npm run type-check`：通过。

## 审查记录

- `code-review-work`：PASS。
- 审查建议补强“本地配置不提交 git”断言，已补 `git check-ignore` 和
  `git ls-files` 反向验证。
