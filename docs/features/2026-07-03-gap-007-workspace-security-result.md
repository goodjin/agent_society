# GAP-007 工作空间安全结果

## 交付范围

- 收紧 `WorkspaceManager`
  的相对路径解析，拒绝路径穿越、绝对路径和无效路径，并返回明确错误码。
- 保持 `bindWorkspace` / `assignWorkspace`
  对显式 workspacePath 的兼容，同时限制 workspaceId 只能作为直接工作区标识。
- 收紧 `CommandExecutor`：
  - 命令解析为 argv 并使用 `spawn(..., { shell: false })`
    执行，不再交给 shell 解释。
  - `cwd` 只能是工作空间内相对路径。
  - 命令必须在 allow list 内，deny list 命中会明确失败。
  - 命令参数拒绝绝对路径和 `..` 路径逃逸。
  - 禁止 `cd`
    改变 shell 上下文，并禁止重定向、管道、后台执行、heredoc 和命令替换等 shell 控制符。
  - 不把 `node`、`python`、`bun`、`npm`、`docker`
    等通用解释器/包管理/容器入口列为安全命令，避免代码字符串或脚本绕过路径校验。
  - 超时返回 `command_timeout`，并尽量终止子进程。
- `run_command` 工具新增相对 `cwd` 参数并传给命令执行器。
- 新增 PRD 验收
  `test/prd/workspace_security_acceptance.test.ts`，覆盖任务工作区文件隔离、跨任务 workspaceId 注入失败、命令 cwd/白名单/超时，以及
  `cd .. && ...`、shell 重定向、解释器内联执行、shell 引号拼接和 `sort/uniq`
  路径参数绕过回归。
- 对齐历史平台测试导入路径和已变化的工作区创建语义。

## 覆盖的验收项

- `FR-007`：标记为 `pass`。
- `AC-007-01`：标记为
  `pass`，直接覆盖当前任务工作区读写、路径穿越拒绝、绝对路径拒绝和 workspaceId 注入不生效。
- `AC-007-02`：标记为
  `pass`，直接覆盖工作区 cwd 执行、非法 cwd、非法命令、路径参数逃逸、`cd`
  上下文逃逸、重定向写出、解释器内联执行拒绝、shell 引号拼接拒绝、`sort/uniq`
  路径逃逸拒绝和超时结果。

## 明确未覆盖

- 不声明容器级沙箱。
- 不声明 `run_javascript` 的危险 API、网络或文件系统全量沙箱完成。
- 不覆盖命令输出截断策略。
- 不覆盖真实操作系统权限模型或多用户权限隔离。

## 验证命令

以下命令已执行通过：

```bash
bun test test/platform/workspace_manager.test.js              # 12 pass
bun test test/platform/command_executor.test.js              # 13 pass
bun test test/prd/workspace_security_acceptance.test.ts      # 2 pass
npm run test:prd                                             # 17 pass
npm run type-check                                           # pass
```
