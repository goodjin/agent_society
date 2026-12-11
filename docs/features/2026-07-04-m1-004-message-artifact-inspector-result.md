# M1-004 消息与工件观察器结果

## 范围

- 实现统一消息观察 API，支持按任务、智能体和消息类型过滤真实消息。
- 工件 API 返回引用元数据和预览状态，详情支持文本、JSON、图片预览。
- 前端消息页、工件页和任务详情工件跳转接入真实 API，不再用关键 mock 默认路径。
- 无权限、缺失、版本冲突和不可预览类型都有明确后端状态或前端展示。

## 改动摘要

- `src/platform/services/http/http_server.ts`
  - 新增 `GET /api/messages` 统一查询合同，归一化
    `from/to/taskId/payload/artifactReferences`。
  - `GET /api/artifacts` 增加 `taskId/agentId/messageId`
    过滤、`reference`、`metadata` 和 `preview` 状态。
  - `GET /api/artifacts/:id` 增加 `expectedVersion` 和 `principalId`
    查询参数，返回 403/404/409 的明确合同。
- `web/modern/src/services/api.ts`
  - 新增 `normalizeMessage` 和 messages 查询参数构造。
- `web/modern/src/services/artifacts.ts`
  - 新增 `normalizeArtifact`，统一列表和详情字段形状。
- `web/modern/src/pages/Messages.tsx`
  - 增加任务、智能体、消息类型过滤，移除 mock 消息兜底。
- `web/modern/src/pages/Artifacts.tsx`
  - 使用 `artifactsApi` 读取真实数据，支持 URL `artifactId/expectedVersion`
    自动定位预览。
- `web/modern/src/components/artifacts/ArtifactPreview.tsx`
  - 展示引用、版本、任务、消息元数据和错误态。
- `web/modern/src/components/messages/MessageItem.tsx`
  - 展示消息携带的工件引用，并跳转到工件页定位。
- `web/modern/src/components/tasks/TaskDetailModal.tsx`
  - 工件点击跳转到 `/artifacts?artifactId=...&expectedVersion=...`。

## 验证

- `bun test test/platform/message_artifact_inspector.test.ts test/web/message-artifact-inspector.test.js`
  - 初版 8/8 passed
  - 审查修复后 11/11 passed
- `npm run type-check`
  - passed
- `npm run build --prefix web/modern`
  - passed
- `git diff --check`
  - passed

## 2026-07-04 审查失败项修复记录

- 修复 `GET /api/messages` 归一化：
  - 返回 `contentPreview`，`content` 仅作为兼容预览别名。
  - 不再在缺少 `text/content/message` 时把整个 payload 序列化为正文。
  - 递归脱敏 `content/blob/base64/text/data/raw/message/body/buffer/bytes`
    等字段，工件全文仍只能通过 `/api/artifacts/:id` 读取。
- 修复工件详情失败态：
  - 非 2xx API 响应保留后端错误体。
  - 列表中已有该工件时，也会把后端 `preview.status` 覆盖到
    `selectedArtifact.preview`。
  - 预览组件优先展示 `missing` 和 `conflict`，避免被通用错误文案挡住。
- 补充行为测试：
  - 平台测试覆盖 `artifact.content/blob/base64` 和嵌套 `data/raw` 不通过
    `/api/messages` 泄露。
  - Web 测试覆盖消息归一化不保留原始 payload，以及 `forbidden/missing/conflict`
    状态合并。
- 状态更新：
  - `m1-004` 保持 `completed`。
  - `test_status` 为 `passed`。
  - `audit_status` 已重置为 `pending`。
  - `audit_notes` 为“修复后等待重新审查”。

## Live 边界

- 权限检查沿用当前工件 meta 中的最小 `acl.read`
  合同；没有完整登录态主体解析，本轮用 `principalId` 查询参数表达主体。
- 版本冲突基于工件引用的 `expectedVersion` 和当前元数据 `version` 比对。
- 消息数据来自 HTTPServer 当前内存缓存和 runtimeDir 下
  `web/messages/*.jsonl`，不会回退到前端 mock。
- 本轮没有启动真实 LLM 出网任务；用户可见验证通过服务级和前端构建/源码合同测试覆盖。

## 剩余风险

- 旧 `/api/messages/:taskId` 仍保留原响应形状，统一查询建议使用
  `/api/messages?taskId=...`。
- 完整 RBAC、登录态主体和下载接口不在 M1-004 范围内。
- 工件图片预览以 base64 data URL 返回，较大图片后续可改为流式或静态文件 URL。
