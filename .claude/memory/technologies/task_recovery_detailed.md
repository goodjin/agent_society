# 任务恢复机制 - 详细实现方案

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Commit**: design: 详细实现方案 - 持久化时机、去重和UI展示
- **Git Branch**: master
- **Version**: 1.0
- **Maintainer**: Claude

---

## 一、持久化时机和状态更新

### 1.1 消息持久化时机

#### 时机1: 消息发送时（立即持久化）
```javascript
// AgentSociety.submitRequirement()
// AgentSociety.sendTextToAgent()
async submitRequirement(text, options = {}) {
  const taskId = randomUUID();

  // 1. 发送消息到 MessageBus
  this.runtime.bus.send({
    to: "root",
    from: "user",
    taskId,
    payload: { text: String(text) }
  });

  // 2. 立即持久化到 MessageStore
  if (this.runtime.messageStore) {
    await this.runtime.messageStore.saveNow(
      this.runtime.bus._queues,
      this.runtime.bus._delayedMessages
    );
  }

  return { taskId };
}
```

**为什么立即持久化？**
- ✅ 用户提交的任务必须保证不丢失
- ✅ 系统崩溃后能完整恢复
- ❌ 性能影响：每条消息都写文件

#### 时机2: 消息消费时（延迟持久化）
```javascript
// MessageBus.receiveNext()
receiveNext(agentId) {
  const msg = this._queues.get(agentId)?.shift();
  if (!msg) return null;

  // 延迟500ms持久化（防抖）
  if (this._messageStore && !this._isRestoring) {
    void this._messageStore.save(this._queues, this._delayedMessages);
  }

  return msg;
}
```

**为什么延迟持久化？**
- ✅ 高频消息场景性能优化
- ✅ 防抖合并多次写入
- ⚠️ 风险：崩溃后可能丢失最近500ms的消息

### 1.2 任务状态更新时机

#### 时机1: 任务创建时
```javascript
// Runtime._executeSpawnAgentWithTask()
async _executeSpawnAgentWithTask(ctx, args) {
  const taskId = ctx.currentMessage?.taskId ?? randomUUID();

  // 1. 创建智能体
  const agent = await this.spawnAgentAs(creatorId, { roleId });

  // 2. 记录任务状态
  if (this.taskStateManager) {
    this.taskStateManager.createTask(
      taskId,
      args.taskBrief?.objective || '未命名任务',
      agent.id,
      agent.roleId,
      ctx.currentMessage?.workspacePath
    );
  }

  // 3. 发送任务消息
  this.bus.send({ to: agent.id, from: creatorId, taskId, payload: args.initialMessage });

  return { id: agent.id, taskId };
}
```

#### 时机2: 任务完成时
```javascript
// Agent 在完成任务后调用
// 智能体行为函数中
async function myBehavior(ctx, message) {
  // ... 执行任务

  // 任务完成
  if (ctx.runtime.taskStateManager && isTaskComplete) {
    const taskId = ctx.taskId || ctx.runtime._getAgentTaskId(ctx.agent.id);
    if (taskId) {
      ctx.runtime.taskStateManager.completeTask(taskId);
    }
  }

  // 发送完成报告
  ctx.reply({ text: "任务已完成" });
}
```

#### 时机3: 任务失败时
```javascript
// RuntimeMessaging._processAgentMessage()
async _processAgentMessage(agentId, msg) {
  try {
    await agent.onMessage(this.runtime._buildAgentContext(agent), msg);
  } catch (err) {
    // 记录任务失败
    if (this.runtime.taskStateManager && msg.taskId) {
      this.runtime.taskStateManager.failTask(msg.taskId, err);
    }

    // 发送错误通知
    await this.runtime._sendErrorNotificationToParent(agentId, msg, {
      errorType: "agent_message_processing_failed",
      message: err.message
    });
  }
}
```

### 1.3 持久化总结表

| 操作 | 时机 | 方式 | 频率 | 用途 |
|------|------|------|------|------|
| **消息发送** | `bus.send()` 后 | 立即 | 低频（用户操作） | 保证用户任务不丢失 |
| **消息消费** | `bus.receiveNext()` 后 | 延迟500ms | 高频（系统内部） | 性能优化，防抖合并 |
| **任务创建** | `spawnAgent` 后 | 立即 | 低频 | 记录任务入口 |
| **任务完成** | 智能体完成任务时 | 立即 | 低频 | 标记任务完成 |
| **任务失败** | 智能体异常时 | 立即 | 低频 | 记录失败状态 |

---

## 二、消息去重机制

> **重要**: 详细的去重机制设计请参考 [message_deduplication.md](./message_deduplication.md)
>
> **核心原则**: 不依赖时间戳做去重，使用 messageId + 已处理消息持久化

### 2.1 去重策略（概要）

#### 策略1: messageId 去重（全局唯一）
```javascript
// MessageBus.restore()
async restore() {
  this._isRestoring = true;

  const data = await this._messageStore.load();

  // 使用 messageId 去重（跨所有队列）
  const seenMessageIds = new Set();
  const deduplicatedQueues = new Map();

  for (const [agentId, messages] of Object.entries(data.queues)) {
    const uniqueMessages = messages.filter(msg => {
      if (seenMessageIds.has(msg.id)) {
        void this.log.warn("发现重复消息，已跳过", {
          messageId: msg.id,
          agentId,
          duplicateIn: msg.to
        });
        return false;
      }
      seenMessageIds.add(msg.id);
      return true;
    });

    if (uniqueMessages.length > 0) {
      deduplicatedQueues.set(agentId, uniqueMessages);
    }
  }

  // 恢复去重后的队列
  for (const [agentId, messages] of deduplicatedQueues) {
    this._queues.set(agentId, messages);
  }

  this._isRestoring = false;
  return { restored: seenMessageIds.size };
}
```

#### 策略2: 内存队列检查
```javascript
// 在 restore() 时检查是否已在内存队列中
const validMessages = messages.filter(msg => {
  // 检查是否已在内存队列中（防止重复恢复）
  const existingQueue = this._queues.get(msg.to) || [];
  const alreadyInQueue = existingQueue.some(m => m.id === msg.id);
  if (alreadyInQueue) {
    void this.log.warn("消息已在队列中，跳过", { messageId: msg.id });
    return false;
  }

  return true;
});
```

> **注意**: 不推荐使用时间戳过滤消息，因为系统可能停很久才重启。
> 详见: [message_deduplication.md](./message_deduplication.md) - 为什么不能用时间戳

### 2.2 避免重复消费的完整方案

> **推荐方案**: 已处理消息持久化
>
> 详见: [message_deduplication.md](./message_deduplication.md) - 方案二：已处理消息持久化

#### 方案1: 幂等性设计（推荐）
```javascript
// 智能体行为函数实现幂等性
async function myBehavior(ctx, message) {
  const messageId = message.id;

  // 检查是否已处理过此消息
  if (ctx.agent.processedMessages?.has(messageId)) {
    void ctx.log.debug("消息已处理，跳过", { messageId });
    return;
  }

  // 标记消息为已处理
  if (!ctx.agent.processedMessages) {
    ctx.agent.processedMessages = new Set();
  }
  ctx.agent.processedMessages.add(messageId);

  // 执行实际业务逻辑
  await doSomething(ctx, message);
}
```

#### 方案2: 消息处理记录
```javascript
// Runtime 状态中记录已处理消息
class Runtime {
  constructor() {
    this._processedMessageIds = new Set(); // 全局已处理消息ID
  }

  // 在消息处理前检查
  async _processAgentMessage(agentId, msg) {
    // 检查是否已处理
    if (this._processedMessageIds.has(msg.id)) {
      void this.log.warn("消息已处理，跳过", { messageId: msg.id });
      return;
    }

    // 标记为已处理
    this._processedMessageIds.add(msg.id);

    // 处理消息
    await agent.onMessage(this._buildAgentContext(agent), msg);
  }
}
```

#### 方案3: 消息确认机制（高级）
```javascript
// MessageBus 添加确认机制
class MessageBus {
  constructor() {
    this._pendingMessages = new Map(); // messageId -> message
    this._ackedMessages = new Set();   // 已确认消息ID
  }

  receiveNext(agentId) {
    const msg = this._queues.get(agentId)?.shift();
    if (!msg) return null;

    // 标记为待确认
    this._pendingMessages.set(msg.id, msg);

    return msg;
  }

  // 智能体处理完成后调用
  acknowledge(messageId) {
    this._ackedMessages.add(messageId);
    this._pendingMessages.delete(messageId);
  }

  // 恢复时只恢复未确认的消息
  async restore() {
    const data = await this._messageStore.load();
    const unackedMessages = data.queues.flatMap(messages =>
      messages.filter(msg => !this._ackedMessages.has(msg.id))
    );

    // 恢复未确认的消息
    for (const msg of unackedMessages) {
      // ...
    }
  }
}
```

### 2.3 去重机制对比

| 方案 | 优点 | 缺点 | 适用场景 |
|------|------|------|----------|
| **messageId 去重** | 简单可靠，全局唯一 | 重启后无法检查历史 | 临时测试 |
| **已处理消息持久化** | 完全可靠，重启后仍有效 | 需要额外存储，需要清理 | 生产环境 ⭐ |
| **混合方案** | 性能好，可靠性高 | 实现复杂 | 高并发场景 ⭐⭐⭐ |

**推荐**: 已处理消息持久化 + 内存缓存（混合方案）

详见: [message_deduplication.md](./message_deduplication.md) - 完整实现

---

## 三、启动时恢复的UI展示

### 3.1 HTTP API 端点

#### GET /api/recovery/status - 获取恢复状态
```javascript
// HTTPServer 中添加
async _handleGetRecoveryStatus(req, res) {
  const status = {
    messagesRestored: this.society.runtime._messagesRestoredCount || 0,
    tasksRestored: this.society.runtime._tasksRestoredCount || 0,
    incompleteTasks: [],
    restoredAt: this.society.runtime._restoredAt || null,
    summary: {
      totalQueues: 0,
      totalMessages: 0,
      delayedMessages: 0
    }
  };

  // 获取未完成任务
  if (this.society.runtime.taskStateManager) {
    status.incompleteTasks = this.society.runtime.taskStateManager.getIncompleteTasks();
  }

  // 统计恢复的消息
  for (const [agentId, queue] of this.society.runtime.bus._queues) {
    status.summary.totalQueues++;
    status.summary.totalMessages += queue.length;
  }
  status.summary.delayedMessages = this.society.runtime.bus._delayedMessages.length;

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(status, null, 2));
}
```

**响应示例**:
```json
{
  "messagesRestored": 15,
  "tasksRestored": 3,
  "restoredAt": "2026-01-29T10:30:00.000Z",
  "summary": {
    "totalQueues": 5,
    "totalMessages": 15,
    "delayedMessages": 2
  },
  "incompleteTasks": [
    {
      "id": "task-uuid-1",
      "objective": "创建一个Python脚本来处理数据",
      "status": "in_progress",
      "entryAgentId": "agent-123",
      "entryAgentRoleId": "developer",
      "createdAt": "2026-01-29T10:20:00.000Z",
      "lastActivityAt": "2026-01-29T10:28:00.000Z",
      "pendingMessageCount": 5
    }
  ]
}
```

#### GET /api/recovery/messages - 获取恢复的消息列表
```javascript
async _handleGetRecoveryMessages(req, res) {
  const messages = [];

  // 遍历所有队列
  for (const [agentId, queue] of this.society.runtime.bus._queues) {
    for (const msg of queue) {
      messages.push({
        ...msg,
        _agentId: agentId, // 所属智能体
        _isDelayed: false
      });
    }
  }

  // 添加延迟消息
  for (const msg of this.society.runtime.bus._delayedMessages) {
    messages.push({
      ...msg,
      _agentId: msg.to,
      _isDelayed: true,
      _deliverAt: msg.deliverAt
    });
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ messages }, null, 2));
}
```

### 3.2 前端展示

#### 恢复通知横幅
```javascript
// web/modern/js/app.js
async showRecoveryNotification() {
  const response = await fetch('/api/recovery/status');
  const status = await response.json();

  if (status.messagesRestored > 0 || status.tasksRestored > 0) {
    const notification = document.createElement('div');
    notification.className = 'recovery-notification';
    notification.innerHTML = `
      <div class="notification-content">
        <div class="notification-icon">🔄</div>
        <div class="notification-text">
          <strong>系统已恢复</strong>
          <br>
          恢复了 ${status.messagesRestored} 条消息和 ${status.tasksRestored} 个任务
        </div>
        <button class="btn-view-details">查看详情</button>
        <button class="btn-dismiss">✕</button>
      </div>
    `;

    document.body.appendChild(notification);

    // 绑定事件
    notification.querySelector('.btn-view-details').addEventListener('click', () => {
      this.showRecoveryDetails();
    });

    notification.querySelector('.btn-dismiss').addEventListener('click', () => {
      notification.remove();
    });

    // 5秒后自动消失
    setTimeout(() => notification.remove(), 5000);
  }
}

showRecoveryDetails() {
  const modal = document.getElementById('modal-container');
  const title = document.getElementById('modal-title');
  const content = document.getElementById('modal-content');

  title.textContent = '恢复状态详情';

  // 加载详情
  Promise.all([
    fetch('/api/recovery/status').then(r => r.json()),
    fetch('/api/recovery/messages').then(r => r.json())
  ]).then(([status, messagesData]) => {
    content.innerHTML = `
      <div class="recovery-details">
        <!-- 恢复摘要 -->
        <div class="recovery-summary">
          <h3>恢复摘要</h3>
          <div class="summary-grid">
            <div class="summary-item">
              <label>恢复时间</label>
              <span>${new Date(status.restoredAt).toLocaleString('zh-CN')}</span>
            </div>
            <div class="summary-item">
              <label>消息数量</label>
              <span>${status.messagesRestored} 条</span>
            </div>
            <div class="summary-item">
              <label>任务数量</label>
              <span>${status.tasksRestored} 个</span>
            </div>
            <div class="summary-item">
              <label>队列数量</label>
              <span>${status.summary.totalQueues} 个</span>
            </div>
          </div>
        </div>

        <!-- 未完成任务 -->
        ${status.incompleteTasks.length > 0 ? `
          <div class="incomplete-tasks">
            <h3>未完成任务 (${status.incompleteTasks.length})</h3>
            <div class="task-list">
              ${status.incompleteTasks.map(task => `
                <div class="task-item" data-task-id="${task.id}">
                  <div class="task-header">
                    <span class="task-status">进行中</span>
                    <span class="task-time">${this.formatTimeAgo(task.lastActivityAt)}</span>
                  </div>
                  <h4>${this.escapeHtml(task.objective)}</h4>
                  <div class="task-meta">
                    <span>🤖 ${task.entryAgentRoleId}</span>
                    <span>📧 ${task.pendingMessageCount} 条待处理消息</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <!-- 恢复的消息 -->
        <div class="restored-messages">
          <h3>恢复的消息 (${messagesData.messages.length})</h3>
          <div class="message-list">
            ${messagesData.messages.slice(0, 20).map(msg => `
              <div class="message-item ${msg._isDelayed ? 'delayed' : ''}">
                <div class="message-header">
                  <span class="message-id">${msg.id.slice(0, 8)}...</span>
                  <span class="message-route">${msg.from} → ${msg._agentId}</span>
                  ${msg._isDelayed ? `<span class="delayed-badge">延迟</span>` : ''}
                </div>
                <div class="message-payload">
                  ${this.escapeHtml(JSON.stringify(msg.payload, null, 2))}
                </div>
                <div class="message-time">
                  ${new Date(msg.createdAt).toLocaleString('zh-CN')}
                  ${msg._isDelayed ? `<br>投递时间: ${new Date(msg._deliverAt).toLocaleString('zh-CN')}` : ''}
                </div>
              </div>
            `).join('')}
            ${messagesData.messages.length > 20 ? `
              <div class="more-messages">
                还有 ${messagesData.messages.length - 20} 条消息...
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
  });
}
```

### 3.3 样式

```css
/* web/modern/css/style.css */

.recovery-notification {
  position: fixed;
  top: 20px;
  right: 20px;
  background: white;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  z-index: 1000;
  max-width: 400px;
  animation: slideIn 0.3s ease-out;
}

@keyframes slideIn {
  from {
    transform: translateX(100%);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

.notification-content {
  padding: 16px;
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.notification-icon {
  font-size: 24px;
  flex-shrink: 0;
}

.notification-text {
  flex: 1;
}

.notification-text strong {
  display: block;
  margin-bottom: 4px;
}

.notification-text br + span {
  font-size: 14px;
  color: #666;
}

.btn-view-details,
.btn-dismiss {
  padding: 6px 12px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
}

.btn-view-details {
  background: #007bff;
  color: white;
}

.btn-dismiss {
  background: #f0f0f0;
  color: #666;
}

.recovery-details {
  padding: 20px;
}

.recovery-summary,
.incomplete-tasks,
.restored-messages {
  margin-bottom: 24px;
}

.recovery-summary h3,
.incomplete-tasks h3,
.restored-messages h3 {
  margin-bottom: 12px;
  font-size: 16px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

.summary-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.summary-item label {
  font-size: 12px;
  color: #666;
}

.summary-item span {
  font-size: 14px;
  font-weight: 500;
}

.task-item {
  padding: 12px;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  margin-bottom: 8px;
}

.task-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.task-status {
  padding: 2px 8px;
  background: #fff3cd;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
}

.task-time {
  font-size: 12px;
  color: #666;
}

.task-item h4 {
  margin: 8px 0;
  font-size: 14px;
}

.task-meta {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: #666;
}

.message-item {
  padding: 12px;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  margin-bottom: 8px;
  font-size: 12px;
}

.message-item.delayed {
  background: #fff9e6;
  border-color: #ffe58f;
}

.message-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.message-id {
  font-family: monospace;
  color: #666;
}

.message-route {
  color: #666;
}

.delayed-badge {
  padding: 2px 6px;
  background: #ffe58f;
  border-radius: 4px;
  font-size: 11px;
}

.message-payload {
  background: #f5f5f5;
  padding: 8px;
  border-radius: 4px;
  margin-bottom: 8px;
  max-height: 100px;
  overflow-y: auto;
}

.message-time {
  color: #666;
  font-size: 11px;
}

.more-messages {
  text-align: center;
  color: #666;
  padding: 12px;
}
```

---

## 四、完整流程图

### 4.1 系统启动恢复流程

```
┌─────────────────────────────────────────────────────────────┐
│                    系统启动                                  │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  1. 初始化 MessageStore                                      │
│     - 创建 state/messages.json                               │
│     - 设置 MessageBus._messageStore                          │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  2. 初始化 TaskStateManager                                  │
│     - 创建 state/task_states.json                            │
│     - 加载已有任务状态                                       │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  3. 恢复智能体实例（已有逻辑）                                │
│     - 从 org.json 恢复智能体                                 │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  4. 恢复消息队列 ⭐                                          │
│     - 从 messages.json 加载队列                              │
│     - 过滤过期消息（>1小时）                                 │
│     - messageId 去重                                         │
│     - 恢复到 MessageBus._queues                              │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  5. 检查未完成任务 ⭐                                        │
│     - 从 task_states.json 获取未完成任务                      │
│     - 验证入口智能体是否存在                                 │
│     - 记录恢复统计                                           │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  6. 启动消息处理循环                                          │
│     - runtime.startProcessing()                              │
│     - 自动处理恢复的消息                                      │
└─────────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────────┐
│  7. 前端显示恢复通知 ⭐                                       │
│     - 调用 GET /api/recovery/status                          │
│     - 显示恢复横幅                                           │
│     - 用户可查看详情                                          │
└─────────────────────────────────────────────────────────────┘
```

### 4.2 消息持久化流程

```
用户发送消息
    ↓
AgentSociety.submitRequirement()
    ↓
Runtime.bus.send()
    ↓
┌─────────────────────────────────────┐
│  立即持久化（用户任务必须保证）        │
│  messageStore.saveNow()             │
└─────────────────────────────────────┘
    ↓
消息加入队列 (_queues)
    ↓
消息处理循环
    ↓
MessageBus.receiveNext()
    ↓
┌─────────────────────────────────────┐
│  延迟持久化（系统内部消息，性能优化）  │
│  messageStore.save() (500ms防抖)     │
└─────────────────────────────────────┘
    ↓
Agent.onMessage()
    ↓
【幂等性检查】
  - 检查 messageId 是否已处理
  - 如果已处理，跳过
  - 如果未处理，标记为已处理
    ↓
执行业务逻辑
    ↓
【任务状态更新】
  - 任务完成：taskStateManager.completeTask()
  - 任务失败：taskStateManager.failTask()
```

---

## 五、关键代码片段总结

### 5.1 Runtime.init() 添加的代码

```javascript
async init() {
  // ... 现有初始化代码

  // 1. 初始化消息持久化
  const { MessageStore } = await import('../services/message/message_store.js');
  this.messageStore = new MessageStore(this.config.runtimeDir, this.log);
  await this.messageStore.initialize();
  this.bus._messageStore = this.messageStore;

  // 2. 初始化任务状态管理
  const { TaskStateManager } = await import('../services/task/task_state_manager.js');
  this.taskStateManager = new TaskStateManager(this.config.runtimeDir, this.log);
  await this.taskStateManager.initialize();

  // 3. 恢复智能体（现有逻辑）
  await this._restoreAgentsFromOrg();

  // 4. 恢复消息队列 ⭐
  const restoreResult = await this.bus.restore();
  this._messagesRestoredCount = restoreResult.restored;
  this._restoredAt = new Date().toISOString();

  // 5. 检查未完成任务 ⭐
  const incompleteTasks = this.taskStateManager.getIncompleteTasks();
  this._tasksRestoredCount = incompleteTasks.length;

  // 6. 启动消息处理循环
  await this.startProcessing();
}
```

### 5.2 AgentSociety.submitRequirement() 修改

```javascript
async submitRequirement(text, options = {}) {
  const taskId = randomUUID();

  // 发送消息
  this.runtime.bus.send({
    to: "root",
    from: "user",
    taskId,
    payload: { text: String(text) }
  });

  // ⭐ 立即持久化
  if (this.runtime.messageStore) {
    await this.runtime.messageStore.saveNow(
      this.runtime.bus._queues,
      this.runtime.bus._delayedMessages
    );
  }

  // ⭐ 创建任务状态
  if (this.runtime.taskStateManager) {
    this.runtime.taskStateManager.createTask(
      taskId,
      text.substring(0, 100) + '...',
      'root',
      'root',
      options.workspacePath
    );
  }

  return { taskId };
}
```

---

## 六、总结

### 关键设计决策

1. **持久化时机**
   - 用户消息：立即持久化（保证不丢失）
   - 系统消息：延迟500ms持久化（性能优化）

2. **去重机制**
   - 主方案：messageId 全局去重
   - 辅助方案：时间戳检查 + 幂等性设计
   - 高级方案：消息确认机制（可选）

3. **UI展示**
   - API端点：`/api/recovery/status` 和 `/api/recovery/messages`
   - 前端：恢复横幅 + 详情模态框
   - 内容：恢复摘要、未完成任务、恢复的消息列表

4. **状态更新**
   - 任务创建时：记录初始状态
   - 任务完成时：标记为 completed
   - 任务失败时：记录错误信息

### 优势

- ✅ 完整的持久化覆盖
- ✅ 多层次去重保护
- ✅ 用户友好的UI展示
- ✅ 性能和可靠性平衡

### 下一步

1. 实现 MessageStore 和 TaskStateManager 类
2. 修改 MessageBus 添加持久化支持
3. 在 Runtime.init() 中集成恢复逻辑
4. 添加 HTTP API 端点
5. 实现前端UI组件

---

## 标签
#task-recovery #详细实现 #持久化时机 #去重机制 #UI展示
