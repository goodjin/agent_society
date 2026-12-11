# GAP-008 工件引用合同计划

## 范围

明确 artifact reference 数据结构和跨智能体传递方式，覆盖 `FR-008`、`AC-008-02`。

## 非范围

- 不重建工件存储系统。
- 不实现大型文件传输优化。
- 不新增外部对象存储。

## 涉及文件

- `src/platform/services/artifact/artifact_store.ts`
- `src/platform/services/artifact/artifact_manager.ts`
- `src/platform/runtime/tool_executor.ts`
- `test/platform/artifact_store.test.js`
- `test/platform/artifact_manager.test.js`
- `test/prd/artifact_reference_acceptance.test.ts`

## 任务步骤

- `T-01` 定义 artifact
  reference 字段：id、type、owner/task、version、contentType、size 等。
- `T-02` 明确消息传递时只传引用和必要元数据。
- `T-03` 补接收方通过引用读取授权工件的测试。
- `T-04` 补不存在、无权限、版本冲突等失败路径。

## 验收标准

- 端到端测试能证明传引用不传全文。
- 引用结构能支持文本和二进制工件。
- 无权限或错误引用返回明确错误。

## 验证命令

- `bun test test/platform/artifact_store.test.js`
- `bun test test/platform/artifact_manager.test.js`
- `bun test test/prd/artifact_reference_acceptance.test.ts`
- `npm run test:prd`

## 回滚/风险

- 回滚方式：恢复 artifact contract 和相关测试。
- 风险：如果旧调用方依赖全文传递，需要保留兼容路径或迁移说明。
