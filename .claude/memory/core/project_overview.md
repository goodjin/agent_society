# Project Overview

## File Metadata

- **Last Updated**: 2026-02-14
- **Git Commit**: docs: update architecture v2.8 - ID design, fault recovery,
  testing strategy
- **Git Branch**: master
- **Version**: 3.3
- **Maintainer**: cat

---

## Project Information

### Basic Info

- **Name**: Agent Society
- **Type**: Multi-Agent Collaboration Framework
- **Language**: zh-CN (中文)
- **Description**: 基于大语言模型的自组织多智能体协作框架，系统只提供能力，不提供组织社会规则

---

## Technical Stack

### Primary Technologies

- **Language**: JavaScript/TypeScript (Node.js, supports Bun)
- **Architecture**: Event-driven, async message passing
- **Storage**: File system (JSON), memory storage (Map)
- **Module System**: ES modules, modular design (<500 lines per file)

### Core Architecture Layers

- **core**: System kernel (runtime, agent society)
- **services**: Business logic (conversation, artifact, workspace)
- **runtime**: Execution environment (agent manager, task scheduler)
- **utils**: Helper utilities
- **extensions**: Tool system (tool groups, command execution)

---

## Current Goals

### Active Goals

10. **架构文档更新 (v3.0)** ✅ **COMPLETED** (2026-02-14)
    - Description: 架构评审后更新架构总览文档
    - Status: **Completed**
    - Priority: High
    - Summary:
      - ✅ 新增ID设计规范（缩写前缀+数字递增，如 task:00001）
      - ✅ 新增故障恢复机制（各模块内部处理恢复逻辑）
      - ✅ 新增测试策略（单元测试/集成测试/端到端测试）
      - ✅ 更新状态管理子系统（批量持久化优化）
      - ✅ 更新日志子系统（按天轮转/LLM详细日志/ID追踪/UI查看器）
      - ✅ 移除权限模型和监控指标（暂不需要）
      - ✅ 新增角色管理子系统（JSON角色定义/UI管理）
      - ✅ 智能体增加姓名展示，创建智能体必须绑定角色
      - ✅ 新增配置系统设计（LLM配置从~/.llm.json读取，应用配置管理权重和启用）
    - Location: `docs/architecture/00-架构总览.md`

11. **架构文档更新 (v2.3)** ✅ **COMPLETED** (2026-02-14)
    - Description: 更新架构总览文档，新增服务子系统章节
    - Status: **Completed**
    - Priority: High
    - Summary:
      - ✅ 新增服务子系统章节（统一文件系统存储/LLM多模型/会话管理）
      - ✅ 每个服务对应一个服务子系统
      - ✅ 明确服务层属于基础设施服务
    - Location: `docs/architecture/00-架构总览.md`

12. **所有任务文档系统实现** ✅ **COMPLETED** (2026-02-13)
    - Description: 按照 docs/tasks/ 目录下 64 个任务文档，逐个实现所有功能模块
    - Status: **Completed**
    - Priority: High
    - Summary:
      - ✅ LLM 调用流程设计 (01-01 到 01-08) - 8 个任务
      - ✅ 上下文管理机制 (02-01 到 02-08) - 8 个任务
      - ✅ 工具调用系统 (03-01 到 03-10) - 10 个任务
      - ✅ Root 智能体设计 (04-01 到 04-10) - 10 个任务
      - ✅ 任务系统设计 (05-01 到 05-08) - 8 个任务
      - ✅ 消息系统设计 (06-01 到 06-06) - 6 个任务
      - ✅ 角色系统设计 (07-01 到 07-06) - 6 个任务
      - ✅ 智能体系统设计 (08-01 到 08-06) - 6 个任务
      - ✅ 工作空间系统设计 (09-01 到 09-03) - 3 个任务
      - ✅ 提示词系统设计 (10-01 到 10-06) - 6 个任务
    - 实现方式：
      - 使用子代理（Subagent）并行执行任务
      - 每个任务完成后提供详细实现报告
      - 所有核心功能都实现了单元测试
    - 核心组件：
      - LlmClient, RetryPolicy, ConcurrencyManager
      - ConversationStore, TokenCounter, ContextOptimizer, CompressionEngine
      - 18 个核心工具定义，ToolGroupManager, ToolPermissionChecker
      - RootAgent, TaskClassifier, TaskDispatcher, TaskBriefBuilder
      - MessageRouter, MessageQueue, MessageStore, PermissionChecker
      - RoleManager, RoleGrowthManager, CapabilitySystem
      - AgentStore, AgentLifecycle, MessageHandler
      - WorkspaceManager, FileOperations, CommandExecutor
      - PromptManager, PromptStore, PromptBuilder, PromptVariables
      - PromptVersionManager, PromptLoader

13. **架构设计任务拆分** ✅ **COMPLETED** (2026-02-12)
    - Description: 将架构设计文档拆分成独立的开发任务
    - Status: **Completed**
    - Priority: High
    - Summary:
      - ✅ 拆分了 4 个架构文档
      - ✅ 创建了 36 个独立任务
      - ✅ 任务文档存放到 docs/tasks/ 目录
      - ✅ 任务编号格式：架构文档编号+数字编号-架构文档名称.md
    - 任务分布：
      - 01-LLM调用流程设计：8 个任务 (01-01 到 01-08)
      - 02-上下文管理机制：8 个任务 (02-01 到 02-08)
      - 03-工具调用系统：10 个任务 (03-01 到 03-10)
      - 04-Root智能体设计：10 个任务 (04-01 到 04-10)
    - 任务特点：
      - 每个任务保持精简，聚焦单一功能
      - 可独立开发
      - 可独立测试验证
      - 明确的依赖关系
    - Location: `docs/tasks/`
14. **工件管理器系统** ✅ **COMPLETED** (2026-02-12)
    - Description: 实现完整的工件管理系统，包括统一管理器、REST API 和前端集成
    - Status: **Completed**
    - Priority: High
    - Implementation:
      - ✅ ArtifactManager: 统一工件管理器服务
      - ✅ 完整 REST API: POST/PUT/DELETE 端点
      - ✅ 版本控制 API: 版本历史、创建新版本、回滚
      - ✅ 访问控制 API: ACL 管理
      - ✅ 依赖管理 API: 依赖关系查询和添加
      - ✅ 前端 API 服务: artifacts.ts 和 TanStack Query hooks
      - ✅ Artifacts 页面改造: 集成真实 API
      - ✅ 单元测试: 58 个测试全部通过
    - Files Created:
      - `src/platform/services/artifact/artifact_manager.ts`
      - `web/modern/src/services/artifacts.ts`
      - `web/modern/src/hooks/useArtifacts.ts`
      - `test/platform/artifact_manager.test.js`
    - Files Modified:
      - `src/platform/services/http/http_server.ts` - 添加 API 端点
      - `src/platform/services/artifact/index.ts` - 导出 ArtifactManager
      - `web/modern/src/services/api.ts` - 导出 request 函数
      - `web/modern/src/pages/Artifacts.tsx` - 集成真实 API
      - `web/modern/src/components/artifacts/ArtifactFilter.tsx` - 添加刷新按钮
    - Test Status: ✅ 58 pass / 0 fail (522ms)

15. **前端样式Bug修复** ✅ **COMPLETED**
    - Description: 修复前端实现中的样式计算错误、设计不一致和可访问性问题
    - Status: **Completed**
    - Priority: High (P1)
    - Summary Document: `docs/tasks/p2-extensions/030-frontend-fixes-summary.md`
    - Issues Fixed: 25 个问题
    - Files Modified: 20 个文件
    - Build Status: ✅ SUCCESS (9.25s)
    - Key Fixes:
      - 深色模式主色调反转 (theme.ts)
      - 侧边栏边距硬编码 (Layout.tsx)
      - 状态颜色命名重构 (theme.ts)
      - 圆角值统一 (theme.ts, index.css, tailwind.config.js)
      - 对比度改进 (AgentCard.tsx)
      - Z-Index 系统一致化 (index.css)
      - 颜色盲友好状态指示 (StatusBadge.tsx)
      - Modal 焦点陷阱 (Modal.tsx)

16. **任务恢复机制** ✅
    - Description: 实现系统重启后任务自动继续执行
    - Status: **Completed**
    - Priority: High
    - Implementation:
      - ✅ MessageStore: 消息队列持久化
      - ✅ ProcessedMessageTracker: 消息去重机制
      - ✅ TaskStateManager: 通用任务状态模型
      - ✅ MessageBus.restore(): 消息队列恢复
      - ✅ Runtime 集成: 启动时自动恢复
      - ✅ 基础测试通过
    - Files:
      - `src/platform/services/message/message_store.js`
      - `src/platform/services/message/processed_message_tracker.js`
      - `src/platform/services/task/task_state_manager.js`
      - Modified: `message_bus.js`, `runtime.js`

17. **扩展工具系统** ✅
    - Description: 添加查询智能体历史会话记录的工具
    - Status: **Completed**
    - Priority: High
    - Implementation:
      - Added `get_conversation_history` tool (memory-based)
      - Added `get_conversation_stats` tool (memory-based)
      - Added `read_agent_history` tool (disk-based, supports cross-agent
        queries)
      - Added `list_available_conversations` tool (discover agent history files)
      - All registered to `context` tool group
      - Full test coverage (21/21 tests passing)

18. **性能优化** ✅
    - Description: 增量更新、消息分页加载
    - Status: Completed
    - Priority: High

19. **Web 界面现代化改造** ✅
    - Description: 设计并实现现代化 Web 用户界面
    - Status: **Implementation Completed**
    - Priority: High
    - Location: `web/modern/`
    - Design Document: `docs/04-UI/03-Web界面设计方案.md`
    - Implementation:
      - ✅ Vite + React 19 + TypeScript 项目
      - ✅ 完整的 UI 组件库
      - ✅ 6 个核心页面（仪表盘、智能体、任务、工件、监控、设置）
      - ✅ Zustand 状态管理
      - ✅ TanStack Query 数据获取
      - ✅ WebSocket 实时通信
      - ✅ Recharts 图表组件
      - ✅ 移动端响应式适配
      - ✅ 深色模式支持
      - ✅ 键盘快捷键
      - ✅ Service Worker 离线支持
      - ✅ Docker + Nginx 部署配置
    - Build Status: ✅ SUCCESS (无错误)
    - Total Files: 100+ 文件

20. **Web 界面任务管理功能优化** ✅ **COMPLETED** (2026-02-08)
    - Description: 修复并优化任务查看界面的所有功能
    - Status: **Completed**
    - Priority: High
    - Files Modified: 8 个文件
    - Build Status: ✅ SUCCESS (11.80s)
    - Key Fixes:
      - ✅ 启用真实 API 调用（替代 mock 数据）
      - ✅ 修复前后端类型不匹配问题
      - ✅ 实现完整任务详情展示
      - ✅ 实现工件列表和打开功能
      - ✅ 实现按时间排序的消息列表
      - ✅ 实现智能体列表及点击跳转功能
      - ✅ 修复所有 TypeScript 类型错误
    - Modified Files:
      - `web/modern/src/types/index.ts` - 更新 Task 类型定义
      - `web/modern/src/services/api.ts` - 添加 tasksApi
      - `web/modern/src/pages/Tasks.tsx` - 启用 API 调用
      - `web/modern/src/components/tasks/TaskCard.tsx` - 适配新字段
      - `web/modern/src/components/tasks/TaskDetailModal.tsx` - 完整详情展示
      - `web/modern/src/components/tasks/TaskList.tsx` - 状态分组更新
      - `web/modern/src/components/tasks/TaskFilter.tsx` - 筛选器更新
      - `web/modern/src/components/tasks/TaskProgress.tsx` - 进度组件更新
      - `web/modern/src/types/events.ts` - 事件类型更新
      - `web/modern/src/hooks/useRealTimeTasks.ts` - 适配新字段
      - `web/modern/src/mocks/tasks.ts` - Mock 数据格式更新
    - Location: `web/modern/`
    - Design Document: `docs/04-UI/03-Web界面设计方案.md`
    - Implementation:
      - ✅ Vite + React 19 + TypeScript 项目
      - ✅ 完整的 UI 组件库
      - ✅ 6 个核心页面（仪表盘、智能体、任务、工件、监控、设置）
      - ✅ Zustand 状态管理
      - ✅ TanStack Query 数据获取
      - ✅ WebSocket 实时通信
      - ✅ Recharts 图表组件
      - ✅ 移动端响应式适配
      - ✅ 深色模式支持
      - ✅ 键盘快捷键
      - ✅ Service Worker 离线支持
      - ✅ Docker + Nginx 部署配置
    - Build Status: ✅ SUCCESS (无错误)
    - Total Files: 100+ 文件

---

## Recent Changes (2026-02-01)

### UI/UX Improvements ✅ **COMPLETED**

- **Web 界面完整实现** 🆕 **NEW**
  - 完整的 Web 界面设计文档 (`docs/04-UI/03-Web界面设计方案.md`)
  - 前端项目位置: `web/modern/`
  - 100+ 文件创建完成
  - 构建状态: ✅ SUCCESS
  - 主要功能:
    - 6 大核心页面（仪表盘、智能体、任务、工件、监控、设置）
    - 完整的 UI 组件库
    - WebSocket 实时通信
    - Recharts 数据可视化
    - 移动端响应式设计
    - 深色模式支持
    - Service Worker 离线支持
    - Docker + Nginx 部署配置

---

## Recent Changes (2026-01-29)

### New Features

- **任务恢复机制** 🆕 **NEW**
  - MessageStore: 消息队列持久化到 `state/messages.json`
  - ProcessedMessageTracker: 跟踪已处理消息，防止重复处理
  - TaskStateManager: 通用任务状态模型（8种核心状态 + 灵活进度跟踪）
  - 消息去重: 基于 messageId，不依赖时间戳
  - 断点续传: 检查点机制，支持从断点继续
  - 自动恢复: 启动时自动恢复未完成任务和消息队列

- **Memory-based Conversation Query Tools** (内存查询工具)

### New Features

- **Memory-based Conversation Query Tools** (内存查询工具)
  - `get_conversation_history`: 查询当前加载在内存中的会话历史
  - `get_conversation_stats`: 获取内存中的会话统计信息
  - Both tools support role filtering, time-range filtering, and pagination

- **Disk-based Conversation Query Tools** (磁盘查询工具) 🆕
  - `read_agent_history`: 从磁盘直接读取任意智能体的历史会话记录
    - 支持 JSON 和 JSONL 两种格式
    - 自动定位会话文件位置
    - 支持跨智能体查询（可以查询其他智能体的历史）
    - 支持分页、角色筛选、时间范围筛选
  - `list_available_conversations`: 列出系统中所有可用的智能体会话文件
    - 用于发现有哪些智能体的历史记录可以查询

### Key Improvements

- **Auto-discovery**: 自动识别会话文件格式（JSON/JSONL）
- **Cross-agent queries**: 智能体可以查询其他智能体的历史记录
- **Persistent access**: 即使智能体已结束，也可以查询其历史
- **Dual format
  support**: 支持 ConversationManager 的 JSON 格式和 HTTP 服务器的 JSONL 格式

### Test Coverage

- Added comprehensive test suite for conversation query tools
- All tests passing (21/21)
  - Memory-based tools: 11 tests
  - Disk-based tools: 10 tests
- Coverage includes: pagination, filtering, statistics, cross-agent queries,
  dual format support

---

## Tags

#project #overview #architecture #goals #multi-agent
