# GAP-009 提示词系统边界执行结果

## 目标

对齐 PRD `FR-009`、`AC-009-01`、`AC-009-02`：

- 提示词模板可以创建并保存到 `config/prompts/` 风格的提示词目录。
- 模板按 `system`、`role`、`task`、`tool` 类型分类管理。
- 角色/任务类模板可以动态加载，并支持 `{{variable}}` 变量替换。
- 版本策略和 V1 能力边界有明确代码与测试证据。

## 变更摘要

- `src/platform/prompt_loader.ts`
  - 保留原有 `loadSystemPromptFile()` 缓存读取和 `compose()` 拼接行为。
  - 新增 `savePromptTemplate()`，按 `type/name.txt` 保存模板，并写入
    `type/name.meta.json` 元数据。
  - 新增
    `loadPromptTemplate()`、`listPromptTemplates()`、`renderPromptTemplate()`、`renderTemplateContent()`。
  - 新增路径边界校验，拒绝提示词模板名或系统提示词文件逃逸 `promptsDir`。
  - 动态模板渲染默认重读磁盘内容；旧系统提示词缓存通过 `clearCache()` 显式刷新。
  - 动态加载时 `variables` 以当前模板内容重新提取；损坏的 `.meta.json`
    不再被静默降级。
- `src/platform/runtime/agent_manager.ts`、`src/platform/core/runtime.ts`
  - 角色支持通过 `promptTemplateId` 绑定模板。
  - 智能体创建、加载和恢复时会把角色模板渲染成内存中的 `agent.rolePrompt`。
- `src/platform/core/org_primitives.ts`、`src/types/agent.ts`
  - 角色创建、更新、校验和类型声明支持可选 `promptTemplateId`。
- `test/platform/prompt_loader.test.js`
  - 覆盖模板保存、变量提取、版本递增、动态重读、损坏元数据拒绝和路径穿越拒绝。
- `test/prd/prompt_system_acceptance.test.ts`
  - 直接覆盖 `AC-009-01` 和 `AC-009-02`，其中 `AC-009-02`
    验证角色配置模板后，智能体加载到内存时使用渲染后的 `rolePrompt`。
  - 覆盖损坏角色模板在持久化 agent 元数据前失败，避免半创建智能体记录。
- `test/prd/prd_acceptance_manifest.ts`
  - 将 `FR-009`、`AC-009-01`、`AC-009-02` 更新为 `pass`。
- `test/prd/README.md`
  - 增加 GAP-009 定向运行说明和通过口径。

## V1 边界

本 GAP 完成的是本地文件提示词模板能力：

- 支持本地创建、保存、列出、加载、变量替换和补丁版本递增。
- 支持按类型目录分类管理。
- 支持动态读取最新模板内容，并在智能体加载时解析角色模板。

暂不纳入：

- 远程模板市场。
- 多人审批流。
- 可视化 PromptOps 管理后台。
- 与角色创建 API 的强制绑定迁移。

## 验证命令

```bash
bun test test/platform/prompt_loader.test.js
bun test test/prd/prompt_system_acceptance.test.ts
npm run test:prd
npm run type-check
npx eslint src/platform/prompt_loader.ts src/platform/runtime/agent_manager.ts src/platform/core/runtime.ts src/platform/core/org_primitives.ts src/types/agent.ts test/platform/prompt_loader.test.js test/prd/prompt_system_acceptance.test.ts --fix
```

验证结果：

- `bun test test/platform/prompt_loader.test.js test/prd/prompt_system_acceptance.test.ts`：10
  pass。
- `npm run test:prd`：22 pass。
- `npm run type-check`：通过。
- 定向 ESLint：0 errors，遗留 `no-explicit-any` warnings 保留。

补充说明：

- `bun test test/platform/agent_manager.test.js test/platform/prompt_loader.test.js`
  中 `agent_manager.test.js` 因既有导入路径 `../src/platform/core/runtime.ts`
  解析到 `test/src/...` 而失败；本轮未修改该测试文件，运行链路已由
  `test/prd/prompt_system_acceptance.test.ts` 覆盖。

## 审查记录

- `code-review-work` 首轮发现：`AC-009-02`
  只覆盖 loader 级渲染、动态模板变量可能读取旧 meta、损坏 meta 被静默降级。
- 已修复：
  - 补 `promptTemplateId` 到角色和智能体加载链路。
  - 动态读取时变量以当前内容为准。
  - 损坏 meta 明确报错。
- 复审发现：模板解析失败发生在 agent 元数据持久化之后，会留下半创建 active
  agent。
- 已修复：`spawnAgent()` 在 `org.createAgent()`
  前完成角色模板解析；损坏模板失败不会新增 `org` 或 `runtime` agent 记录。
- 剩余非阻塞风险：若未来把模板保存 API 暴露给不可信调用方，需要继续处理 promptsDir 内既有 symlink 的写入风险。
