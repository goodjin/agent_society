# Memory Index

## File Metadata
- **Last Updated**: 2026-02-01
- **Git Commit**: fix: complete all frontend style bug fixes
- **Git Branch**: feature/requirements-implementation
- **Version**: 1.3

---

## Memory Structure

### Core Files
- [user_profile.md](../core/user_profile.md) - User preferences and coding style
- [project_overview.md](../core/project_overview.md) - Project information and goals
- [quick_facts.md](../core/quick_facts.md) - Key architecture facts

### Technology Files
- [tool_system.md](../technologies/tool_system.md) - Tool system architecture and usage
- [conversation_system.md](../technologies/conversation_system.md) - Conversation management
- [agent_system.md](../technologies/agent_system.md) - Agent lifecycle and behavior
- [task_recovery.md](../technologies/task_recovery.md) - Task recovery problem analysis
- [task_recovery_implementation.md](../technologies/task_recovery_implementation.md) - Task recovery implementation design
- [task_recovery_detailed.md](../technologies/task_recovery_detailed.md) - Detailed design: persistence timing, deduplication, and UI
- [message_deduplication.md](../technologies/message_deduplication.md) - Message deduplication mechanism (no time-based filtering)
- [task_state_model.md](../technologies/task_state_model.md) - Enhanced task state model and checkpoint/resume mechanism
- [task_state_model_v3.md](../technologies/task_state_model_v3.md) - **通用任务状态模型**（推荐使用）⭐
- [web_ui_design.md](../technologies/web_ui_design.md) - Web 界面设计方案（React + TypeScript）
- [frontend_bugs.md](../technologies/frontend_bugs.md) - 前端样式Bug分析和修复计划 🆕

### Domain Files
- [data_storage.md](../domains/data_storage.md) - Storage architecture and patterns
- [architecture.md](../domains/architecture.md) - System design principles
- [async_messaging.md](../domains/async_messaging.md) - Message passing patterns

---

## Recent Topics

### Task Recovery Problem Analysis (2026-01-29)
- **Issue**: Tasks don't resume after system restart
- **Root Cause**: MessageBus is in-memory only, not persisted
- **Impact**: Lost pending messages, incomplete task state recovery
- **Solution Design**: Message queue persistence + task state tracking
- Location: [task_recovery.md](../technologies/task_recovery.md)

### Tool System Extension (2026-01-29)
- Adding conversation history query tool
- Location: `src/platform/extensions/`
- Integration with tool_group_manager.js

### Web UI Design (2026-02-01)
- **Design Document**: [docs/04-UI/03-Web界面设计方案.md](../../../docs/04-UI/03-Web界面设计方案.md)
- **Tech Stack**: React 18 + TypeScript + Zustand + shadcn/ui
- **Key Features**:
  - Dashboard with real-time monitoring
  - Agent management with search/filter
  - Task management with visualization
  - Artifact management with preview
  - System monitoring dashboard
  - Settings management
- **Improvements**:
  - WebSocket real-time communication
  - Responsive design (mobile support)
  - Dark mode support
  - Global keyboard shortcuts
  - Virtual scrolling for performance

### Frontend Style Bug Fixes (2026-02-01) ✅ COMPLETED
- **Issue**: 31 个前端样式问题被发现
- **Plan Document**: [docs/tasks/p2-extensions/030-frontend-style-bug-fixes.md](../../../docs/tasks/p2-extensions/030-frontend-style-bug-fixes.md)
- **Critical Issues** (9):
  - 深色模式主色调反转 (theme.ts:83-92)
  - 侧边栏边距硬编码风险
  - 对比度不足
  - 状态颜色命名混乱
  - 圆角值不一致
  - Z-Index 混乱
- **Fix Phases**: 5 个阶段，预计 10-15 天

---

## Tags
#index #memory #structure #topics
