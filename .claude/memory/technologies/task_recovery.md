# 任务恢复机制

## File Metadata
- **Last Updated**: 2026-02-07
- **Git Commit**: fix: taskId 传递链修复和工作空间查找逻辑优化
- **Git Branch**: master
- **Version**: 1.2
- **Maintainer**: Claude

---

## 问题概述

系统重启后，之前未完成的任务**不会自动继续**执行。

## 根本原因

### 1. 消息队列是内存结构

**文件**: `src/platform/core/runtime.js:447`
```javascript
this.bus = new MessageBus({ ... });
```

- MessageBus 是**纯内存队列**
- 重启后所有待处理消息丢失
- `bus.hasPending()` 永远返回 `false`

### 2. 持久化不完整

**当前恢复流程** (`src/platform/core/runtime.js:669-696`):

```javascript
// ✅ 已恢复：
await this._restoreAgentsFromOrg();        // 智能体实例
await this._conversationManager.loadAllConversations(); // 对话历史

// ❌ 未恢复：
// - MessageBus 中的待处理消息
// - 任务执行状态
// - 延迟消息调度器状态
```

### 3. 启动后消息循环为空

**文件**: `src/platform/runtime/runtime_messaging.js:103-113`

```javascript
while (!this.runtime._stopRequested) {
  // 重启后这里永远 false
  if (!scheduled && !this.runtime.bus.hasPending()) {
    await this.runtime.bus.waitForMessage({ timeoutMs: 100 });
  }
}
```

## 系统设计分析

### 消息流转

```
用户消息 → MessageBus (内存队列) → 智能体处理
           ↓ 重启丢失
```

### 当前持久化边界

```
持久化:
- ✅ 智能体元数据 (org.json)
- ✅ 对话历史 (conversations/*.jsonl)
- ✅ 工作空间映射
- ✅ 任务委托书

不持久化:
- ❌ MessageBus 队列
- ❌ 任务执行状态
- ❌ 延迟消息
```

## 解决方案设计

### 方案 A: 消息队列持久化 (推荐)

**优点**:
- 完全恢复系统状态
- 不丢失任何消息
- 延迟消息也能恢复

**实现要点**:
1. 在 `MessageBus.send()` 时持久化消息
2. 消息处理后删除持久化记录
3. 启动时从持久化存储恢复队列

**文件修改**:
- `src/platform/core/message_bus.js` - 添加持久化层
- `src/platform/core/runtime.js:init()` - 恢复消息队列
- 新建 `src/platform/services/message/message_store.js` - 消息存储服务

### 方案 B: 任务状态跟踪

**优点**:
- 更轻量级
- 只跟踪未完成任务

**实现要点**:
1. 记录任务状态到数据库/文件
2. 启动时查询未完成任务
3. 重新发送触发消息

**文件修改**:
- 扩展 `src/platform/services/scheduling/task_store.js`
- 在 `runtime.js:init()` 中恢复任务状态

### 方案 C: 混合方案

结合方案 A 和 B：
- 关键消息使用持久化队列
- 普通消息使用状态跟踪

## 技术参考

### 可参考的实现

1. **对话历史持久化**
   - 文件: `src/platform/services/conversation/conversation_manager.js`
   - 方法: 增量写入 JSONL 文件
   - 可复用存储层设计

2. **定时任务持久化**
   - 文件: `src/platform/services/scheduling/scheduled_task_service.js:39-44`
   - 方法: 启动时加载任务配置
   - 可参考恢复逻辑

## 实现检查清单

### 消息持久化
- [ ] 设计消息存储格式
- [ ] 实现 MessageStore 类
- [ ] 修改 MessageBus.send() 添加持久化
- [ ] 修改 MessageBus.receiveNext() 清理持久化
- [ ] 在 Runtime.init() 恢复消息队列
- [ ] 处理消息去重（防止重复恢复）

### 状态恢复
- [ ] 定义任务状态枚举
- [ ] 在任务创建时记录初始状态
- [ ] 在任务完成时更新状态
- [ ] 启动时查询未完成任务
- [ ] 重新调度未完成任务

### 测试
- [ ] 单元测试：消息持久化/恢复
- [ ] 单元测试：任务状态跟踪
- [ ] 集成测试：重启后任务继续
- [ ] 边界测试：重复恢复、损坏数据

## 优先级

**高优先级** - 这是核心功能缺失：
- 用户体验差：重启后任务丢失
- 不符合预期：用户期望任务能持久化
- 数据丢失风险：长时间运行的任务会丢失

## 相关文件

- `src/platform/core/runtime.js` - Runtime 初始化
- `src/platform/runtime/runtime_messaging.js` - 消息处理循环
- `src/platform/core/message_bus.js` - 消息队列
- `src/platform/services/conversation/conversation_manager.js` - 对话持久化参考
- `src/platform/services/scheduling/task_store.js` - 任务存储参考

## 标签
#task-recovery #message-persistence #restart #recovery机制

---

## 工作空间绑定自动修复 (2026-02-06)

### 问题描述

智能体有 taskId 但对应的工作空间在 `workspaces.json` 中不存在，导致工具执行时返回"未分配工作空间"错误。

**症状**:
- 智能体元数据中有有效的 taskId
- taskId 在 `rootTaskAgents` 中存在
- 但 `workspaces.json` 中没有该 taskId 的映射

### 根本原因

1. **工作空间绑定时机**: `submitRequirement` 时应该绑定工作空间
   ```typescript
   // agent_society.ts
   await this.runtime.workspaceManager.bindWorkspace(taskId, workspacePath);
   ```

2. **可能的失败场景**:
   - `bindWorkspace` 调用失败但未抛出错误
   - 系统重启后工作空间映射丢失
   - 持久化失败

### 修复方案

**自动创建缺失的工作空间** - 在工具执行时检测并自动创建：

修改的工具方法 ([`tool_executor.ts`](../../../src/platform/runtime/tool_executor.ts)):
- `_executeReadFile()`
- `_executeWriteFile()`
- `_executeListFiles()`
- `_executeGetWorkspaceInfo()`
- `_executeRunCommand()`

**修复逻辑**:
```typescript
// 1. 获取智能体的 taskId
const taskId = runtime._getAgentTaskId(ctx.agent?.id);

// 2. 如果有 taskId 但工作空间不存在，自动创建
if (taskId && !runtime.workspaceManager.hasWorkspace(taskId)) {
  const dataDir = runtime._dataDir ?? "agent-society-data";
  const workspacePath = path.resolve(dataDir, "workspaces", taskId);

  const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
  if (!result.ok) {
    return { error: "workspace_creation_failed", message: `无法创建工作空间: ${result.error}` };
  }
}

// 3. 使用工作空间执行操作
```

### 修改文件

- [`src/platform/runtime/tool_executor.ts`](../../../src/platform/runtime/tool_executor.ts)
  - 添加 `path` 模块导入
  - 修改 5 个文件操作相关工具方法

### 验证方法

1. 检查智能体状态：
   ```bash
   cat agent-society-data/state/org.json | jq '.agents[] | select(.id == "AGENT_ID")'
   ```

2. 检查工作空间绑定：
   ```bash
   cat agent-society-data/state/workspaces.json | jq '.workspaces | keys'
   ```

3. 智能体尝试访问文件时会自动创建工作空间

### 相关提交

- 添加 `path` 导入到 tool_executor.ts
- 修复 `_executeReadFile` 等方法的工作空间查找逻辑

### Tags
#workspace #auto-recovery #bug-fix #tool-execution

---

## taskId 传递链修复 (2026-02-07)

### 问题描述

**核心问题**: 智能体创建时 taskId 传递链断裂，导致：
1. 工作空间丢失 - 智能体找不到工作空间
2. 重复创建智能体 - root 为同一任务创建多个智能体
3. 工作空间不一致 - 多个智能体使用不同的工作空间
4. 文件越权操作 - 智能体直接修改工程代码而非在工作空间操作

### 根本原因分析

#### 问题链条

```
submitRequirement() 创建工作空间并绑定 taskId
            ↓
发送消息给 root (消息中有 taskId)
            ↓
root 收到消息，调用 spawn_agent_with_task
            ↓
❌ spawnAgent 只从 input.taskId 获取，没有从调用者继承
            ↓
❌ 创建的子智能体没有 taskId
            ↓
❌ 子智能体调用文件工具时找不到工作空间
            ↓
❌ findOrCreateWorkspaceForAgent 用 agentId 创建错误的工作空间
            ↓
❌ 多个智能体各自使用不同的工作空间
            ↓
❌ 文件操作失败或越权到工程目录
```

#### 关键代码问题

1. **spawn_agent_with_task 没有从调用者继承 taskId**
   - 文件: `src/platform/runtime/tool_executor.ts:1085-1226`
   - 只从 `ctx.currentMessage` 获取 taskId
   - 没有从**调用者智能体的 taskId** 继承

2. **AgentManager.spawnAgent 没有 taskId 继承逻辑**
   - 文件: `src/platform/runtime/agent_manager.ts:70-214`
   - 注释说"子智能体继承父智能体的 taskId"但实际没有实现

3. **findOrCreateWorkspaceForAgent 用 agentId 创建工作空间**
   - 文件: `src/platform/runtime/agent_manager.ts:537-603`
   - 没有 taskId 时会用 agentId 创建工作空间
   - 导致同一任务的多个智能体有不同工作空间

### 修复方案

#### 修复 1: spawn_agent_with_task 工具传递 taskId

**文件**: `src/platform/runtime/tool_executor.ts`

**修改**: 在 `_executeSpawnAgentWithTask` 方法开头添加 taskId 继承逻辑

```typescript
// 获取 taskId：优先级 1. args.taskId > 2. 消息中的 taskId > 3. 从调用者智能体继承
let taskId = args.taskId ?? null;
if (!taskId) {
  taskId = ctx.currentMessage?.taskId ?? null;
}
if (!taskId && creatorId) {
  // 从调用者智能体继承 taskId
  taskId = runtime._getAgentTaskId(creatorId);
}

const taskDirName = args.taskDirName ?? ctx.currentMessage?.taskDirName ?? null;
```

#### 修复 2: AgentManager 的 taskId 继承机制

**文件**: `src/platform/runtime/agent_manager.ts`

**修改**: 在 `spawnAgent` 方法中添加 taskId 继承逻辑

```typescript
// taskId 继承机制：如果没有 taskId 但父智能体有 taskId，继承父智能体的 taskId
let taskId = input.taskId;
if (!taskId && input.parentAgentId) {
  const parentTaskId = runtime._getAgentTaskId(input.parentAgentId);
  if (parentTaskId) {
    taskId = parentTaskId;
    void runtime.log?.info?.("智能体继承父智能体的 taskId", {
      agentId: meta.id,
      parentAgentId: input.parentAgentId,
      inheritedTaskId: taskId
    });
    // 更新 org 中的智能体元数据，保存继承的 taskId
    await runtime.org.updateAgent(meta.id, { taskId });
  }
}
```

#### 修复 3: 工作空间查找逻辑优化

**文件**: `src/platform/runtime/agent_manager.ts`

**修改**: 重写 `findOrCreateWorkspaceForAgent` 方法
- **保留自动创建逻辑**
- **只用 taskId 创建工作空间**
- **去掉用 agentId 创建的逻辑**
- **没有任务就不创建**

```typescript
async findOrCreateWorkspaceForAgent(agentId) {
  // root 特殊处理
  if (agentId === "root") {
    // ... root 的工作空间处理
  }

  // 优先查找 taskId（统一使用任务工作空间）
  const taskId = runtime._getAgentTaskId(agentId);
  if (taskId) {
    // 检查任务工作空间是否存在
    if (!runtime.workspaceManager.hasWorkspace(taskId)) {
      // 自动创建任务工作空间
      const dataDir = runtime._dataDir ?? "agent-society-data";
      const workspacePath = path.resolve(dataDir, "workspaces", taskId);

      const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
      // ... 处理结果
    }
    return taskId;
  }

  // 没有 taskId 的智能体：不创建工作空间
  void runtime.log?.warn?.("智能体没有 taskId，无法创建或访问工作空间", {
    agentId,
    hint: "请使用 spawn_agent_with_task 并确保传递或继承 taskId"
  });

  return null;
}
```

### 修改文件清单

- `src/platform/runtime/tool_executor.ts`
  - 修改 `_executeSpawnAgentWithTask` 方法
  - 添加 taskId 继承逻辑（优先级：args > message > caller）

- `src/platform/runtime/agent_manager.ts`
  - 修改 `spawnAgent` 方法 - 添加 taskId 继承机制
  - 重写 `findOrCreateWorkspaceForAgent` 方法 - 只用 taskId 创建
  - 更新 `findWorkspaceIdForAgent` 方法 - 保持一致

### 预期效果

1. **taskId 传递链完整**: 智能体创建时正确继承或传递 taskId
2. **工作空间一致**: 同一任务的所有智能体使用同一个工作空间
3. **防止越权操作**: 没有 taskId 的智能体无法创建/访问工作空间
4. **清晰的错误提示**: 智能体无 taskId 时有明确的提示信息

### Tags
#taskId #inheritance #workspace #bug-fix #agent-creation
