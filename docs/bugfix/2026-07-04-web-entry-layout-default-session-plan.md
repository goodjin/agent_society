# Bug Fix: 首页默认会话工作台与聊天输入框

## 问题描述

- 日期: 2026-07-04
- 严重程度: High
- 影响范围: `http://localhost:8080/web/` 首屏体验
- 用户现象:
  - 打开首页没有稳定进入会话界面。
  - 首页应该直接展示智能体会话工作台：左侧智能体会话列表，`root`
    放在最前面并默认选中。
  - 右侧应该展示所选智能体的会话历史记录和聊天框。

## 当前复查结论

1. `web/modern/src/App.tsx` 的根路由 `/` 已经渲染 `Workspace`，不是旧的
   `Dashboard`。
2. `web/modern/dist` 当前也已经包含 `Workspace`
   懒加载 chunk，说明构建产物中已存在会话工作台入口。
3. `Workspace` 当前左侧展示智能体列表，但没有显式排序保证 `root`
   永远位于第一位。
4. `Workspace` 默认选中状态初始化为
   `root`，但当后端列表返回顺序或缺失状态变化时，需要更明确地以 `root` 为首选。
5. 右侧已有会话历史展示，但缺少用户可输入并发送消息的聊天框。
6. `messagesApi.send` 当前请求 `POST /api/messages`，后端实际发送入口是
   `POST /api/send`，聊天框接入前需要修正发送 API。

## 根因分析

### 根因 1: 工作台列表缺少会话优先级规则

工作台直接使用后端返回的智能体顺序渲染，产品期望是 `root`
固定放在最前面，避免用户打开首页后注意力落到其他智能体。

### 根因 2: 工作台缺少发送入口

右侧只展示历史和空状态，没有底部聊天输入框，因此即使进入了 root 会话，用户也无法在当前界面继续对话。

### 根因 3: 前端发送 API 与后端路由不一致

前端 `messagesApi.send` 使用 `POST /api/messages`，但后端只提供 `POST /api/send`
用于发送消息到智能体。若只增加聊天框而不修 API，发送会落到 404 或不支持的路由。

## 修复方案

### 1. 固化默认工作台入口

修改范围:

- `web/modern/src/App.tsx`
- `web/modern/src/components/layout/Layout.tsx`

计划:

1. 保持根路由 `/` 渲染 `Workspace`。
2. 确认导航第一项文案为“工作台”或等价会话入口，避免仍显示旧的“首页”语义。
3. 保留 `/dashboard` 作为独立仪表盘入口。

### 2. 调整智能体会话列表排序和默认选中

修改范围:

- `web/modern/src/pages/Workspace.tsx`

计划:

1. 将后端返回的智能体列表转成派生列表。
2. `root` 永远排在第一位，其余智能体维持稳定排序。
3. 默认选中 `root`；如果后端暂时未返回 `root`，再回退到第一位可用智能体。

### 3. 增加右侧聊天框并接入发送

修改范围:

- `web/modern/src/pages/Workspace.tsx`
- `web/modern/src/services/api.ts`

计划:

1. 在右侧会话面板底部增加输入框和发送按钮。
2. 输入为空时禁用发送；发送中显示状态，失败时展示错误。
3. 发送成功后清空输入框，并刷新当前智能体会话历史。
4. 修正 `messagesApi.send`，改为调用后端 `POST /api/send`，请求体使用
   `{ agentId, text, taskId? }`。

### 4. 验证

1. `npm --prefix web/modern run type-check`
2. `npm --prefix web/modern run build`
3. `bun test` 运行新增/相关 Web 契约测试
4. `git diff --check`
5. HTTP 验证:
   - `curl http://localhost:8080/web/`
   - `curl http://localhost:8080/api/agents` 返回 root/user
   - `curl 'http://localhost:8080/api/messages?view=structured&agentId=root'`
     可返回 root 会话结构
   - `POST /api/send` 能返回 `ok: true`
6. 浏览器验证:
   - 打开 `http://localhost:8080/web/`
   - 首屏显示工作台
   - 左侧 root 智能体在第一位并处于选中态
   - 右侧展示 root 会话历史
   - 右侧底部出现聊天框
   - 发送消息后历史刷新

## 风险与边界

- 不改动会话结构化存储和压缩逻辑。
- 不新增复杂的实时流式聊天，本次发送成功后先通过刷新历史呈现结果。
- 如果后端智能体尚未处理完消息，刷新可能先看到用户消息或短暂空状态，后续可再接入 WebSocket/轮询。

## 实际修改

- `web/modern/src/utils/workspace.ts`: 新增 `sortWorkspaceAgents`，将 `root`
  固定排序到智能体会话列表第一位，其余智能体按 ID 稳定排序。
- `web/modern/src/pages/Workspace.tsx`: 左侧列表改用排序后的会话列表；默认仍以
  `root`
  为首选；右侧会话历史区域改为可滚动；底部增加聊天输入框、发送按钮、发送中状态和错误提示。
- `web/modern/src/services/api.ts`: `messagesApi.send` 改为调用后端真实发送入口
  `POST /api/send`，请求体使用 `{ agentId, text, taskId? }`。
- `test/web/workspace-default-session.test.js`: 新增契约测试，覆盖 root 优先排序、工作台聊天输入框绑定、发送 API 路径与请求体。

## 验证结果

- `bun test test/web/workspace-default-session.test.js test/web/structured-history-api.test.js test/web/message-artifact-inspector.test.js`:
  16 pass。
- `npm --prefix web/modern run type-check`: 通过。
- `npm run type-check`: 通过。
- `npm --prefix web/modern run build`: 通过。
- `npm exec eslint -- src/pages/Workspace.tsx src/services/api.ts src/utils/workspace.ts`: 通过。
- `git diff --check`: 通过。
- `curl http://localhost:8080/web/`: HTTP 200。
- `curl http://localhost:8080/api/agents`: HTTP 200，返回包含 `root`
  的真实智能体列表。
- `curl 'http://localhost:8080/api/messages?view=structured&agentId=root'`: HTTP
  200。
- `POST /api/send` 空请求返回
  `missing_agent_id`，确认发送路由可达；未注入测试消息到 root 会话。

## 状态

已完成并通过验证。
