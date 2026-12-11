# 消息去重机制 - 可靠方案

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Commit**: design: 重新设计消息去重机制（不依赖时间）
- **Git Branch**: master
- **Version**: 2.0
- **Maintainer**: Claude

---

## 问题分析

### 原方案的问题

```javascript
// ❌ 不可靠：依赖时间戳过滤
const validMessages = messages.filter(msg => {
  const age = now - new Date(msg.enqueuedAt).getTime();
  return age < 3600000; // 问题：系统停很久后，所有消息都被丢弃！
});
```

**问题**:
- 系统停机1小时后重启 → 所有消息丢失
- 系统停机1天后重启 → 所有消息丢失
- 用户期望：无论停多久，消息都应该恢复

---

## 可靠方案设计

### 核心原则

1. **不依赖时间戳做去重** - 时间戳只用于显示和排序
2. **使用 messageId 作为唯一标识** - 全局唯一，永不重复
3. **持久化已处理消息记录** - 防止重复消费
4. **清理策略可配置** - 手动或定期清理，而非自动丢弃

---

## 方案一：MessageId 去重（推荐）⭐

### 1.1 恢复时的去重

```javascript
// MessageBus.restore()
async restore() {
  this._isRestoring = true;

  const data = await this._messageStore.load();

  // 使用 messageId 去重（全局唯一性保证）
  const seenMessageIds = new Set();
  const deduplicatedQueues = new Map();

  for (const [agentId, messages] of Object.entries(data.queues)) {
    const uniqueMessages = messages.filter(msg => {
      // 检查是否重复
      if (seenMessageIds.has(msg.id)) {
        void this.log.warn("发现重复消息，已跳过", {
          messageId: msg.id,
          agentId
        });
        return false;
      }

      // 检查消息是否已在内存队列中（防止重复恢复）
      const existingQueue = this._queues.get(msg.to) || [];
      const alreadyInMemory = existingQueue.some(m => m.id === msg.id);
      if (alreadyInMemory) {
        void this.log.warn("消息已在内存队列中，跳过", {
          messageId: msg.id,
          agentId: msg.to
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

  void this.log.info("消息队列恢复完成", {
    totalMessagesInFile: seenMessageIds.size + countDuplicates,
    uniqueMessages: seenMessageIds.size,
    duplicatesRemoved: countDuplicates
  });

  return { restored: seenMessageIds.size };
}
```

### 1.2 消息处理时的去重（幂等性）

```javascript
// RuntimeMessaging._processAgentMessage()
async _processAgentMessage(agentId, msg) {
  // 方案1：使用 Runtime 的全局记录
  if (this.runtime._processedMessageIds.has(msg.id)) {
    void this.log.warn("消息已处理，跳过", {
      messageId: msg.id,
      agentId
    });
    return;
  }

  // 标记为已处理
  this.runtime._processedMessageIds.add(msg.id);

  // 处理消息
  await agent.onMessage(this.runtime._buildAgentContext(agent), msg);

  // 定期清理（防止内存无限增长）
  if (this.runtime._processedMessageIds.size > 10000) {
    const entries = Array.from(this.runtime._processedMessageIds);
    // 只保留最近5000条
    this.runtime._processedMessageIds = new Set(entries.slice(-5000));
  }
}
```

---

## 方案二：已处理消息持久化（最可靠）⭐⭐

### 2.1 设计思路

```
┌─────────────────────────────────────────────────────────┐
│                  消息生命周期                            │
└─────────────────────────────────────────────────────────┘

1. 消息创建
   ↓
2. 持久化到 messages.json (待处理队列)
   ↓
3. 消息被消费（从队列移除）
   ↓
4. 处理前记录到 processed_messages.json (已处理记录) ⭐
   ↓
5. 执行业务逻辑
   ↓
6. 处理完成
   ↓
7. 从 messages.json 删除该消息（下次恢复时不会重复加载）
```

### 2.2 数据结构

**processed_messages.json**:
```json
{
  "version": 1,
  "updatedAt": "2026-01-29T10:30:00.000Z",
  "processedMessageIds": [
    {
      "id": "msg-uuid-1",
      "agentId": "agent-123",
      "processedAt": "2026-01-29T10:25:00.000Z"
    },
    {
      "id": "msg-uuid-2",
      "agentId": "agent-456",
      "processedAt": "2026-01-29T10:26:00.000Z"
    }
  ]
}
```

### 2.3 实现

#### 创建 ProcessedMessageTracker 类

```javascript
// src/platform/services/message/processed_message_tracker.js
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export class ProcessedMessageTracker {
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.processedPath = path.join(this.stateDir, 'processed_messages.json');
    this.logger = logger;
    this._processedIds = new Set(); // 内存缓存：已处理消息ID
  }

  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
    await this.load();
  }

  /**
   * 加载已处理消息记录
   */
  async load() {
    try {
      const content = await readFile(this.processedPath, 'utf8');
      const data = JSON.parse(content);

      for (const entry of data.processedMessageIds) {
        this._processedIds.add(entry.id);
      }

      void this.logger?.info?.("已处理消息记录已加载", {
        count: this._processedIds.size,
        updatedAt: data.updatedAt
      });

      return { loaded: this._processedIds.size };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.("已处理消息文件不存在，将创建新的");
        return { loaded: 0 };
      }
      throw err;
    }
  }

  /**
   * 检查消息是否已处理
   */
  isProcessed(messageId) {
    return this._processedIds.has(messageId);
  }

  /**
   * 标记消息为已处理
   */
  async markAsProcessed(messageId, agentId) {
    // 添加到内存缓存
    this._processedIds.add(messageId);

    // 异步持久化（不阻塞）
    this._persist().catch(err => {
      void this.logger?.error?.("持久化已处理消息失败", { error: err.message });
    });
  }

  /**
   * 批量标记为已处理
   */
  async markManyAsProcessed(messages) {
    for (const msg of messages) {
      this._processedIds.add(msg.id);
    }

    await this._persist();
  }

  /**
   * 持久化到文件
   */
  async _persist() {
    try {
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        processedMessageIds: Array.from(this._processedIds).map(id => ({
          id,
          agentId: null, // 简化：不存储agentId
          processedAt: new Date().toISOString()
        }))
      };

      await writeFile(this.processedPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      void this.logger?.error?.("持久化已处理消息失败", { error: err.message });
      throw err;
    }
  }

  /**
   * 清理旧记录（防止文件无限增长）
   * @param {number} keepCount - 保留最近的记录数量
   */
  async cleanup(keepCount = 10000) {
    if (this._processedIds.size <= keepCount) {
      return;
    }

    // 这里简化处理：直接清空所有记录
    // 实际应用中可以按时间排序，保留最近的记录
    void this.logger?.info?.("清理已处理消息记录", {
      beforeCount: this._processedIds.size,
      action: "cleared_all"
    });

    this._processedIds.clear();
    await this._persist();
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      totalProcessed: this._processedIds.size,
      filePath: this.processedPath
    };
  }
}
```

### 2.4 集成到 MessageBus

```javascript
// MessageBus 修改
class MessageBus {
  constructor(options = {}) {
    // ... 现有代码
    this._messageStore = options.messageStore ?? null;
    this._processedTracker = options.processedTracker ?? null; // 新增
  }

  /**
   * 恢复消息队列（自动过滤已处理消息）
   */
  async restore() {
    this._isRestoring = true;

    const data = await this._messageStore.load();
    const seenMessageIds = new Set();
    const deduplicatedQueues = new Map();
    let skippedProcessed = 0; // 已处理消息数量

    for (const [agentId, messages] of Object.entries(data.queues)) {
      const uniqueMessages = messages.filter(msg => {
        // 1. 检查是否已处理（新增）
        if (this._processedTracker?.isProcessed(msg.id)) {
          skippedProcessed++;
          void this.log.debug("消息已处理，跳过恢复", {
            messageId: msg.id
          });
          return false;
        }

        // 2. 检查是否重复
        if (seenMessageIds.has(msg.id)) {
          return false;
        }

        // 3. 检查是否已在内存队列中
        const existingQueue = this._queues.get(msg.to) || [];
        if (existingQueue.some(m => m.id === msg.id)) {
          return false;
        }

        seenMessageIds.add(msg.id);
        return true;
      });

      if (uniqueMessages.length > 0) {
        deduplicatedQueues.set(agentId, uniqueMessages);
      }
    }

    // 恢复队列
    for (const [agentId, messages] of deduplicatedQueues) {
      this._queues.set(agentId, messages);
    }

    this._isRestoring = false;

    void this.log.info("消息队列恢复完成", {
      totalMessagesInFile: seenMessageIds.size + skippedProcessed,
      uniqueMessages: seenMessageIds.size,
      alreadyProcessed: skippedProcessed,
      duplicatesRemoved: 0
    });

    return { restored: seenMessageIds.size, skippedProcessed };
  }
}
```

### 2.5 集成到消息处理

```javascript
// RuntimeMessaging._processAgentMessage()
async _processAgentMessage(agentId, msg) {
  // 标记为已处理（在处理前标记，防止重复）
  if (this.runtime._processedTracker) {
    // 检查是否已处理
    if (this.runtime._processedTracker.isProcessed(msg.id)) {
      void this.log.warn("消息已处理，跳过", {
        messageId: msg.id,
        agentId
      });
      return;
    }

    // 标记为已处理
    await this.runtime._processedTracker.markAsProcessed(msg.id, agentId);
  }

  // 处理消息
  try {
    await agent.onMessage(this.runtime._buildAgentContext(agent), msg);
  } catch (err) {
    // ... 错误处理
  }
}
```

---

## 方案三：混合方案（平衡性能和可靠性）⭐⭐⭐

### 设计思路

```
内存层（快速检查）
  ↓ 未找到
持久化层（完整记录）
  ↓ 未找到
消息队列（恢复时）
```

### 实现代码

```javascript
// Runtime 构造函数
class Runtime {
  constructor(options = {}) {
    // ... 现有代码

    // 已处理消息的内存缓存（快速检查）
    this._processedMessageIds = new Set();
    this._processedTracker = null; // 持久化层（延迟初始化）
  }

  async init() {
    // ... 现有初始化代码

    // 初始化已处理消息跟踪器
    try {
      const { ProcessedMessageTracker } = await import('../services/message/processed_message_tracker.js');
      this._processedTracker = new ProcessedMessageTracker(
        this.config.runtimeDir,
        this.loggerRoot.forModule("processed_messages")
      );
      await this._processedTracker.initialize();

      // 加载到内存缓存
      this._processedMessageIds = new Set(
        Array.from(this._processedTracker._processedIds)
      );

      void this.log.info("已处理消息跟踪器已初始化", {
        cachedCount: this._processedMessageIds.size
      });
    } catch (error) {
      void this.log.warn("已处理消息跟踪器初始化失败", { error: error.message });
    }
  }
}

// 检查消息是否已处理（两层检查）
_isMessageProcessed(messageId) {
  // 第一层：内存缓存（快速）
  if (this._processedMessageIds.has(messageId)) {
    return true;
  }

  // 第二层：持久化层（完整）
  if (this._processedTracker?.isProcessed(messageId)) {
    // 同步到内存缓存
    this._processedMessageIds.add(messageId);
    return true;
  }

  return false;
}

// 标记消息为已处理（两层同步）
async _markMessageAsProcessed(messageId, agentId) {
  // 添加到内存缓存
  this._processedMessageIds.add(messageId);

  // 异步持久化
  if (this._processedTracker) {
    await this._processedTracker.markAsProcessed(messageId, agentId);
  }

  // 定期清理内存缓存（防止无限增长）
  if (this._processedMessageIds.size > 10000) {
    const entries = Array.from(this._processedMessageIds);
    this._processedMessageIds = new Set(entries.slice(-5000));
  }
}
```

---

## 清理策略

### 问题

已处理消息记录会无限增长，需要定期清理。

### 方案1：基于数量清理

```javascript
// ProcessedMessageTracker.cleanup()
async cleanup(keepCount = 10000) {
  if (this._processedIds.size <= keepCount) {
    return { cleaned: 0 };
  }

  const beforeCount = this._processedIds.size;

  // 转换为数组，只保留最近的记录
  const entries = Array.from(this._processedIds);
  this._processedIds = new Set(entries.slice(-keepCount));

  await this._persist();

  void this.logger?.info?.("已处理消息记录已清理", {
    beforeCount,
    afterCount: this._processedIds.size,
    cleaned: beforeCount - this._processedIds.size
  });

  return { cleaned: beforeCount - this._processedIds.size };
}
```

### 方案2：基于时间清理

```javascript
// 改进数据结构，添加时间戳
{
  "version": 1,
  "updatedAt": "2026-01-29T10:30:00.000Z",
  "processedMessageIds": [
    {
      "id": "msg-uuid-1",
      "processedAt": "2026-01-29T10:25:00.000Z"
    }
  ]
}

// 清理30天前的记录
async cleanupByAge(maxAgeMs = 30 * 24 * 3600000) {
  const now = Date.now();
  const entries = Array.from(this._processedIds);

  const filtered = entries.filter(entry => {
    const processedAt = new Date(entry.processedAt).getTime();
    return now - processedAt < maxAgeMs;
  });

  this._processedIds = new Set(filtered.map(e => e.id));
  await this._persist();

  return { cleaned: entries.length - filtered.length };
}
```

### 方案3：手动清理

```javascript
// 提供HTTP API端点
// HTTPServer
async _handleCleanupProcessedMessages(req, res) {
  const result = await this.society.runtime._processedTracker.cleanup();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(result, null, 2));
}
```

---

## 完整流程图

### 消息处理完整流程

```
┌──────────────────────────────────────────────────────────┐
│                    消息发送                               │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  bus.send() → messageStore.saveNow() (立即持久化)         │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  消息加入队列                                             │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  系统重启/恢复                                             │
│  ↓                                                        │
│  1. 从 messages.json 加载队列                             │
│  2. 检查每个消息：                                        │
│     - 是否在 processed_messages.json 中？→ 跳过           │
│     - 是否重复？→ 跳过                                     │
│     - 是否已在内存？→ 跳过                                 │
│  3. 恢复未处理消息到队列                                   │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  消息消费                                                 │
│  bus.receiveNext()                                       │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  处理前检查                                               │
│  ↓                                                        │
│  if (_isMessageProcessed(msg.id)) {                      │
│    skip(); // 已处理，跳过                                │
│  }                                                        │
│  ↓                                                        │
│  _markMessageAsProcessed(msg.id) (标记为已处理)          │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  执行业务逻辑                                             │
│  agent.onMessage(ctx, msg)                               │
└──────────────────────────────────────────────────────────┘
                     ↓
┌──────────────────────────────────────────────────────────┐
│  消息处理完成                                             │
│  （消息ID 已记录在 processed_messages.json）              │
└──────────────────────────────────────────────────────────┘
```

---

## 总结对比

| 方案 | 优点 | 缺点 | 适用场景 |
|------|------|------|----------|
| **仅 messageId 去重** | 简单，无额外存储 | 重启后无法检查历史 | 临时测试 |
| **已处理消息持久化** | 完全可靠，重启后仍有效 | 需要额外存储，需要清理 | 生产环境 ⭐ |
| **混合方案** | 性能好，可靠性高 | 实现复杂 | 高并发场景 ⭐⭐⭐ |

**推荐方案**: 混合方案（内存缓存 + 持久化）

---

## 关键改进点

### ✅ 解决的问题

1. **不依赖时间戳** - 系统停多久都能恢复
2. **持久化已处理记录** - 重启后仍能检查
3. **内存缓存优化** - 快速检查，不频繁读文件
4. **清理策略** - 防止记录无限增长

### 🎯 实现优先级

1. **Phase 1**: ProcessedMessageTracker 类
2. **Phase 2**: 集成到 MessageBus.restore()
3. **Phase 3**: 集成到消息处理流程
4. **Phase 4**: 添加清理策略
5. **Phase 5**: 添加监控和统计

---

## 标签
#message-deduplication #去重机制 #processed-messages #可靠性设计
