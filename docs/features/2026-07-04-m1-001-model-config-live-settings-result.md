# M1-001 模型配置真实设置页执行结果

## 任务范围

- Feature ID: `m1-001-model-config-live-settings`
- Task Ref: `M1-001/T-01~T-05`
- 范围：设置页接入真实 LLM services，扫描 Codex / Claude Code /
  OpenCode 本机配置候选，用户确认后导入候选配置。
- 非范围：不做 M1-002~M1-006，不做真实线上模型连通性探测。

## 实现结果

- 后端已有 `ExternalModelConfigScanner`，可扫描 Codex、Claude
  Code、OpenCode 配置候选。
- `GET /api/config/external-models/scan`
  返回候选模型元数据、能力标签、导入状态和密钥掩码，不返回完整 key/token。
- `POST /api/config/external-models/import` 只接收
  `source + id`，后端重新扫描并写入 Agent Society LLM
  services，避免浏览器回传完整密钥。
- 重复候选通过 `existingServiceId` / 已存在 ID 跳过，不重复创建服务。
- 设置页 `LLMConfigForm` 通过真实 `/api/config/llm-services`
  加载当前服务，支持扫描候选、勾选、确认弹窗、确认导入和导入后刷新。
- 设置页手工新增、编辑、删除 LLM 服务已接入真实保存路径：新增调用
  `POST /api/config/llm-services`，编辑调用
  `POST /api/config/llm-services/:serviceId`，删除调用
  `DELETE /api/config/llm-services/:serviceId`；保存成功后重新加载后端列表。
- 保存失败时表单显示错误，父级“未保存更改”状态保留，用户可继续修改后重试。
- 为 HTTPServer 增加 `externalModelConfigScannerFactory`
  注入点，生产默认仍使用真实扫描器，测试可注入固定扫描器，避免读取用户本机真实配置。

## 安全边界

- scan 响应只暴露 `hasApiKey` 和 `apiKeyPreview`。
- import 请求体只传 `source` 和 `id`。
- 已掩码的 API
  Key 不会在编辑保存时回传到后端；只有用户新输入的明文 key 会用于新增或更新。
- API 测试覆盖 scan/import 响应与日志中不出现完整 token。
- 真实密钥只在后端扫描后进入配置写入路径，前端不接收完整密钥。

## 修复记录

2026-07-04 审查失败项修复：

- 修复 `LLMConfigForm` 手工新增、编辑、删除只改本地 state 的问题。
- `Settings`
  顶部保存按钮现在会调用 LLM 表单注册的异步保存函数，保存成功才清除 dirty 状态。
- 新增 `llmConfigPersistence`
  行为测试入口，覆盖新增、编辑、删除、失败短路和密钥掩码 payload。
- 审查状态已设回 `pending`，等待重新审查。

## 验证

已通过：

```bash
bun test test/web/settings-llm-config.test.js
bun test test/platform/external_model_config_scanner.test.js test/platform/config_external_models_api.test.js test/web/settings-llm-config.test.js
npm run type-check
npm run build --prefix web/modern
git diff --check
```

补充覆盖：

- 扫描器解析 OpenCode provider/model 并标记已存在服务。
- 扫描器解析 Claude Code settings 且 public scan 不泄露原始 token。
- Codex 账户型配置缺少 key/baseURL 时返回需要补全的候选项。
- import API 写入候选、返回掩码结果，并在重复导入时跳过。
- 手工新增、编辑、删除会调用真实 add/update/delete API。
- 保存失败会停止后续 mutation，并向 UI 返回失败结果以保留 dirty 状态。
- 已掩码的 API Key 不会被编辑保存 payload 回传。
- 前端“导入选中”只打开确认弹窗，确认前不调用 import API；import payload 不包含
  `apiKey`。

## 剩余风险

- 未做真实线上模型连通性测试，连接可用性仍依赖用户本机 key、baseURL、代理和模型能力配置。
- Codex 账户型配置通常没有可复用 API Key，候选可能需要用户导入后手动补全。
- 外部工具配置格式可能随版本变化，后续需要根据真实用户配置样本继续扩展扫描器。
