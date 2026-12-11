# 任务恢复机制 - 实现方案

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Commit**: design: 任务恢复机制实现方案
- **Git Branch**: master
- **Version**: 1.0
- **Maintainer**: Claude

---

## 一、持久化方案设计

### 1.1 存储位置

```
agent-society-data/
├── state/
│   ├── messages.json          # 消息队列持久化
│   ├── task_states.json       # 任务状态跟踪
│   └── scheduled_tasks.json   # 已有（定时任务）
├── conversations/             # 已有（对话历史）
└── org.json                   # 已有（智能体元数据）
```

### 1.2 数据格式

#### 1.2.1 消息队列持久化 (messages.json)

```json
{
  "version": 1,
  "updatedAt": "2026-01-29T10:30:00.000Z",
  "queues": {
    "agent-123": [
      {
        "id": "msg-uuid-1",
        "to": "agent-123",
        "from": "root",
        "taskId": "task-uuid-1",
        "payload": {
          "text": "创建一个Python脚本"
        },
        "createdAt": "2026-01-29T10:25:00.000Z",
        "enqueuedAt": "2026-01-29T10:25:00.000Z"
      }
    ],
    "agent-456": [
      {
        "id": "msg-uuid-2",
        "to": "agent-456",
        "from": "agent-123",
        "taskId": "task-uuid-1",
        "payload": {
          "message_type": "task_assignment",
          "objective": "编写代码"
        },
        "createdAt": "2026-01-29T10:26:00.000Z",
        "enqueuedAt": "2026-01-29T10:26:00.000Z"
      }
    ]
  },
  "delayedMessages": [
    {
      "id": "msg-uuid-3",
      "to": "agent-789",
      "from": "system",
      "taskId": null,
      "payload": {
        "type": "reminder"
      },
      "deliverAt": 1738147200000,
      "createdAt": "2026-01-29T10:27:00.000Z"
    }
  ]
}
```

**关键字段**:
- `version`: 格式版本号，用于未来升级
- `queues`: 按 agentId 分组的消息队列
- `delayedMessages`: 延迟消息列表（按 deliverAt 排序）
- `enqueuedAt`: 消息入队时间（用于判断消息是否过期）

#### 1.2.2 任务状态跟踪 (task_states.json)

```json
{
  "version": 1,
  "updatedAt": "2026-01-29T10:30:00.000Z",
  "tasks": {
    "task-uuid-1": {
      "id": "task-uuid-1",
      "objective": "创建一个Python脚本来处理数据",
      "status": "in_progress",
      "entryAgentId": "agent-123",
      "entryAgentRoleId": "developer",
      "createdAt": "2026-01-29T10:20:00.000Z",
      "updatedAt": "2026-01-29T10:28:00.000Z",
      "lastActivityAt": "2026-01-29T10:28:00.000Z",
      "pendingMessageCount": 2,
      "workspacePath": "/path/to/workspace"
    }
  }
}
```

**任务状态枚举**:
- `pending`: 待开始
- `in_progress`: 进行中
- `completed`: 已完成
- `failed`: 失败
- `cancelled`: 已取消

---

## 二、实现方案

### 2.1 MessageBus 持久化层

#### 2.1.1 创建 MessageStore 类

**文件**: `src/platform/services/message/message_store.js`

```javascript
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export class MessageStore {
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.messagesPath = path.join(this.stateDir, 'messages.json');
    this.logger = logger;
    this._pendingSaves = new Map(); // 防抖保存
  }

  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
  }

  /**
   * 保存消息队列状态（带防抖）
   */
  async save(queues, delayedMessages) {
    const pending = this._pendingSaves.get('global');
    if (pending) clearTimeout(pending);

    this._pendingSaves.set('global', setTimeout(async () => {
      this._pendingSaves.delete('global');
      await this._doSave(queues, delayedMessages);
    }, 500));
  }

  /**
   * 立即保存（不防抖）
   */
  async saveNow(queues, delayedMessages) {
    const pending = this._pendingSaves.get('global');
    if (pending) clearTimeout(pending);
    this._pendingSaves.delete('global');

    return await this._doSave(queues, delayedMessages);
  }

  async _doSave(queues, delayedMessages) {
    try {
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        queues: {},
        delayedMessages: delayedMessages.map(msg => ({
          id: msg.id,
          to: msg.to,
          from: msg.from,
          taskId: msg.taskId,
          payload: msg.payload,
          deliverAt: msg.deliverAt,
          createdAt: msg.createdAt
        }))
      };

      // 转换 Map 为普通对象
      for (const [agentId, queue] of queues.entries()) {
        data.queues[agentId] = queue.map(msg => ({
          id: msg.id,
          to: msg.to,
          from: msg.from,
          taskId: msg.taskId,
          payload: msg.payload,
          createdAt: msg.createdAt,
          enqueuedAt: msg.enqueuedAt || msg.createdAt
        }));
      }

      await writeFile(this.messagesPath, JSON.stringify(data, null, 2), 'utf8');

      void this.logger?.info?.("消息队列已持久化", {
        queueCount: Object.keys(data.queues).length,
        delayedCount: data.delayedMessages.length
      });

      return { ok: true };
    } catch (err) {
      void this.logger?.error?.("持久化消息队列失败", { error: err.message });
      return { ok: false, error: err.message };
    }
  }

  /**
   * 加载消息队列
   */
  async load() {
    try {
      const content = await readFile(this.messagesPath, 'utf8');
      const data = JSON.parse(content);

      // 验证版本
      if (data.version !== 1) {
        throw new Error(`Unsupported version: ${data.version}`);
      }

      void this.logger?.info?.("消息队列已加载", {
        queueCount: Object.keys(data.queues).length,
        delayedCount: data.delayedMessages.length,
        updatedAt: data.updatedAt
      });

      return {
        queues: data.queues,
        delayedMessages: data.delayedMessages,
        updatedAt: data.updatedAt
      };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.("消息队列文件不存在，将创建新的");
        return { queues: {}, delayedMessages: [], updatedAt: null };
      }
      throw err;
    }
  }

  /**
   * 清空持久化的消息队列（关闭时调用）
   */
  async clear() {
    try {
      const emptyData = {
        version: 1,
        updatedAt: new Date().toISOString(),
        queues: {},
        delayedMessages: []
      };
      await writeFile(this.messagesPath, JSON.stringify(emptyData, null, 2), 'utf8');
      void this.logger?.info?.("消息队列已清空");
      return { ok: true };
    } catch (err) {
      void this.logger?.error?.("清空消息队列失败", { error: err.message });
      return { ok: false, error: err.message };
    }
  }
}
```

#### 2.1.2 修改 MessageBus 类

**文件**: `src/platform/core/message_bus.js`

**修改点**:

1. **构造函数添加 messageStore 参数**:
```javascript
constructor(options = {}) {
  // ... 现有代码
  this._messageStore = options.messageStore ?? null;
  this._isRestoring = false; // 恢复标志
}
```

2. **send() 方法添加持久化调用**:
```javascript
send(message) {
  // ... 现有逻辑

  // 立即投递（原有逻辑）
  const q = this._queues.get(envelope.to) ?? [];
  envelope.enqueuedAt = envelope.createdAt; // 记录入队时间
  q.push(envelope);
  this._queues.set(envelope.to, q);

  // 持久化
  if (this._messageStore && !this._isRestoring) {
    void this._messageStore.save(this._queues, this._delayedMessages);
  }

  // ... 返回结果
}
```

3. **receiveNext() 方法添加持久化调用**:
```javascript
receiveNext(agentId) {
  const q = this._queues.get(agentId);
  if (!q || q.length === 0) return null;

  const msg = q.shift();

  // 持久化（消息被消费后）
  if (this._messageStore && !this._isRestoring) {
    void this._messageStore.save(this._queues, this._delayedMessages);
  }

  return msg;
}
```

4. **添加恢复方法**:
```javascript
/**
 * 从持久化存储恢复消息队列
 */
async restore() {
  if (!this._messageStore) {
    void this.log.warn("未设置 messageStore，跳过恢复");
    return { restored: 0, errors: [] };
  }

  this._isRestoring = true;

  try {
    const data = await this._messageStore.load();

    let restored = 0;

    // 恢复普通消息队列
    for (const [agentId, messages] of Object.entries(data.queues)) {
      // 过滤过期消息（超过1小时）
      const now = Date.now();
      const validMessages = messages.filter(msg => {
        const enqueuedAt = new Date(msg.enqueuedAt).getTime();
        const age = now - enqueuedAt;
        return age < 3600000; // 1小时
      });

      if (validMessages.length > 0) {
        this._queues.set(agentId, validMessages);
        restored += validMessages.length;
      }
    }

    // 恢复延迟消息
    const now = Date.now();
    this._delayedMessages = data.delayedMessages
      .filter(msg => msg.deliverAt > now)
      .sort((a, b) => a.deliverAt - b.deliverAt);

    restored += this._delayedMessages.length;

    void this.log.info("消息队列恢复完成", {
      queuesRestored: Object.keys(data.queues).length,
      messagesRestored: restored,
      delayedMessages: this._delayedMessages.length
    });

    return { restored, errors: [] };
  } catch (err) {
    void this.log.error("恢复消息队列失败", { error: err.message });
    return { restored: 0, errors: [err.message] };
  } finally {
    this._isRestoring = false;
  }
}

/**
 * 清空持久化的消息队列
 */
async clearPersisted() {
  if (this._messageStore) {
    return await this._messageStore.clear();
  }
  return { ok: true };
}
```

### 2.2 任务状态跟踪

#### 2.2.1 创建 TaskStateManager 类

**文件**: `src/platform/services/task/task_state_manager.js`

```javascript
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export class TaskStateManager {
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.taskStatesPath = path.join(this.stateDir, 'task_states.json');
    this.logger = logger;
    this._states = new Map();
  }

  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
    await this.load();
  }

  /**
   * 创建任务状态
   */
  createTask(taskId, objective, entryAgentId, entryAgentRoleId, workspacePath) {
    const now = new Date().toISOString();
    const state = {
      id: taskId,
      objective,
      status: 'in_progress',
      entryAgentId,
      entryAgentRoleId,
      createdAt: now,
      updatedAt: now,
      lastActivityAt: now,
      pendingMessageCount: 0,
      workspacePath
    };

    this._states.set(taskId, state);
    void this._persist();

    return state;
  }

  /**
   * 更新任务状态
   */
  updateTask(taskId, updates) {
    const state = this._states.get(taskId);
    if (!state) return null;

    Object.assign(state, updates, {
      updatedAt: new Date().toISOString()
    });

    this._states.set(taskId, state);
    void this._persist();

    return state;
  }

  /**
   * 标记任务完成
   */
  completeTask(taskId) {
    return this.updateTask(taskId, {
      status: 'completed',
      pendingMessageCount: 0
    });
  }

  /**
   * 标记任务失败
   */
  failTask(taskId, error) {
    return this.updateTask(taskId, {
      status: 'failed',
      error: error?.message || String(error)
    });
  }

  /**
   * 获取任务状态
   */
  getTask(taskId) {
    return this._states.get(taskId);
  }

  /**
   * 获取所有未完成任务
   */
  getIncompleteTasks() {
    return Array.from(this._states.values())
      .filter(state => state.status === 'in_progress' || state.status === 'pending');
  }

  /**
   * 加载任务状态
   */
  async load() {
    try {
      const content = await readFile(this.taskStatesPath, 'utf8');
      const data = JSON.parse(content);

      for (const [taskId, state] of Object.entries(data.tasks)) {
        this._states.set(taskId, state);
      }

      void this.logger?.info?.("任务状态已加载", {
        count: this._states.size,
        updatedAt: data.updatedAt
      });

      return { loaded: this._states.size };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.("任务状态文件不存在，将创建新的");
        return { loaded: 0 };
      }
      throw err;
    }
  }

  /**
   * 持久化任务状态（带防抖）
   */
  async _persist() {
    try {
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        tasks: Object.fromEntries(this._states)
      };

      await writeFile(this.taskStatesPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      void this.logger?.error?.("持久化任务状态失败", { error: err.message });
    }
  }
}
```

### 2.3 Runtime 集成

#### 2.3.1 修改 Runtime.init()

**文件**: `src/platform/core/runtime.js`

**在 init() 方法中添加**:

```javascript
async init() {
  // ... 现有初始化代码

  // ==================== 初始化消息持久化 ====================
  try {
    const { MessageStore } = await import('../services/message/message_store.js');
    this.messageStore = new MessageStore(
      this.config.runtimeDir,
      this.loggerRoot.forModule("message_store")
    );
    await this.messageStore.initialize();

    // 设置 MessageBus 的持久化存储
    this.bus._messageStore = this.messageStore;

    void this.log.info("消息持久化已初始化");
  } catch (error) {
    void this.log.warn("消息持久化初始化失败", { error: error.message });
  }

  // ==================== 初始化任务状态管理 ====================
  try {
    const { TaskStateManager } = await import('../services/task/task_state_manager.js');
    this.taskStateManager = new TaskStateManager(
      this.config.runtimeDir,
      this.loggerRoot.forModule("task_state")
    );
    await this.taskStateManager.initialize();

    void this.log.info("任务状态管理已初始化");
  } catch (error) {
    void this.log.warn("任务状态管理初始化失败", { error: error.message });
  }

  // ... 在智能体恢复之后

  // ==================== 恢复消息队列 ====================
  if (this.messageStore) {
    const restoreResult = await this.bus.restore();
    void this.log.info("消息队列恢复完成", {
      queuesRestored: restoreResult.restored,
      errors: restoreResult.errors.length
    });
  }

  // ==================== 检查未完成任务 ====================
  if (this.taskStateManager) {
    const incompleteTasks = this.taskStateManager.getIncompleteTasks();
    if (incompleteTasks.length > 0) {
      void this.log.warn("发现未完成任务", {
        count: incompleteTasks.length,
        tasks: incompleteTasks.map(t => ({ id: t.id, objective: t.objective }))
      });

      // 可以在这里触发通知或自动恢复
      for (const task of incompleteTasks) {
        // 检查入口智能体是否还存在
        if (this._agents.has(task.entryAgentId)) {
          void this.log.info("未完成任务入口智能体仍存在，任务可继续", {
            taskId: task.id,
            entryAgentId: task.entryAgentId
          });
        } else {
          void this.log.warn("未完成任务入口智能体不存在", {
            taskId: task.id,
            entryAgentId: task.entryAgentId
          });
        }
      }
    }
  }

  // ... 继续现有初始化
}
```

#### 2.3.2 修改 Runtime.shutdown()

**在关闭时清空持久化的消息队列**:

```javascript
async shutdown(options = {}) {
  // ... 现有关闭逻辑

  // 清空持久化的消息队列（正常关闭时）
  if (this.messageStore) {
    await this.bus.clearPersisted();
  }

  // ... 继续关闭
}
```

---

## 三、启动时恢复流程

### 3.1 恢复判断逻辑

```javascript
// 1. 加载消息队列状态
const messageData = await messageStore.load();

// 2. 判断是否有待恢复消息
const hasMessagesToRestore =
  Object.keys(messageData.queues).length > 0 ||
  messageData.delayedMessages.length > 0;

// 3. 判断消息是否过期
const now = Date.now();
const validMessages = Object.values(messageData.queues).flat().filter(msg => {
  const age = now - new Date(msg.enqueuedAt).getTime();
  return age < 3600000; // 1小时内
});

// 4. 恢复或清空
if (hasMessagesToRestore && validMessages.length > 0) {
  await bus.restore(); // 恢复消息队列
} else {
  await bus.clearPersisted(); // 清空过期数据
}

// 5. 启动消息处理循环
await runtime.startProcessing(); // 自动继续处理恢复的消息
```

### 3.2 消息去重策略

```javascript
// 使用 messageId 去重
const seenMessageIds = new Set();

for (const [agentId, messages] of Object.entries(data.queues)) {
  const uniqueMessages = messages.filter(msg => {
    if (seenMessageIds.has(msg.id)) {
      void this.log.warn("发现重复消息，已跳过", { messageId: msg.id });
      return false;
    }
    seenMessageIds.add(msg.id);
    return true;
  });

  this._queues.set(agentId, uniqueMessages);
}
```

---

## 四、测试策略

### 4.1 单元测试

**文件**: `test/platform/message_store.test.js`

```javascript
import { describe, it, expect } from 'bun:test';
import { MessageStore } from '../src/platform/services/message/message_store.js';
import { tmpdir } from 'node:os';
import { rm } from 'node:fs/promises';

describe('MessageStore', () => {
  const testDir = path.join(tmpdir(), 'message-store-test');

  it('should save and load messages', async () => {
    const store = new MessageStore(testDir, console);
    await store.initialize();

    const queues = new Map([
      ['agent-1', [{ id: 'msg-1', to: 'agent-1', from: 'root', payload: {}, createdAt: '2026-01-29T10:00:00.000Z' }]]
    ]);

    await store.saveNow(queues, []);

    const loaded = await store.load();
    expect(loaded.queues['agent-1']).toHaveLength(1);
  });

  it('should filter expired messages on restore', async () => {
    // 测试过期消息过滤
  });
});
```

### 4.2 集成测试

**文件**: `test/platform/task_recovery_integration.test.js`

```javascript
describe('Task Recovery Integration', () => {
  it('should recover messages after restart', async () => {
    // 1. 创建系统
    // 2. 发送消息
    // 3. 模拟重启（重新加载）
    // 4. 验证消息被恢复
    // 5. 验证消息被正确处理
  });
});
```

---

## 五、实现优先级

### Phase 1: 核心持久化 (高优先级)
- [ ] 创建 MessageStore 类
- [ ] 修改 MessageBus 添加持久化
- [ ] 实现 restore() 方法
- [ ] 在 Runtime.init() 中调用恢复

### Phase 2: 任务状态跟踪 (中优先级)
- [ ] 创建 TaskStateManager 类
- [ ] 在任务创建/完成时更新状态
- [ ] 启动时检查未完成任务

### Phase 3: 完善和优化 (低优先级)
- [ ] 添加消息去重
- [ ] 优化性能（批量写入）
- [ ] 添加单元测试和集成测试
- [ ] 文档更新

---

## 六、潜在问题和解决方案

### 6.1 消息过期处理

**问题**: 重启后消息可能已经过期

**方案**:
- 在 restore() 时过滤超过1小时的消息
- 记录过滤日志，方便排查

### 6.2 智能体不存在

**问题**: 消息的目标智能体可能已经被终止

**方案**:
- 在恢复时验证智能体是否存在
- 不存在的智能体的消息跳过或记录到死信队列

### 6.3 并发写入冲突

**问题**: 多个消息同时写入可能导致文件冲突

**方案**:
- 使用防抖合并写入（已实现）
- 如果冲突严重，可以考虑使用文件锁

### 6.4 数据损坏

**问题**: JSON 文件可能损坏

**方案**:
- 使用 try-catch 捕获解析错误
- 损坏时创建新文件，记录错误日志
- 考虑添加备份文件

---

## 七、总结

### 关键设计决策

1. **存储格式**: JSON（人类可读，易于调试）
2. **持久化时机**: 每次发送/接收消息后（带防抖）
3. **恢复时机**: Runtime.init() 智能体恢复之后
4. **过期策略**: 1小时后自动丢弃
5. **去重策略**: 使用 messageId 去重

### 优势

- ✅ 简单可靠，复用现有持久化模式
- ✅ 最小侵入性，不需要大幅重构
- ✅ 易于调试（JSON 人类可读）
- ✅ 性能可控（防抖 + 过期过滤）

### 风险

- ⚠️ 高频消息场景可能影响性能（可通过批量写入优化）
- ⚠️ JSON 文件损坏风险低但存在（可添加备份）

---

## 标签
#task-recovery #implementation #message-persistence #技术方案
