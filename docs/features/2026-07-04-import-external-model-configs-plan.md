# Feature Plan: 从外部 Agent 工具导入模型配置

## 背景

设置界面的“模型配置”目前主要是本地表单状态，后端已有 LLM 服务配置读写接口：

- `GET /api/config/llm-services`
- `POST /api/config/llm-services`
- `POST /api/config/llm-services/:serviceId`
- `DELETE /api/config/llm-services/:serviceId`

用户希望在设置界面扫描本机已安装的 Codex、Claude
Code、OpenCode 配置，展示其中已配置的模型，并允许一键添加到本系统，减少重复手工录入。

## 目标

1. 扫描以下本机配置来源：
   - Codex: `~/.codex/config.toml`，必要时补充 `~/.codex/models_cache.json`
   - Claude Code: `~/.claude/settings*.json`
   - OpenCode: `~/.config/opencode/opencode.json`

2. 在设置界面的模型配置页展示发现结果：
   - 来源工具
   - 模型名
   - provider / baseURL
   - 能力标签和上下文/输出限制（能推断时）
   - 是否已存在于本系统
   - 是否带有可复用密钥或仅能生成占位配置

3. 用户可以选择一个或多个发现项添加到本系统：
   - 扫描只展示候选项，不自动写入。
   - 用户必须显式勾选候选模型。
   - 导入前必须展示确认摘要，由用户再次确认。
   - 写入 `~/.agent-society/llm_services.json`
   - 添加后触发 LLM service registry reload
   - 已存在的配置不重复添加，提供跳过或更新入口

## 非目标

- 不把 Codex / Claude Code / OpenCode 的原始配置写回去。
- 不在前端展示完整 API Key、token、auth 字段。
- 不强行导入无法确定 baseURL/provider 的模型；这类只展示为“需要补充配置”。
- 不在本轮做真实模型连通性探测；连接测试沿用现有后端能力或后续补齐。

## 设计

### 后端扫描服务

新增一个轻量服务，例如：

- `src/platform/services/llm/external_model_config_scanner.ts`

输出结构建议：

```ts
interface ExternalModelCandidate {
  source: 'codex' | 'claude-code' | 'opencode';
  sourceLabel: string;
  configPath: string;
  id: string;
  name: string;
  provider?: string;
  baseURL?: string;
  model: string;
  apiKey?: string;
  hasApiKey: boolean;
  apiKeyPreview?: string;
  capabilityTags: string[];
  capabilities: {
    input: string[];
    output: string[];
  };
  maxTokens?: number;
  maxConcurrentRequests?: number;
  warnings: string[];
  importable: boolean;
  existingServiceId?: string;
}
```

扫描规则：

- Codex:
  - 从 `config.toml` 读取 `model`。
  - 若 `models_cache.json` 中能找到对应模型，补齐 provider、能力和限制。
  - Codex 账户型配置通常没有可直接复用的 API Key，默认生成占位
    `apiKey: ""`，并标记需要补充密钥。

- Claude Code:
  - 扫描 `settings.json` 和 `settings_*.json`。
  - 识别 `env.ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN` 等字段。
  - 兼容用户自定义中转，例如本机代理 baseURL。
  - 不把原始 token 回传给前端，导入时可由后端直接写入；前端只看到 `hasApiKey`
    和掩码。

- OpenCode:
  - 解析 `model` / `small_model`，以及 `provider.*.models`。
  - 从 `provider.*.options.baseURL` 推断 baseURL。
  - 从 `modalities`、`tool_call`、`limit.context/output`
    推断 capabilities、capabilityTags、maxTokens。
  - 如果 provider 配置没有 key，只导入模型元数据和空 key。

### 后端 API

新增：

- `GET /api/config/external-models/scan`
  - 返回候选模型列表和扫描错误。

- `POST /api/config/external-models/import`
  - body: `{ candidates: ExternalModelImportInput[] }`
  - 将选中的候选项转换成本系统 LLM service 配置，复用现有 `Config.addService()`
    / `updateService()`。
  - 返回 `imported`、`skipped`、`updated`、`errors`。

安全处理：

- `scan` 响应不返回完整密钥。
- `import` 可以使用扫描器内部读取到的密钥，也可以只写占位，具体按候选项
  `hasApiKey` 和导入策略处理。
- 日志不打印原始密钥。

### 前端设置页

修改：

- `web/modern/src/components/settings/LLMConfigForm.tsx`
- `src/frontend/services/configService.ts`
- `src/frontend/types/config.ts`

交互：

1. 在“添加提供商”旁新增“扫描外部配置”按钮。
2. 展示扫描结果列表，按来源分组。
3. 每条结果提供复选框，已存在项默认不选。
4. 用户点击“导入选中”后，先弹出确认对话框。
5. 确认对话框列出将写入本系统的服务 ID、模型、baseURL、密钥状态、已存在项处理方式。
6. 用户点击“确认导入”后才调用后端 import API。
7. 导入完成后刷新本系统 LLM 服务列表。

界面文案需要明确：

- 密钥不会完整展示。
- 对缺失 baseURL / apiKey 的候选项，导入后仍需补全配置。
- 已存在服务不会重复导入。
- 未确认前不会修改 `~/.agent-society/llm_services.json`。

## 实施步骤

1. 梳理并接入现有 `LLMConfigForm` 到
   `configService.getLlmServices()`，避免继续使用纯 mock。
2. 新增外部配置扫描服务，先支持 Codex / Claude Code / OpenCode 三个固定路径。
3. 在 HTTP server 增加 scan/import 两个 API。
4. 前端服务层增加 `scanExternalModelConfigs()` /
   `importExternalModelConfigs()`。
5. 设置页增加扫描结果区域和导入按钮。
6. 设置页增加导入确认对话框，确认前不调用写入 API。
7. 补充测试：
   - 扫描器解析 OpenCode provider/model 配置。
   - 扫描器解析 Claude env 配置且不泄露完整 token。
   - Codex 配置缺少 key 时仍返回可补全候选项。
   - import API 写入服务并避免重复 ID。
   - 前端未确认时不触发 import API。

## 验证

计划运行：

- `bun test` 中与 config / scanner 相关的新增测试。
- `npm run type-check`
- `git diff --check`
- 如前端构建脚本可用，运行 `npm run build` 或 `web/modern` 对应构建。

手工验证：

1. 打开设置 > 模型配置。
2. 点击“扫描外部配置”。
3. 确认能看到 Codex、Claude Code、OpenCode 的候选模型。
4. 勾选一个 OpenCode / Claude Code 候选项。
5. 点击“导入选中”，确认弹窗内容正确。
6. 取消确认，确认 `~/.agent-society/llm_services.json` 未变化。
7. 再次点击并确认导入。
8. 确认 `~/.agent-society/llm_services.json` 新增服务，且前端刷新后可见。

## 风险

- 三个工具的配置格式可能随版本变化，扫描器需要容错并返回 warnings。
- Codex 账户型模型通常不暴露可复用 API Key，导入后可能需要用户手动补 key。
- 当前工作区已有无关未提交改动，实施时只暂存本功能相关文件。

## 执行结果

已完成：

- 新增外部模型配置扫描器，支持 Codex、Claude Code、OpenCode 三类本机配置来源。
- 新增
  `GET /api/config/external-models/scan`，扫描结果只返回模型元数据、密钥状态和掩码，不返回完整 token。
- 新增 `POST /api/config/external-models/import`，只根据用户选中的 `source + id`
  重新扫描并导入，避免浏览器传回完整密钥。
- 设置页模型配置接入真实 LLM 服务列表，不再只显示 mock 数据。
- 设置页增加“扫描外部配置”、候选项勾选、导入确认弹窗；未点击“确认导入”前不会调用写入 API。
- 导入后刷新当前系统模型列表，并重新扫描候选项状态。

已验证：

- `bun test test/platform/external_model_config_scanner.test.js test/platform/config_service.test.js`
- `npm run type-check`
- `npm run build --prefix web/modern`
- `npx eslint src/platform/services/llm/external_model_config_scanner.ts test/platform/external_model_config_scanner.test.js src/platform/services/http/http_server.ts src/frontend/services/configService.ts src/frontend/types/config.ts`
- `git diff --check`

说明：

- 现代前端目录在当前根 ESLint 配置下显示为未匹配配置，已通过 `web/modern`
  自身构建验证 TSX 类型与打包。
- 未做真实线上模型连通性测试。
