# GAP-008 工件引用合同执行结果

## 目标

对齐 PRD
`FR-008`、`AC-008-01`、`AC-008-02`：工件持久化后可通过稳定引用跨智能体传递，消息中只携带引用和必要元数据，不携带完整内容；接收方按引用和权限读取内容。

## 完成内容

- 在 `ArtifactStore` 中新增
  `getArtifactReference()`、`resolveArtifactReference()` 和
  `buildArtifactReference()`，引用对象包含
  `id`、`ref`、`type`、`name`、`ownerId`、`taskId`、`version`、`contentType`、`size`、`createdAt`
  等字段，且不包含 `content`。
- 在工件元数据中记录
  `contentType`、`size`、`version`、`ownerId`、`taskId`，覆盖文本、对象、图片和上传文件路径。
- 在 `ArtifactManager` 中新增
  `getArtifactReference()`、`serializeArtifactReferenceForMessage()`、`resolveArtifactReference()`，复用现有 ACL 执行授权读取。
- `put_artifact` 工具保留旧合同 `artifactIds` 和字符串 `artifactRef`，新增结构化
  `artifactReference` / `artifactReferences`，避免破坏旧调用方。
- `get_artifact`
  支持字符串引用和结构化引用对象，并对无权限和版本冲突返回明确错误。
- 新增 PRD 验收入口 `test/prd/artifact_reference_acceptance.test.ts`。

## 验收覆盖

- 引用传递不携带全文：`JSON.stringify(messagePayload)` 不包含原始内容。
- 接收方按引用读取授权工件：授予 `READ` 权限后可解析引用并读取内容。
- 失败路径：缺失引用返回 `null`，未授权读取抛出访问拒绝，版本不匹配抛出
  `artifact_version_conflict`。
- 文本和二进制引用元数据：平台测试覆盖文本工件、上传文件和 size/contentType 元数据。

## 验证命令

```bash
bun test test/platform/artifact_store.test.js
bun test test/platform/artifact_manager.test.js
bun test test/platform/tool_executor.test.js
bun test test/prd/artifact_reference_acceptance.test.ts
bun test test/platform/show_artifacts.test.js test/platform/artifact_content_router.test.js test/platform/artifact_binary_routing_integration.test.js
npm run test:prd
npm run type-check
```

当前结果：

- `artifact_store.test.js`: 29 pass
- `artifact_manager.test.js`: 61 pass
- `tool_executor.test.js`: 24 pass
- `artifact_reference_acceptance.test.ts`: 2 pass
- `show_artifacts` / `artifact_content_router` /
  `artifact_binary_routing_integration`: 65 pass
- `npm run test:prd`: 19 pass
- `npm run type-check`: pass

## 边界说明

- 本次不重建工件存储系统，不引入外部对象存储。
- `getArtifact()` 仍保持读取完整内容的兼容行为；跨智能体消息传递应使用
  `artifactReference`。
- API/UI 端的真实展示联调不在 GAP-008 范围内，后续如需可单独补浏览器级或 HTTP 级验收。
