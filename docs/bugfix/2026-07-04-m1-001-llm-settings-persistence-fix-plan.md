# M1-001 LLM 设置持久化审查失败修复计划

## 背景

M1-001 已实现外部模型配置扫描和导入，但审查指出手工新增、编辑、删除 LLM 服务只修改 React 本地状态，页面顶部“保存更改”没有调用后端持久化 API，刷新后变更丢失。

## 修复范围

- 只修复 `m1-001-model-config-live-settings` 的 LLM 设置页持久化路径。
- 新增、编辑、删除分别调用现有后端合同：
  - `POST /api/config/llm-services`
  - `POST /api/config/llm-services/:serviceId`
  - `DELETE /api/config/llm-services/:serviceId`
- 保存成功后重新加载真实后端 LLM 服务列表。
- 保存失败时保留未保存状态并显示错误。
- 补充可执行测试覆盖新增、编辑、删除、失败保留 dirty 和密钥脱敏边界。

## 非范围

- 不进入 M1-002。
- 不改基础设置、角色管理、安全设置的保存逻辑。
- 不做真实线上模型连通性探测。

## 验证

- `bun test test/web/settings-llm-config.test.js`
- `bun test test/platform/external_model_config_scanner.test.js test/platform/config_external_models_api.test.js test/web/settings-llm-config.test.js`
- `npm run type-check`
- `npm run build --prefix web/modern`
- `git diff --check`
