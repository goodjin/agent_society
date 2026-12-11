# Tool System

## File Metadata

- **Last Updated**: 2026-02-12
- **Git Commit**: feat: implement artifact manager system
- **Git Branch**: master
- **Version**: 1.2

---

## Overview

Agent Society 的工具系统提供能力扩展机制，系统只提供能力，不提供组织规则。

---

## Core Components

### Tool Group Manager

**Location**: `src/platform/extensions/tool_group_manager.js`

**Responsibilities**:

- 管理工具组（Tool Groups）
- 注册和卸载工具
- 权限控制
- 工具执行路由

### Built-in Tool Groups

| Tool Group       | Purpose                                | Permissions |
| ---------------- | -------------------------------------- | ----------- |
| `org_management` | 组织管理（创建岗位、智能体、发送消息） | Admin       |
| `artifact`       | 工件管理（存储、读取、展示）           | All agents  |
| `workspace`      | 工作空间工具（文件读写）               | All agents  |
| `command`        | 命令执行（终端、JS 代码）              | Restricted  |
| `network`        | HTTP 请求                              | All agents  |
| `context`        | 上下文管理（历史压缩、状态查询）       | All agents  |
| `console`        | 控制台调试输出                         | All agents  |

---

## Tool Definition Structure

```javascript
{
  name: 'tool_name',
  description: 'Tool description in Chinese',
  parameters: {
    type: 'object',
    properties: {
      param1: {
        type: 'string',
        description: 'Parameter description'
      }
    },
    required: ['param1']
  },
  handler: async (params, context) => {
    // Tool implementation
    return result;
  }
}
```

---

## Adding New Tools

### 1. Create Tool Implementation

在相应的服务模块中实现工具逻辑

### 2. Register to Tool Group

在 `tool_group_manager.js` 中注册工具：

```javascript
registerTool('tool_group_name', {
  name: 'new_tool',
  // ... tool definition
});
```

### 3. Set Permissions

配置工具的访问权限级别

### 4. Test Tool

通过 Runtime 测试工具执行

---

## Bug Fixes

### Bug: workspace_not_assigned Error (2026-01-31)

**Symptom**: 智能体调用文件操作工具（read_file, write_file,
list_files）时返回 "workspace_not_assigned" 错误，但智能体实际上有 taskId，工作空间目录也存在。

**Root Cause**: 在 2026-01-30 的工作空间优化中，将设计从"使用 Map 映射 taskId →
workspacePath"改为"直接计算路径"，但有两个方法没有更新：

1. **hasWorkspace()** (workspace_manager.js:265-267)：仍在检查已废弃的
   `_workspaces` Map，总是返回 false
2. **getWorkspacePath()** (workspace_manager.js:303-306)：仍在从 `_workspaces`
   Map 获取路径，总是返回 null

导致 `findWorkspaceIdForAgent()` 在 agent_manager.js:474 调用 `hasWorkspace()`
时失败，最终返回 null。

**Fix**:

1. **修复 hasWorkspace() 方法**：

```javascript
// 旧代码
hasWorkspace(workspaceId) {
  return this._workspaces.has(workspaceId);  // 总是返回 false
}

// 新代码
hasWorkspace(workspaceId) {
  const workspacePath = this.getWorkspacePath(workspaceId);
  return workspacePath !== null;
}
```

2. **修复 getWorkspacePath() 方法**：

```javascript
// 旧代码
getWorkspacePath(taskId) {
  const entry = this._workspaces.get(taskId);  // 总是返回 undefined
  return entry ? entry.workspacePath : null;
}

// 新代码
getWorkspacePath(taskId) {
  if (!taskId || typeof taskId !== "string") {
    return null;
  }
  const basePath = this._dataDir ?? "agent-society-data";
  return path.resolve(basePath, "workspaces", taskId);
}
```

**Verification**:

- 测试 taskId: 6c9ebd18-a3c7-4330-9150-a268946176a9
- hasWorkspace() 返回: true ✅
- getWorkspacePath() 返回:
  /Users/cat/gitee/agent_society/agent-society-data/workspaces/6c9ebd18-a3c7-4330-9150-a268946176a9
  ✅

**Related Files**:

- src/platform/services/workspace/workspace_manager.js (修复)
- src/platform/runtime/agent_manager.js (findWorkspaceIdForAgent 调用方)
- src/platform/runtime/tool_executor.js (文件操作工具使用)

**Lessons Learned**: API 重构时必须：

1. 搜索所有调用点（不仅限于方法调用者，还包括依赖该方法的其他方法）
2. 检查方法间的依赖关系（hasWorkspace 依赖 getWorkspacePath）
3. 运行实际场景测试（而非仅单元测试）
4. 检查是否有"遗留的旧实现"与"新实现"混在一起

---

### Design Reversion: Restore Original Workspace Design (2026-01-31)

**Reason**: taskId-based workspace design violated core architectural
principles.

**Problem**:

- Using taskId as workspace ID breaks the "single responsible agent" pattern
- root should only create ONE responsible agent per task
- That responsible agent's agentId should be the workspace ID
- All descendants inherit the same workspace via ancestor chain lookup

**Original Design (commit fe02524, 2026-01-10)**:

```
root
  |
  agent-001 (workspaceId = agent-001, workspaces/agent-001/)
    |
    agent-002 (inherits agent-001's workspace)
      |
      agent-003 (inherits agent-001's workspace)
```

**Fixes Applied**:

1. **workspace_manager.js**: Restored Map-based storage
   - `hasWorkspace(workspaceId)`: Check Map (not direct path calculation)
   - `getWorkspacePath(workspaceId)`: Get from Map (not calculate from taskId)

2. **agent_manager.js**: Use agentId for workspace allocation
   - Only root's direct children get workspace assigned
   - workspaceId = agent.id (not taskId)
   - Descendants inherit via ancestor chain lookup

3. **findWorkspaceIdForAgent()**: Original ancestor chain traversal
   - Look for first ancestor with workspace assigned
   - Return agentId (not taskId)

4. **root.txt**: Updated prompt to reflect original design
   - Clarify that root creates ONE responsible agent
   - Responsible agent's team shares one workspace
   - Different responsible agents have different workspaces

**Verification**: test-workspace-restore.js ✅

---

## Artifact Manager System (2026-02-12)

### 统一工件管理器 (ArtifactManager)

**Location**: `src/platform/services/artifact/artifact_manager.ts`

**功能**:

- 集成所有工件相关模块（存储、版本控制、访问控制、依赖管理）
- 提供 CRUD 接口
- 支持过滤、排序、分页查询
- 版本控制功能（创建版本、获取历史、回滚）
- 访问控制功能（设置权限、检查权限）
- 依赖管理功能（添加依赖、获取依赖树）

### 完整的 REST API

**新增 HTTP 端点** (文件: `src/platform/services/http/http_server.ts`):

| 方法   | 端点                              | 功能         |
| ------ | --------------------------------- | ------------ |
| POST   | `/api/artifacts`                  | 创建工件     |
| PUT    | `/api/artifacts/:id`              | 更新工件     |
| DELETE | `/api/artifacts/:id`              | 删除工件     |
| GET    | `/api/artifacts/search`           | 搜索工件     |
| GET    | `/api/artifacts/:id/versions`     | 获取版本历史 |
| POST   | `/api/artifacts/:id/versions`     | 创建新版本   |
| POST   | `/api/artifacts/:id/rollback`     | 回滚版本     |
| GET    | `/api/artifacts/:id/acl`          | 获取 ACL     |
| PUT    | `/api/artifacts/:id/acl`          | 更新 ACL     |
| GET    | `/api/artifacts/:id/dependencies` | 获取依赖关系 |
| POST   | `/api/artifacts/:id/dependencies` | 添加依赖     |

### 前端集成

**新增文件**:

- `web/modern/src/services/artifacts.ts` - API 服务客户端
- `web/modern/src/hooks/useArtifacts.ts` - TanStack Query hooks

**修改文件**:

- `web/modern/src/pages/Artifacts.tsx` - 从 Mock 数据切换到真实 API
- `web/modern/src/components/artifacts/ArtifactFilter.tsx` - 添加刷新按钮

---

## Tags

#tool #system #extension #architecture #artifact-manager
