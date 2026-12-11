# Bug Fix: 外部模型扫描结果缺少复制配置按钮

## 问题描述

- 日期: 2026-07-05
- 严重程度: Medium
- 影响范围: 设置页 > 模型配置 > 扫描外部配置

当前扫描器已经能扫描出 Codex、Claude
Code、OpenCode 的候选模型；用户选中候选项后，只能走“导入选中”流程，没有复制按钮，无法把候选项对应的本系统配置复制出来手工检查、保存或分享。

## 根因分析

- 问题位置: `web/modern/src/components/settings/LLMConfigForm.tsx`
- 当前候选项 UI 只包含复选框、模型元信息和“导入选中”按钮。
- 确认弹窗也只提供“取消 / 确认导入”，没有“复制选中配置”动作。
- 后端扫描接口出于安全原因不会返回完整 API
  Key，因此复制内容也应使用可安全展示的占位或掩码，不应尝试复制真实密钥。

## 修复方案

1. 在扫描结果区域增加“复制选中配置”按钮。
   - 用户必须先勾选候选项。
   - 点击后复制一个可直接放入本系统 `llmservices.local.json` /
     `llm_services.json` 的 JSON 片段。
   - 复制内容只包含安全字段：`id`、`name`、`baseURL`、`model`、`apiKey`
     占位、`maxTokens`、`maxConcurrentRequests`、`capabilityTags`、`capabilities`、`description`。

2. 在确认导入弹窗中也增加“复制配置”按钮。
   - 方便用户在最终确认前复制即将导入的配置。
   - 取消不会导入，复制也不会写入。

3. 增加复制状态反馈。
   - 成功后显示“已复制配置”。
   - 浏览器 Clipboard API 不可用时，使用临时 textarea fallback。

4. 保持安全边界。
   - 不复制完整密钥。
   - `hasApiKey=true` 的候选项复制为
     `apiKey: "使用导入按钮可由后端安全写入；手工复制请自行补充"`。
   - `hasApiKey=false` 的候选项复制为 `apiKey: ""`。

## 验证步骤

1. 扫描外部配置后，未勾选候选项时“复制选中配置”禁用。
2. 勾选候选项后，点击“复制选中配置”能复制 JSON。
3. 点击“导入选中”打开确认弹窗后，点击“复制配置”能复制同样的 JSON。
4. 取消确认后不会写入系统配置。
5. 运行前端构建和类型检查。

## 相关测试

- `npm run build --prefix web/modern`
- `npm run type-check`
- `git diff --check`

## 设计建议

- 复制配置是“手工路径”，导入配置是“自动路径”；两者都应保留。
- 复制路径必须继续遵守密钥不泄露原则。

## 执行结果

已完成：

- 扫描结果区域新增“复制选中配置”按钮。
- 确认导入弹窗新增“复制配置”按钮。
- 复制内容为完整 JSON：`{ "version": "1.0", "services": [...] }`。
- 复制内容不会包含完整 API Key；发现密钥的候选项会生成手工补充提示。
- 增加 Clipboard API 和 textarea fallback，复制成功后显示状态提示。

已验证：

- `npm run build --prefix web/modern`
- `npm run type-check`
- `npm exec -- eslint src/components/settings/LLMConfigForm.tsx`（在
  `web/modern` 目录）
- `git diff --check`

说明：

- `npm run lint --prefix web/modern` 仍被既有 lint 问题阻塞，失败文件包括
  `App.tsx`、`Layout.tsx`、`Dashboard.tsx`、多个 hooks 等；本次修改的
  `LLMConfigForm.tsx` 单独 lint 通过。
