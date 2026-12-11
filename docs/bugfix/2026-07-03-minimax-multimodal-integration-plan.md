# Bug Fix Plan: MiniMax Multimodal Integration

## 问题描述

- 日期: 2026-07-03
- 严重程度: Medium
- 影响范围: MiniMax 图片生成、图生图、视频生成、视频理解、TTS、多模态附件路由

当前项目已经有多模态工具组、附件上传、artifact 保存、模型能力路由等基础设施，但 MiniMax 接入仍混有旧接口、旧域名、旧字段和未打通的能力类型。用户使用的是 MiniMax Token Plan，需要按 MiniMax 中国区平台的 OpenAI-compatible 和多模态 API 重新校准。

## 根因分析

1. MiniMax provider 接口不一致
   - `src/platform/services/multimodal/providers/minimaxi.ts` 中部分 endpoint 使用 `api.minimax.chat`，与当前项目配置的 `https://api.minimaxi.com/v1` 不一致。
   - 图片、图生图、视频异步任务、文件 retrieve、TTS 参数需要按当前 MiniMax API 重新整理。

2. 多模态服务配置不完整
   - `config/multimodal_services.json` 只包含部分 MiniMax 服务占位，API Key 为空是合理的，但能力覆盖不足。
   - `setup-multimodal.sh` 仍以 BigModel 为主，不能快速生成 MiniMax Token Plan 配置。

3. 聊天附件路由能力不足
   - 图片附件已有 `image_url` 路由。
   - 视频、音频、通用文件虽然有能力声明，但消息路由没有完整输出 `video_url` / `file_url` / `mm_file://` 方案。

4. TTS 工具注册源不统一
   - `modules/multimodal/tts_tools.js` 目前从 LLM service registry 查询“语音合成”，而不是从 multimodal service registry 查询 MiniMax TTS 服务。

5. 测试与实现可能存在漂移
   - 已发现部分二进制路由测试断言文本与当前中文实现风格不一致，修复时需要用行为断言替代脆弱文案断言。

## 修复方案

### 1. 更新 MiniMax provider

修改 `src/platform/services/multimodal/providers/minimaxi.ts`：

- 统一 baseURL，默认 `https://api.minimaxi.com/v1`，允许服务配置覆盖。
- 文生图 / 图生图走 `POST /image_generation`。
- 文生视频 / 图生视频走 `POST /video_generation`。
- 查询视频任务状态走对应 task query endpoint。
- 文件 retrieve 走 `/files/retrieve`。
- 图片/视频理解优先保留 OpenAI-compatible chat 格式，支持 `image_url` 和 `video_url`。
- 提供通用 URL 拼接函数，避免硬编码多个域名。

### 2. 更新多模态工具

修改 `modules/multimodal/*`：

- `image_tools.js` 调用新 provider 字段。
- `video_tools.js` 支持 MiniMax 图生视频 `first_frame_image`。
- `tts_tools.js` 改为使用 `runtime.multimodalServiceRegistry` 的 `text_to_speech` 能力。
- `media_to_artifact.js` 保留下载并保存 artifact 的逻辑，但适配新的 retrieve 返回格式。

### 3. 更新配置模板

修改：

- `config/multimodal_services.json`
- `config/multimodal_services.example.json`
- `config/llmservices_template.json`
- `setup-multimodal.sh`

目标：

- 增加 MiniMax image/video/tts/music/voice 能力占位。
- 明确 Token Plan Key 放在 `~/.agent-society/multimodal_services.json` 和 `~/.agent-society/llm_services.json`。
- 增加 `minimax-m3` 或同类多模态 LLM 模板，声明 `input: ["text", "vision", "video", "file"]`。

### 4. 扩展内容路由

修改：

- `src/platform/services/artifact/content_router.ts`
- `src/platform/utils/message/message_formatter.ts`
- 必要时更新 content type utils。

目标：

- 图片继续输出 OpenAI `image_url` content part。
- 视频在模型支持 `video` 时输出 `video_url` content part，URL 可为远程 URL 或 artifact 转换出的 data URL。
- 普通文件在模型支持 `file` 时优先文本读取；二进制文件仍保守退化为说明，除非后续补齐 Files API 上传。
- 保持文本模型降级路径可读，不直接把不支持的二进制塞给 LLM。

### 5. 补充测试

新增或更新测试：

- MiniMax provider URL/请求体构造单元测试。
- 多模态服务注册表可按能力筛出 MiniMax 服务。
- LLM message formatter 图片/视频附件路由测试。
- TTS 工具从 multimodal registry 选服务的测试。
- 上传 + 附件引用保持测试已有覆盖，必要时只修断言。

## 验证步骤

1. 运行相关单元测试：
   - `bun test test/platform/llm-multimodal.test.js`
   - `bun test test/platform/artifact_content_router.test.js`
   - `bun test test/platform/artifact_binary_routing_integration.test.js`
   - 新增 MiniMax provider 测试

2. 运行类型/构建检查：
   - `bun test`
   - 如仓库支持，运行 `npm run build` 或现有构建脚本。

3. 手工配置验证：
   - 不提交真实 API Key。
   - 使用 `~/.agent-society/llm_services.json` 配置 MiniMax-M3。
   - 使用 `~/.agent-society/multimodal_services.json` 配置 image/video/tts 服务。

4. 真实路径验证：
   - 上传图片，确认 LLM 请求 content 包含 `image_url`。
   - 调用 `generate_image`，确认生成图片下载为 artifact。
   - 调用 `generate_video`，确认异步轮询并保存 video artifact。
   - 调用 `text_to_speech`，确认音频保存为 artifact。

## 风险与边界

- MiniMax 官方接口可能有模型名或字段细节变化，最终以真实 API 响应为准。
- Files API 上传和 `mm_file://` 视频理解可作为第二阶段；本次优先完成项目已有链路能稳定使用的部分。
- 不修改用户本地真实 Key，只提供模板和脚本。
- 当前工作区已有未提交改动，实施时需要避免覆盖无关文件。

## 执行结果

已完成：

- MiniMax provider 统一为 `https://api.minimaxi.com/v1` 默认基址，并补齐图片生成、图生图、文生视频、图生视频、视频任务查询、文件 retrieve、图片/视频理解和 TTS 路径。
- 多模态工具改为通过 multimodal service registry 使用 MiniMax TTS，并恢复 MiniMax 图生视频链路。
- 配置模板补齐 MiniMax Token Plan 可用的图片、视频、理解和 TTS 服务占位，以及 `minimax-m3` LLM 模板。
- 聊天附件路由支持视频附件在模型具备 `video` 能力时输出 OpenAI-compatible `video_url` content part。
- 上传工件元数据补齐 `filename` / `mimeType`，使图片、PDF 等二进制工件能按能力正确路由。
- 修正非图片二进制文件路由时的 base64 二次编码问题。

已验证：

- `bun test test/platform/minimax_provider.test.js test/platform/content_router_video.test.js test/platform/llm-multimodal.test.js test/platform/artifact_content_router.test.js test/platform/artifact_binary_routing_integration.test.js`
- `npm run type-check`
- `node -e "for (const f of ['config/multimodal_services.json','config/multimodal_services.example.json','config/llmservices_template.json']) JSON.parse(require('fs').readFileSync(f,'utf8')); console.log('json ok')"`
- `git diff --check`

未做：

- 未提交任何真实 API Key。
- 未调用真实 MiniMax 线上 API；当前验证覆盖本地请求构造、配置解析和项目内路由链路。
