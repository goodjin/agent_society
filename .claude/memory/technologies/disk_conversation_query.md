# Disk-based Conversation Query Tools

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Branch**: master
- **Version**: 1.0

---

## Overview

智能体历史会话查询工具（磁盘版本）- 让系统中的智能体能够查询其他智能体（或自己）的历史会话记录。

这些工具**直接从磁盘读取**持久化的会话文件，不依赖于内存中是否加载了该智能体的会话。

---

## 为什么需要磁盘查询工具？

### 内存查询工具的限制

原有的 `get_conversation_history` 和 `get_conversation_stats` 工具只能查询**已加载到内存中**的会话：
- ❌ 无法查询已结束的智能体
- ❌ 无法查询尚未启动的智能体
- ❌ 重启系统后，未加载的会话无法查询

### 磁盘查询工具的优势

新的 `read_agent_history` 和 `list_available_conversations` 工具：
- ✅ 可以查询**任意智能体**的历史记录（无论是否在运行）
- ✅ 支持**跨智能体查询**（一个智能体可以查询另一个智能体的历史）
- ✅ **自动定位**会话文件位置
- ✅ 支持**多种格式**（JSON 和 JSONL）

---

## New Tools

### 1. read_agent_history

**Purpose**: 从磁盘直接读取指定智能体的历史会话记录

**Parameters**:
- `agentId` (string, **required**): 要查询的智能体ID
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
  hasMore: true, // 是否有更多消息
  source: "json" | "jsonl" // 文件格式
}
```

**Use Cases**:
- 查看已结束智能体的历史对话
- 了解其他智能体的工作过程
- 学习其他智能体的经验和做法
- 分析团队协作历史

---

### 2. list_available_conversations

**Purpose**: 列出系统中所有可用的智能体会话文件

**Parameters**: 无

**Returns**:
```javascript
{
  count: 42, // 可用的智能体数量
  agentIds: [
    "agent-1",
    "agent-2",
    "agent-3",
    ...
  ]
}
```

**Use Cases**:
- 发现有哪些智能体可以查询
- 了解系统中有多少智能体
- 选择要查询的目标智能体

---

## Implementation Details

### Storage Formats

工具支持两种会话文件格式：

#### 1. JSON Format (ConversationManager)
- **Location**: `{runtimeDir}/conversations/{agentId}.json`
- **Format**:
```json
{
  "agentId": "...",
  "messages": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ],
  "tokenUsage": { ... },
  "updatedAt": "2026-01-29T10:00:00Z"
}
```

#### 2. JSONL Format (HTTP Server)
- **Location**: `{runtimeDir}/web/messages/{agentId}.jsonl`
- **Format**: 每行一个 JSON 对象
```jsonl
{"role":"user","content":"Hello","timestamp":"2026-01-29T10:00:00Z"}
{"role":"assistant","content":"Hi there!","timestamp":"2026-01-29T10:00:01Z"}
```

### Auto-Discovery Logic

1. 首先尝试读取 `{conversationsDir}/{agentId}.json`
2. 如果不存在，尝试读取 `{runtimeDir}/web/messages/{agentId}.jsonl`
3. 如果都不存在，返回错误 `conversation_file_not_found`

---

## Files Modified

### ConversationManager
**File**: [src/platform/services/conversation/conversation_manager.js](../../src/platform/services/conversation/conversation_manager.js)

**Added Methods**:
- `readHistoryFromDisk(agentId, options)` - 从磁盘读取历史会话
- `_readFromJsonFile(filePath, options)` - 读取 JSON 格式文件
- `_readFromJsonlFile(filePath, options)` - 读取 JSONL 格式文件
- `_filterAndPaginate(messages, options, source)` - 筛选和分页
- `listAvailableConversations()` - 列出可用会话

### ToolExecutor
**File**: [src/platform/runtime/tool_executor.js](../../src/platform/runtime/tool_executor.js)

**Added Methods**:
- `_executeReadAgentHistory(ctx, args)` - 执行读取历史会话工具
- `_executeListAvailableConversations(ctx, args)` - 执行列出可用会话工具

**Added Tool Definitions**:
- `read_agent_history` - 查询历史会话工具定义
- `list_available_conversations` - 列出可用会话工具定义

### RuntimeTools
**File**: [src/platform/runtime/runtime_tools.js](../../src/platform/runtime/runtime_tools.js)

**Updated**: 将新工具注册到 `context` 工具组

### ToolGroupManager
**File**: [src/platform/extensions/tool_group_manager.js](../../src/platform/extensions/tool_group_manager.js)

**Updated**: 更新 `context` 工具组描述

---

## Testing

### Test File
[../../test/platform/disk_conversation_tools.test.js](../../test/platform/disk_conversation_tools.test.js)

### Test Results
✅ All 10 tests passing

**Test Coverage**:
- JSON 文件读取
- JSONL 文件读取
- 分页功能
- 角色筛选
- 时间范围筛选
- 最大返回数量限制
- 错误处理（文件不存在）
- 列出可用会话
- 无效 JSONL 行处理

**Run Tests**:
```bash
npm test -- test/platform/disk_conversation_tools.test.js
```

---

## Usage Examples

### Example 1: 查询已结束智能体的历史

```javascript
// 发现可用的智能体
const available = await executeToolCall(ctx, "list_available_conversations");
console.log(`Found ${available.count} agents`);

// 查询特定智能体的历史
const history = await executeToolCall(ctx, "read_agent_history", {
  agentId: "424735b5-d55f-46d4-b76a-855710cf07e2",
  limit: 20,
  includeSystemMessages: false
});
```

### Example 2: 查询其他智能体的经验

```javascript
// 查看某个专家智能体如何解决类似问题
const expertHistory = await executeToolCall(ctx, "read_agent_history", {
  agentId: "expert-developer-agent-id",
  roles: ["assistant"], // 只看专家的回答
  startDate: "2026-01-01T00:00:00Z"
});
```

### Example 3: 分页浏览长对话

```javascript
// 第一页
const page1 = await executeToolCall(ctx, "read_agent_history", {
  agentId: "some-agent-id",
  limit: 50,
  offset: 0
});

// 第二页
const page2 = await executeToolCall(ctx, "read_agent_history", {
  agentId: "some-agent-id",
  limit: 50,
  offset: 50
});
```

---

## Performance Considerations

### Optimization Strategies
1. **Lazy Loading**: 只读取需要的消息，不会加载整个文件
2. **Pagination**: 支持分页，避免一次性读取大量数据
3. **Filtering Early**: 在分页前先进行筛选，减少内存占用
4. **Max Limit**: 限制最多返回 200 条消息

### File Access
- JSON 文件：一次性读取整个文件到内存
- JSONL 文件：逐行读取，支持大文件

---

## Security Considerations

### Access Control
当前实现**没有严格的权限控制**：
- 任何智能体都可以查询任何其他智能体的历史
- 这符合 Agent Society 的"自组织"理念
- 未来可以根据需要添加权限检查

### Data Privacy
- 工具返回完整的消息内容（包括敏感信息）
- 智能体需要自行判断是否应该分享某些内容
- 可以通过 `roles` 参数限制返回的角色类型

---

## Comparison: Memory vs Disk Tools

| Feature | Memory Tools | Disk Tools |
|---------|--------------|------------|
| **Query Active Agents** | ✅ | ✅ |
| **Query Inactive Agents** | ❌ | ✅ |
| **Query After Restart** | ❌ | ✅ |
| **Cross-agent Queries** | Limited | ✅ Full |
| **Performance** | Fast (in-memory) | Slower (disk I/O) |
| **Data Freshness** | Real-time | As of last save |
| **Use Case** | Current conversation | Historical analysis |

---

## Future Enhancements

### Potential Improvements
1. **Full-text Search**: 在消息内容中搜索关键词
2. **Conversation Summary**: 提供会话摘要而不是完整消息
3. **Export Format**: 支持导出为 Markdown、PDF 等格式
4. **Conversation Comparison**: 比较两个智能体的对话模式
5. **Access Control**: 添加权限检查机制

---

## Tags
#conversation #history #query #disk #cross-agent #tools #llm
