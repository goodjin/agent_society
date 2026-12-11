# Conversation System

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Branch**: master
- **Version**: 1.0

---

## Overview

会话系统负责管理智能体的对话历史、上下文压缩和状态持久化。

---

## Core Components

### Conversation Manager
**Location**: `src/platform/services/conversation/conversation_manager.js`

**Responsibilities**:
- 管理会话历史（消息列表）
- Token 使用统计
- 上下文压缩
- 状态持久化（JSON 文件）
- 防抖保存（Debounced Save）

---

## Storage Structure

### Base Directory
```
agent-society-data/
├── state/
│   └── agents/
│       └── {agentId}/
│           ├── conversation.json    # 对话历史
│           ├── state.json           # 智能体状态
│           └── context.json         # 压缩的上下文
├── artifacts/                       # 工件存储
└── workspaces/                      # 工作空间
```

### Conversation File Format
```json
{
  "messages": [
    {
      "role": "user|assistant|system",
      "content": "Message content",
      "timestamp": "2026-01-29T10:00:00Z",
      "tokenCount": 100
    }
  ],
  "totalTokens": 1000,
  "compressedContexts": [],
  "lastUpdated": "2026-01-29T10:00:00Z"
}
```

---

## Key Features

### 1. Message Pagination
- 分页加载历史消息
- 减少内存占用
- 提升性能

### 2. Context Compression
- 自动压缩长对话
- 保留关键信息
- Token 优化

### 3. Auto-save with Debounce
- 防抖机制减少 IO
- 自动持久化
- 数据安全

### 4. Token Tracking
- 实时统计
- 成本控制
- 预警机制

---

## API Methods

### ConversationManager
```javascript
class ConversationManager {
  // 获取会话历史
  getConversationHistory(agentId, options);

  // 添加消息
  addMessage(agentId, message);

  // 获取分页消息
  getPaginatedMessages(agentId, page, pageSize);

  // 压缩上下文
  compressContext(agentId);

  // 获取 Token 统计
  getTokenStats(agentId);
}
```

---

## Use Cases

### Query Agent History
```javascript
const history = await conversationManager.getConversationHistory(agentId, {
  limit: 50,
  includeSystemMessages: false
});
```

### Token Statistics
```javascript
const stats = await conversationManager.getTokenStats(agentId);
console.log(`Total tokens: ${stats.totalTokens}`);
```

---

## Tags
#conversation #history #storage #context
