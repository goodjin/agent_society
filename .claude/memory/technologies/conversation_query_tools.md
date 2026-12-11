# Conversation Query Tools

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Branch**: master
- **Version**: 1.0

---

## Overview

新增的两个工具用于查询智能体的历史会话记录，方便大模型回顾会话历史。

---

## New Tools

### 1. get_conversation_history

**Purpose**: 查询指定智能体的历史会话记录

**Parameters**:
- `agentId` (string, optional): 要查询的智能体ID。如果不提供，则查询当前智能体
- `limit` (number, optional): 返回的最大消息数量，默认50，最大200
- `offset` (number, optional): 跳过的消息数量，用于分页，默认0
- `includeSystemMessages` (boolean, optional): 是否包含系统消息，默认false
- `roles` (array, optional): 要包含的角色列表，如 ["user", "assistant"]
- `startDate` (string, optional): 开始日期（ISO 8601 格式）
- `endDate` (string, optional): 结束日期（ISO 8601 格式）

**Returns**:
```javascript
{
  agentId: "智能体ID",
  messages: [
    {
      role: "user|assistant|system|tool",
      content: "消息内容",
      timestamp: "2026-01-29T10:00:00Z", // 可选
      tool_calls: [...], // 可选
      tool_call_id: "..." // 可选
    }
  ],
  total: 100, // 总消息数
  limit: 50, // 当前页大小
  offset: 0, // 当前偏移量
  hasMore: true // 是否有更多消息
}
```

**Use Cases**:
- 查看之前的对话内容
- 按时间范围筛选消息
- 分页浏览长对话历史
- 只查看特定角色的消息

---

### 2. get_conversation_stats

**Purpose**: 查询指定智能体的会话统计信息

**Parameters**:
- `agentId` (string, optional): 要查询的智能体ID。如果不提供，则查询当前智能体

**Returns**:
```javascript
{
  agentId: "智能体ID",
  totalMessages: 150, // 总消息数
  messagesByRole: {
    system: 1,
    user: 80,
    assistant: 65,
    tool: 4
  },
  hasToolCalls: true, // 是否包含工具调用
  firstMessageTime: "2026-01-29T10:00:00Z", // 可选
  lastMessageTime: "2026-01-29T12:00:00Z" // 可选
}
```

**Use Cases**:
- 快速了解对话规模
- 统计各角色的消息数量
- 检查是否使用了工具
- 了解对话的时间跨度

---

## Implementation Details

### Files Modified

1. **ConversationManager** ([`src/platform/services/conversation/conversation_manager.js`](../src/platform/services/conversation/conversation_manager.js))
   - Added `getConversationHistory()` method
   - Added `getConversationStats()` method

2. **ToolExecutor** ([`src/platform/runtime/tool_executor.js`](../src/platform/runtime/tool_executor.js))
   - Added tool definitions for new tools
   - Added `_executeGetConversationHistory()` method
   - Added `_executeGetConversationStats()` method

3. **RuntimeTools** ([`src/platform/runtime/runtime_tools.js`](../src/platform/runtime/runtime_tools.js))
   - Registered new tools to `context` tool group

4. **ToolGroupManager** ([`src/platform/extensions/tool_group_manager.js`](../src/platform/extensions/tool_group_manager.js))
   - Updated `context` tool group description

5. **Tests** ([`test/platform/conversation_history_tools.test.js`](../test/platform/conversation_history_tools.test.js))
   - Comprehensive test suite for new functionality

---

## Features

### Filtering and Pagination

- **Role-based filtering**: 只查看特定角色的消息
- **Time-range filtering**: 按时间范围筛选消息
- **Pagination support**: 分页浏览，避免一次加载过多数据
- **System message control**: 可选择是否包含系统提示词

### Performance

- **Maximum limit**: 限制最多返回200条消息，防止内存溢出
- **Efficient filtering**: 使用 JavaScript 数组方法高效过滤
- **Debounced logging**: 防抖日志记录，减少性能影响

### Security

- **Agent-scoped**: 默认只能查询自己的历史记录
- **Optional cross-agent**: 支持查询其他智能体（预留权限检查接口）
- **No sensitive data**: 不返回 token 使用等敏感信息

---

## Testing

All tests pass (11/11):

```bash
npm test -- test/platform/conversation_history_tools.test.js
```

Test coverage includes:
- Empty conversations
- Pagination
- Role filtering
- System message inclusion
- Time-range filtering
- Maximum limit enforcement
- Statistics calculation
- Tool call detection
- Timestamp handling

---

## Usage Examples

### Example 1: Get recent messages

```javascript
const result = await executeToolCall(ctx, "get_conversation_history", {
  limit: 10,
  includeSystemMessages: false
});
```

### Example 2: Get user messages from today

```javascript
const result = await executeToolCall(ctx, "get_conversation_history", {
  roles: ["user"],
  startDate: "2026-01-29T00:00:00Z",
  endDate: "2026-01-29T23:59:59Z"
});
```

### Example 3: Get conversation statistics

```javascript
const stats = await executeToolCall(ctx, "get_conversation_stats", {
  agentId: "agent-123"
});
```

---

## Tags
#conversation #history #query #tools #llm
