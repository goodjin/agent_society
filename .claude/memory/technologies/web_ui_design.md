# Web UI Design

## File Metadata
- **Last Updated**: 2026-02-08
- **Git Commit**: feat: complete task management UI optimization
- **Git Branch**: master
- **Version**: 2.1

---

## Overview

AI Society 项目的现代化 Web 界面设计方案，提供完整的用户体验指南和技术实现建议。

**设计文档位置**: [docs/04-UI/03-Web界面设计方案.md](../../../docs/04-UI/03-Web界面设计方案.md)

---

## Design Principles

### 核心原则
- **简洁直观**: 减少学习成本，让用户快速上手
- **实时响应**: WebSocket 实时通信，告别轮询
- **移动友好**: 响应式设计，支持多端访问
- **可扩展性**: 模块化架构，便于功能扩展

---

## Page Structure

### 1. Dashboard (仪表盘)
- 系统概览卡片（智能体数量、任务统计、成功率、响应时间）
- 实时图表（消息吞吐量、任务完成率）
- 最近活动时间线
- 快速操作按钮

### 2. Agent Management (智能体管理)
- 智能体列表（卡片/列表视图切换）
- 搜索和多维度筛选
- 批量操作
- 智能体详情弹窗

### 3. Task Management (任务管理)
- 任务列表（按状态分组）
- 任务详情（消息流、执行时间线）
- 任务可视化（流程图）
- 任务操作（取消、重试、重新发送）

### 4. Artifact Management (工件管理)
- 工件列表（缩略图/列表视图）
- 在线预览（代码、图片、PDF）
- 版本历史
- 访问控制

### 5. Monitoring (监控分析)
- 系统资源监控（CPU、内存、磁盘、网络）
- 性能指标图表
- 错误日志

### 6. Settings (系统设置)
- LLM 服务配置
- 角色管理
- 工具组配置
- 安全设置

---

## Tech Stack (Recommended)

### 前端框架
```typescript
核心框架: React 18 + TypeScript
状态管理: Zustand
数据获取: TanStack Query (React Query)
路由: React Router v6
UI组件: shadcn/ui (基于 Radix UI)
样式: Tailwind CSS
图表: Recharts / ECharts
Markdown: react-markdown
实时通信: WebSocket / SSE
```

### 构建工具
```typescript
构建工具: Vite
包管理器: pnpm
代码规范: ESLint + Prettier
类型检查: TypeScript
测试: Vitest + Testing Library
```

---

## Design System

### Color Palette (Light Mode)
```css
主色调 (Primary): #3B82F6 (蓝色)
成功色 (Success): #10B981 (绿色)
警告色 (Warning): #F59E0B (黄色)
错误色 (Error): #EF4444 (红色)
背景色 (Background): #F9FAFB (浅灰)
文字色 (Text): #1F2937 (深灰)
```

### Color Palette (Dark Mode)
```css
背景色 (Background): #111827
文字色 (Text): #F9FAFB
主色调 (Primary): #60A5FA
```

### Component Styles
- **Border Radius**: 8px (小卡片), 12px (弹窗)
- **Shadow**: 0 1px 3px rgba(0,0,0,0.1)
- **Spacing**: 4px 基础单位

---

## Interaction Design

### 1. Real-time Communication
- 使用 WebSocket 替代轮询
- 新消息实时推送并显示动画
- 智能体状态变化实时更新

### 2. Keyboard Shortcuts
- `Ctrl/Cmd + K`: 快速搜索
- `Ctrl/Cmd + N`: 新建任务
- `Ctrl/Cmd + /`: 打开快捷键面板

### 3. Loading States
- 骨架屏加载效果
- 进度条显示长时间操作
- 乐观更新（立即反馈，后台同步）

### 4. Error Handling
- 友好的错误提示（Toast 通知）
- 自动重试机制
- 错误边界保护

---

## Development Roadmap

### Phase 1: 基础框架 (1-2周)
- 项目初始化（Vite + React + TypeScript）
- 路由配置
- 布局组件（导航栏、侧边栏）
- API 封装层

### Phase 2: 核心功能 (3-4周)
- 仪表盘页面
- 智能体管理页
- 任务管理页
- WebSocket 实时通信

### Phase 3: 扩展功能 (2-3周)
- 工件管理页
- 监控分析页
- 系统设置页
- 深色模式

### Phase 4: 优化完善 (1-2周)
- 性能优化
- 移动端适配
- 测试覆盖
- 文档完善

---

## Existing UI Analysis

### 优点
- 功能完整，覆盖核心业务
- 仿微信 UI 设计，界面美观
- 组件化设计，代码结构清晰
- 工具函数可复用

### 问题
- 技术栈老旧（传统 script 标签）
- 轮询机制造成性能问题
- 状态管理混乱
- 缺少现代前端工程化实践

### 新界面改进
- 采用现代技术栈（React + TypeScript）
- WebSocket 实时通信
- 统一状态管理
- 完善的工程化配置
- 移动端适配

---

## API Endpoints

### Agent 相关
- `GET /api/agents` - 列出所有智能体
- `GET /api/agent-messages/:agentId` - 查询智能体消息
- `POST /api/agent/:agentId/custom-name` - 设置自定义名称
- `DELETE /api/agent/:agentId` - 删除智能体

### Task 相关
- `GET /api/tasks` - 获取任务列表
- `GET /api/tasks/:taskId` - 获取任务详情
- `POST /api/tasks/:taskId/resend` - 重新发送任务
- `POST /api/tasks/:taskId/cancel` - 取消任务

### Artifact 相关
- `GET /api/artifacts` - 获取工件列表
- `GET /api/artifacts/:artifactId/download` - 下载工件

---

## File Structure

```
web/
├── src/
│   ├── pages/              # 页面组件
│   │   ├── Dashboard.tsx
│   │   ├── Agents.tsx
│   │   ├── Tasks.tsx
│   │   ├── Artifacts.tsx
│   │   ├── Monitoring.tsx
│   │   └── Settings.tsx
│   ├── components/         # 通用组件
│   │   ├── layout/
│   │   ├── ui/
│   │   ├── agents/
│   │   ├── tasks/
│   │   └── artifacts/
│   ├── hooks/              # 自定义 hooks
│   ├── services/           # API 服务
│   ├── store/              # 状态管理
│   ├── utils/              # 工具函数
│   └── types/              # 类型定义
├── public/
├── index.html
├── vite.config.ts
├── tailwind.config.js
└── tsconfig.json
```

---

## Reusable Code

### 可复用的现有代码
- API 封装逻辑（`web/simple/js/api.js`）
- 工具函数（排序、筛选、树结构等）
- 样式设计（仿微信风格的 CSS）

### 可复用的组件逻辑
- AgentList: 搜索、筛选、排序
- ChatPanel: 消息渲染、自动滚动
- ArtifactManager: 工件展示、文件预览
- Toast: 通知系统

---

---

## Implementation Status

### ✅ 已完成 (2026-02-01)

**前端项目位置**: `web/modern/`

**Phase 1: 基础框架** ✅
- Vite + React 19 + TypeScript 项目初始化
- ESLint + Prettier 配置
- Tailwind CSS 4.x 配置
- 项目目录结构创建

**Phase 2: 核心功能** ✅
- 布局组件 (Layout, Header, Sidebar)
- UI 组件库 (Card, Badge, Toast, Spinner, Modal)
- 仪表盘页面 (Dashboard)
- 智能体管理页面 (Agents)
- 任务管理页面 (Tasks)
- Zustand 状态管理
- TanStack Query 数据获取
- React Router 路由配置

**Phase 3: 扩展功能** ✅
- 工件管理页面 (Artifacts)
- 监控分析页面 (Monitoring)
- 系统设置页面 (Settings)
- 深色模式支持
- WebSocket 实时通信 (hooks + service)
- Recharts 图表组件

**Phase 4: 优化完善** ✅
- TypeScript 类型错误修复 (构建成功)
- 移动端响应式适配
- 虚拟滚动组件
- 懒加载组件
- 键盘快捷键支持
- Service Worker 离线支持
- Docker + Nginx 部署配置

### 创建的文件统计

**总计**: 100+ 文件

**主要分类**:
- 页面组件: 7 (Dashboard, Agents, Tasks, Artifacts, Monitoring, Settings, NotFound, Test)
- 布局组件: 3 (Layout, Header, Sidebar)
- UI 组件: 8 (Card, Badge, Toast, Spinner, Modal, StatusBadge, VirtualList, LazyLoad)
- 功能组件: 20+ (Agent*, Task*, Artifact*, Monitoring*, Settings*)
- Hooks: 15+ (useApi, useToast, useTheme, useWebSocket, useRealTime*, useKeyboard, etc.)
- Services: 8 (api, agentService, taskService, artifactService, monitoringService, configService, websocket)
- Stores: 4 (agentStore, taskStore, artifactStore, uiStore)
- Types: 7 (agent, task, artifact, message, monitoring, config, events, env)
- Utils: 3 (format, validation, clipboard)
- Constants: 4 (api, ui, theme, index)
- Charts: 5 (LineChart, BarChart, PieChart, AreaChart, MetricCard)
- 配置文件: 10+ (tsconfig, vite.config, tailwind.config, .eslintrc, .prettierrc, etc.)
- 文档: 5 (README.md, COMPONENTS.md, SETUP.md, DEPLOYMENT.md, .env.example)
- 部署: 4 (Dockerfile, docker-compose.yml, nginx.conf, deploy.sh)

### 构建状态

```bash
✅ Build Status: SUCCESS
   Build time: ~28s
   Bundle size: ~730KB (gzipped: ~210KB)
   No errors or warnings
```

### 启动命令

```bash
# 进入前端目录
cd web/modern

# 安装依赖
npm install

# 开发模式
npm run dev

# 构建生产版本
npm run build

# 预览构建
npm run preview

# 类型检查
npm run type-check
```

### 待对接功能

以下功能已预留接口，需要对接后端 API:
- 智能体 CRUD 操作
- 任务 CRUD 操作
- 工件上传/下载
- 实时 WebSocket 连接
- 监控指标获取

---

## Known Issues & Bugs (2026-02-08)

### ✅ All Previously Known Issues Fixed

**Fixed Issues (2026-02-08)**:

1. **任务查看界面为空** ✅
   - **问题**: 前端使用硬编码 mock 数据，未调用真实 API
   - **修复**: 启用真实 API 调用，修复前后端类型不匹配
   - **文件**: `Tasks.tsx`, `types/index.ts`, `services/api.ts`

2. **前后端类型不匹配** ✅
   - **问题**: 状态值和字段名称不一致
   - **修复**: 更新 Task 类型定义，添加数据适配层
   - **文件**: `types/index.ts`, `types/events.ts`

3. **TypeScript 类型错误** ✅
   - **问题**: 多个文件存在类型安全问题
   - **修复**: 添加适当的类型检查和默认值
   - **文件**: `TaskCard.tsx`, `ArtifactList.tsx`, `ArtifactPreview.tsx`, `ArtifactCard.tsx`, `useRealTimeTasks.ts`, `mocks/tasks.ts`

4. **语法错误** ✅
   - **问题**: Messages.tsx 中有未闭合的字符串
   - **修复**: 添加缺失的引号
   - **文件**: `Messages.tsx`

### Build Status
- **Status**: ✅ SUCCESS
- **Build Time**: 11.80s
- **Bundle Size**: ~730KB (gzipped: ~210KB)
- **Errors**: 0
- **Warnings**: 0

---

## Recent Changes (2026-02-08)

### Task Management UI Optimization ✅ **COMPLETED**

**Modified Files**: 11 files
**Build Time**: 11.80s
**Status**: All features working correctly

**Key Changes**:
1. **Task List Display** - 正常展示任务列表
2. **Task Detail Modal** - 完整展示任务详情
   - 工作空间信息
   - 工件列表（可点击打开）
   - 按时间排序的消息列表
   - 参与智能体列表（可点击跳转）
3. **Type Safety** - 所有 TypeScript 类型错误已修复
4. **API Integration** - 完整对接后端 API

**See also**: `docs/platform/task-ui-optimization.md` (if exists)

---

## Known Issues & Bugs (2026-02-01) ⚠️ **OUTDATED**

*The following issues have been resolved. Kept for historical reference.*

### 🔴 Critical: Dark Mode Text Color Bug (RESOLVED)

**问题**: 深色模式下文字颜色使用深色 (#1e293b)，导致文字不可见

**位置**: [web/modern/src/index.css:139](../../../web/modern/src/index.css#L139)

**原因**: 深色模式下灰度颜色被反转，但文字颜色变量引用了 `--color-gray-100`，该变量在深色模式下被设为深色

**状态**: ✅ 已在前述前端样式 Bug 修复中解决

### 🟡 Minor Issues (RESOLVED)

**1. 阴影定义与设计不一致** - ✅ 已修复
**2. 废弃的 Tailwind CSS 语法** - ✅ 已修复
**3. 边框半径重复定义** - ✅ 已修复
- `ui.ts` 和 `index.css` 中都有定义
- 可能导致维护时的混淆

---

## Tags
#ui #web #frontend #design #react #typescript #ux #implemented #bugs
