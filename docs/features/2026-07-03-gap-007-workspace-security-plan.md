# GAP-007 工作空间安全计划

## 范围

补任务工作区隔离、路径穿越、命令超时和白名单验收，覆盖 `FR-007`、`NFR-012`。

## 非范围

- 不实现完整容器沙箱。
- 不引入分布式工作区。
- 不扩展商业权限模型。

## 涉及文件

- `src/platform/services/workspace/workspace_manager.ts`
- `src/platform/services/workspace/command_executor.ts`
- `src/platform/runtime/tool_executor.ts`
- `test/platform/workspace_manager.test.js`
- `test/platform/command_executor.test.js`
- `test/prd/workspace_security_acceptance.test.ts`

## 任务步骤

- `T-01` 定义任务工作区边界和允许的路径解析规则。
- `T-02` 补路径穿越读写失败测试。
- `T-03` 补跨任务工作区访问失败测试。
- `T-04` 补命令超时、白名单或拒绝列表测试。

## 验收标准

- 越权文件访问失败且错误原因明确。
- 命令执行受超时和范围限制约束。
- 工作区安全测试纳入 PRD 验收入口。

## 验证命令

- `bun test test/platform/workspace_manager.test.js`
- `bun test test/platform/command_executor.test.js`
- `bun test test/prd/workspace_security_acceptance.test.ts`
- `npm run test:prd`

## 回滚/风险

- 回滚方式：恢复 workspace 和 command executor 相关改动。
- 风险：收紧命令执行可能影响现有示例；需要在测试中保留合法命令路径。
