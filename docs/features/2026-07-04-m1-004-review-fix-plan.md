# M1-004 代码审查失败项修复计划

## 范围

- 修复 `GET /api/messages` 暴露原始 payload 和工件全文的合同缺口。
- 修复工件详情失败时前端丢失 `preview.status` 的展示缺口。
- 补充可执行测试覆盖 payload 脱敏，以及 forbidden/missing/conflict 预览状态。

## 不在范围

- 不做 M1-003 控制动作。
- 不做 M1-005 上下文或记忆面板。
- 不重构完整 RBAC、登录态主体或工件下载流。

## 执行步骤

1. 后端消息观察器只返回 `contentPreview`、安全 `payload` 摘要和
   `artifactReferences`，递归移除 `content/blob/base64/text/data/raw/message`
   等大对象或正文键。
2. 前端 API
   request 在非 2xx 响应中保留错误体，Artifacts 页面在已有列表项时也覆盖
   `selectedArtifact.preview`。
3. 平台和 Web 测试改为行为断言，覆盖泄露回归和三类预览错误态。
4. 运行指定验证命令后更新 M1-004 状态和结果文档，再提交推送。
