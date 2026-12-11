# Bug Fix: 顶部标签导航与会话页对齐

## 问题描述

- 日期: 2026-07-05
- 严重程度: High
- 影响范围: `web/modern` 首屏布局和会话主界面
- 用户现象:
  - 当前界面左侧仍然是全局栏目导航。
  - 期望把左侧栏目改为页面上方的顶部标签。
  - 当前“工作台”应改名为“会话”。
  - 会话界面没有完全按要求实现，需要对比 `web/modern` 当前实现与目标形态的差异。

## 当前实现对比

### 1. 全局导航位置不一致

当前实现:

- `web/modern/src/App.tsx` 所有主要路由都包在 `Layout` 内。
- `web/modern/src/components/layout/Layout.tsx` 使用固定左侧 sidebar。
- sidebar 支持展开/收起，主内容通过 `ml-64` / `ml-16` 留出左侧空间。

目标形态:

- 左侧栏目取消。
- 全局栏目变成顶部水平标签。
- 主内容不再因为 sidebar 产生左边距。

差异:

- 现在仍是侧边栏信息架构，不是顶部标签信息架构。
- 当前页面可用宽度被左侧栏占用，会话页左右双栏空间被压缩。

### 2. “工作台”命名不一致

当前实现:

- `Layout.tsx` 导航第一项为 `工作台`，路径 `/`。
- `Workspace.tsx` 页面标题仍为 `工作台`。
- 页面副标题为 `智能体列表与 Root 会话`。

目标形态:

- 第一项应叫 `会话`。
- 根路由 `/` 仍可作为默认会话入口。
- 页面标题也应统一为 `会话`，避免用户看到“工作台”。

差异:

- 当前命名仍偏运营/管理台，没有直接表达“会话界面”。

### 3. 已存在但未使用的顶部导航实现

当前实现:

- `web/modern/src/components/layout/Header.tsx` 里存在顶部导航代码。
- 但 `App.tsx` 实际使用的是 `Layout.tsx`，没有使用 `Header.tsx`。
- `Header.tsx` 的导航第一项仍叫 `首页`，不是 `会话`。

目标形态:

- 顶部标签应成为当前主布局的一部分。
- 不应同时保留未使用的旧顶部导航和当前 sidebar 两套全局导航语义。

差异:

- 项目内存在两套布局方向，但当前生效的是 sidebar。

### 4. 会话页左侧内容语义不够准确

当前实现:

- `Workspace.tsx` 左侧标题是 `智能体`。
- 列表项显示智能体名称、ID、角色和状态。
- `root` 通过 `sortWorkspaceAgents` 固定第一。

目标形态:

- 左侧应是 `智能体会话列表`。
- `root` 放最前面，默认选中 root。
- 左侧列表表达的是“会话入口”，不是单纯智能体管理列表。

差异:

- 当前左侧数据基本接近，但标题和语义还偏“智能体列表”。

### 5. 会话页右侧内容接近但仍有界面差异

当前实现:

- 右侧展示所选智能体会话历史。
- 有结构化历史渲染和 legacy 消息列表 fallback。
- 底部已有聊天输入框。
- 发送成功后刷新当前会话历史。

目标形态:

- 右侧展示会话历史记录和聊天框。
- 聊天框应固定在右侧底部。
- 首屏应更像会话产品，而不是管理页中的一个卡片模块。

差异:

- 功能已接近目标，但页面外层标题、边框卡片和左侧 sidebar 仍让它看起来像管理后台。
- 会话列表标题、root 会话标题和空状态文案还需要统一为“会话”语义。

## 根因分析

### 根因 1: Layout 仍沿用管理后台 sidebar 模式

`Layout.tsx`
的设计是典型后台管理壳：固定侧栏、图标导航、内容区左边距。它不适合当前“会话是第一屏主工作流”的要求。

### 根因 2: Workspace 是在旧管理壳内补出来的会话页

`Workspace.tsx` 已经承载了会话列表和聊天，但仍放在管理壳下，顶部还保留页面标题
`工作台`，导致体验不像默认会话界面。

### 根因 3: 命名没有从“工作台”收敛到“会话”

路由和组件命名可以保留 `Workspace`，但用户可见文案应统一改成 `会话`。

## 修复方案

### 1. 将全局导航从左侧 sidebar 改为顶部标签

修改范围:

- `web/modern/src/components/layout/Layout.tsx`

计划:

1. 移除固定 sidebar 和折叠状态逻辑。
2. 在顶部渲染水平标签导航。
3. 第一项从 `工作台` 改为 `会话`，路径仍为 `/`。
4. 其他栏目保留为顶部标签：仪表盘、智能体、任务、消息、工件、监控、设置。
5. 主内容区移除 `ml-64` / `ml-16`，改为全宽布局。
6. 移动端顶部标签允许横向滚动，避免挤压换行。

### 2. 会话页面文案和结构对齐目标

修改范围:

- `web/modern/src/pages/Workspace.tsx`

计划:

1. 页面标题 `工作台` 改为 `会话`。
2. 副标题改为更直接的会话语义，例如
   `左侧选择智能体会话，右侧查看历史并继续输入`。
3. 左侧栏标题从 `智能体` 改为 `智能体会话`。
4. 右侧 root 标题统一为 `root 会话`。
5. 保留 root 排序、默认选中、会话历史和聊天框逻辑。

### 3. 清理或避免 Header 语义冲突

修改范围:

- `web/modern/src/components/layout/Header.tsx` 或保留不动但不接入

计划:

1. 本次优先改当前生效的 `Layout.tsx`。
2. 如果测试或代码引用 `Header.tsx`，只同步第一项文案为
   `会话`，避免未来接入时再次出现“首页”。
3. 不引入第二套顶部导航组件，避免双导航。

### 4. 测试与验证

计划新增或更新测试:

- 新增 `test/web/top-tabs-session-layout.test.js`。
- 验证 `Layout.tsx` 不再包含 `aside` / `ml-64` / `ml-16` sidebar 模式。
- 验证导航包含 `会话` 且路径为 `/`。
- 验证 `Workspace.tsx` 页面标题和左侧标题改为会话语义。

验证命令:

1. `bun test test/web/top-tabs-session-layout.test.js test/web/workspace-default-session.test.js`
2. `npm --prefix web/modern run type-check`
3. `npm --prefix web/modern run build`
4. `npm exec eslint -- src/components/layout/Layout.tsx src/pages/Workspace.tsx`
5. `git diff --check`
6. HTTP 验证 `curl http://localhost:8080/web/`

## 风险与边界

- 本次只改 `web/modern` 当前生效布局，不改后端会话接口。
- 不改变路由路径，`/` 仍是默认会话入口。
- 不重构 `Workspace` 的消息加载和发送逻辑。
- 顶部标签会增加横向空间压力，移动端用横向滚动处理。

## 实际修改

- `web/modern/src/components/layout/Layout.tsx`: 移除固定左侧 sidebar、折叠状态和主内容左边距，改为顶部水平标签导航；第一项为
  `会话`，路径仍为 `/`。
- `web/modern/src/pages/Workspace.tsx`: 页面标题改为
  `会话`，副标题改为会话语义；左侧标题改为 `智能体会话`；root 标题改为
  `root 会话`；容器高度适配顶部标签布局。
- `web/modern/src/components/layout/Header.tsx`: 同步未接入顶部 Header 的第一项文案为
  `会话`，并修复在线状态初始化的 lint 问题。
- `test/web/top-tabs-session-layout.test.js`: 新增顶部标签布局和会话文案契约测试。

## 验证结果

- `bun test test/web/top-tabs-session-layout.test.js test/web/workspace-default-session.test.js`:
  5 pass。
- `npm --prefix web/modern run type-check`: 通过。
- `npm run type-check`: 通过。
- `npm exec eslint -- src/components/layout/Layout.tsx src/components/layout/Header.tsx src/pages/Workspace.tsx`: 通过。
- `npm --prefix web/modern run build`: 通过。
- `git diff --check`: 通过。
- `curl http://localhost:8080/web/`: HTTP 200。

## 状态

已完成并通过验证。
