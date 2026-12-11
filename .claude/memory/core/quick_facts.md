# Quick Facts

## File Metadata
- **Last Updated**: 2026-02-01
- **Git Commit**: feat: complete Web UI implementation
- **Git Branch**: feature/requirements-implementation
- **Version**: 1.3

---

## Key Architecture Facts

### Tool System
- **Location**: `src/platform/extensions/tool_group_manager.js`
- **Organization**: Tool groups (org_management, artifact, workspace, command, network, context, console)
- **Registration**: Through Runtime's tool registration mechanism

### Conversation Storage
- **Base Directory**: `agent-society-data/`
- **Conversation Manager**: `src/platform/services/conversation/conversation_manager.js`
- **Agent State**: `agent-society-data/state/agents/{agentId}/`
- **Format**: JSON files with auto-debounce save

### Agent System
- **Agent Class**: `src/agents/agent.js`
- **Agent Manager**: `src/platform/runtime/agent_manager.js`
- **Communication**: Async message passing
- **Context**: Minimized context per agent

---

## Recent Development

### Latest Features
- Message pagination loading for performance
- Incremental updater fixes
- Modern interface message loading optimization
- Performance optimization: removed visual effects
- **Web UI Complete Implementation** ✅ (2026-02-01)
  - Location: `web/modern/`
  - 100+ files created
  - Build Status: ✅ SUCCESS
  - 6 core pages: Dashboard, Agents, Tasks, Artifacts, Monitoring, Settings
  - Tech stack: React 19 + TypeScript + Zustand + TanStack Query + Recharts
  - Key features: WebSocket, responsive design, dark mode, PWA support

### Recent Test Fixes (2026-02-01)
- **UUID Validation**: Use `crypto.randomUUID()` instead of `TestHelpers.generateTestId()` for proper UUID format
- **fast-check API**: Use `fc.string({ minLength: 1, maxLength: n })` instead of non-existent `fc.nonEmptyString()`
- **Test Server JSON**: Always set `Content-Type: application/json` header in Response constructor
- **Bun Test Imports**: Include `beforeEach` in imports when using test hooks
- **Assertion Escaping**: Markdown output includes escaped quotes like `` `"value"` `` not `` `value` ``

---

## Tags
#quick-facts #architecture #storage #tools
