# Bug Fix: 复制外部模型配置需要包含完整 API Key

## 问题描述

- 日期: 2026-07-05
- 严重程度: Medium
- 影响范围: 设置页 > 模型配置 > 扫描外部配置 > 复制配置

当前复制按钮可以复制本系统 LLM services JSON，但为了避免泄露密钥，`apiKey`
被写成占位提示。用户需要复制出来的配置可直接使用，因此要求复制完整 API Key。

## 根因分析

- 问题位置:
  - `src/platform/services/llm/external_model_config_scanner.ts`
  - `src/platform/services/http/http_server.ts`
  - `web/modern/src/components/settings/LLMConfigForm.tsx`
- 扫描接口 `scanPublic()` 会删除内部 `_apiKey`，前端候选项只拿到 `hasApiKey` 和
  `apiKeyPreview`。
- 前端 `buildCopiedConfig()` 只能生成占位 `apiKey`，无法复制完整 key。

## 修复方案

1. 保持扫描接口安全默认值。
   - `GET /api/config/external-models/scan` 继续不返回完整 API Key。

2. 新增显式复制完整配置接口。
   - 新增 `POST /api/config/external-models/copy-config`
   - body: `{ candidates: [{ source, id }] }`
   - 后端重新扫描并匹配候选项，返回 `{ version: "1.0", services: [...] }`
   - 返回内容包含完整 `apiKey`。

3. 前端复制按钮改为请求完整配置。
   - 点击“复制选中配置”或确认弹窗“复制配置”时，调用新接口。
   - 接口成功后把返回 JSON 写入剪贴板。
   - 文案明确为“复制完整配置”，提示包含完整 API Key。

4. 保留边界。
   - 不在普通扫描列表中显示完整 key。
   - 只有用户点击复制按钮时才请求完整 key。
   - 不把完整 key 打到日志。

## 验证步骤

1. 扫描外部配置后，普通列表仍只显示掩码。
2. 勾选候选项后点击复制，剪贴板 JSON 中包含完整 `apiKey`。
3. 无 key 候选项复制后 `apiKey` 为空字符串。
4. 取消导入不会写入配置。
5. 构建和类型检查通过。

## 相关测试

- 新增/更新扫描器或 API 测试，验证 full copy 输出包含完整 key。
- `npm run build --prefix web/modern`
- `npm run type-check`
- `git diff --check`

## 安全说明

这是用户显式要求的本机复制行为。默认扫描仍不暴露完整密钥；完整密钥只在用户点击复制动作时从后端返回给当前浏览器会话。

## 执行结果

- 新增
  `POST /api/config/external-models/copy-config`，后端按用户选择重新扫描并返回完整 LLM
  services 配置。
- 设置页“复制配置”改为“复制完整配置”，复制内容来自后端确认路径，包含完整
  `apiKey`。
- 普通扫描列表继续只显示 `apiKeyPreview`，不展示完整密钥。
- 新增 scanner 测试覆盖 public scan 不泄漏原始 key、完整复制配置包含完整 key。

## 验证记录

- `bun test test/platform/external_model_config_scanner.test.js`
- `npm exec -- eslint src/components/settings/LLMConfigForm.tsx`（在
  `web/modern`）
- `npm run type-check`
- `npm run build --prefix web/modern`
- `git diff --check`
