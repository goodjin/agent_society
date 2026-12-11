/**
 * 测试新增的历史会话记录查询工具
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { ConversationManager } from "../../src/platform/services/conversation/conversation_manager.ts";

describe("ConversationManager - 历史会话记录查询工具", () => {
  let manager;

  beforeEach(() => {
    manager = new ConversationManager({
      maxContextMessages: 100
    });
  });

  describe("getConversationHistory", () => {
    it("应该返回空数组当智能体不存在时", () => {
      const result = manager.getConversationHistory("nonexistent");
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error, "conversation_not_found");
    });

    it("应该返回所有消息（不包含系统消息）", () => {
      const agentId = "test-agent-1";
      manager.ensureConversation(agentId, "System prompt");

      // 添加一些测试消息
      const conv = manager.getConversation(agentId);
      conv.push(
        { role: "user", content: "Hello", timestamp: "2026-01-29T10:00:00Z" },
        { role: "assistant", content: "Hi there!", timestamp: "2026-01-29T10:00:01Z" },
        { role: "user", content: "How are you?", timestamp: "2026-01-29T10:00:02Z" }
      );

      const result = manager.getConversationHistory(agentId);
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.messages.length, 3);
      assert.strictEqual(result.total, 3);
    });

    it("应该支持分页", () => {
      const agentId = "test-agent-2";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      for (let i = 0; i < 10; i++) {
        conv.push({ role: "user", content: `Message ${i}` });
      }

      // 第一页
      const page1 = manager.getConversationHistory(agentId, { limit: 5, offset: 0 });
      assert.strictEqual(page1.messages.length, 5);
      assert.strictEqual(page1.total, 10);
      assert.strictEqual(page1.offset, 0);
      assert.strictEqual(page1.hasMore, true);

      // 第二页
      const page2 = manager.getConversationHistory(agentId, { limit: 5, offset: 5 });
      assert.strictEqual(page2.messages.length, 5);
      assert.strictEqual(page2.total, 10);
      assert.strictEqual(page2.offset, 5);
      assert.strictEqual(page2.hasMore, false);
    });

    it("应该支持按角色筛选", () => {
      const agentId = "test-agent-3";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      conv.push(
        { role: "user", content: "User message 1" },
        { role: "assistant", content: "Assistant message 1" },
        { role: "user", content: "User message 2" },
        { role: "assistant", content: "Assistant message 2" }
      );

      const result = manager.getConversationHistory(agentId, { roles: ["user"] });
      assert.strictEqual(result.messages.length, 2);
      assert.strictEqual(result.messages[0].role, "user");
      assert.strictEqual(result.messages[1].role, "user");
    });

    it("应该支持包含系统消息", () => {
      const agentId = "test-agent-4";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      conv.push(
        { role: "user", content: "User message" }
      );

      // 不包含系统消息
      const withoutSystem = manager.getConversationHistory(agentId, { includeSystemMessages: false });
      assert.strictEqual(withoutSystem.messages.length, 1);

      // 包含系统消息
      const withSystem = manager.getConversationHistory(agentId, { includeSystemMessages: true });
      assert.strictEqual(withSystem.messages.length, 2);
      assert.strictEqual(withSystem.messages[0].role, "system");
    });

    it("应该支持按时间范围筛选", () => {
      const agentId = "test-agent-5";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      conv.push(
        { role: "user", content: "Message 1", timestamp: "2026-01-29T10:00:00Z" },
        { role: "user", content: "Message 2", timestamp: "2026-01-29T11:00:00Z" },
        { role: "user", content: "Message 3", timestamp: "2026-01-29T12:00:00Z" }
      );

      const result = manager.getConversationHistory(agentId, {
        startDate: "2026-01-29T10:30:00Z",
        endDate: "2026-01-29T11:30:00Z"
      });

      assert.strictEqual(result.messages.length, 1);
      assert.strictEqual(result.messages[0].content, "Message 2");
    });

    it("应该限制最大返回数量", () => {
      const agentId = "test-agent-6";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      for (let i = 0; i < 300; i++) {
        conv.push({ role: "user", content: `Message ${i}` });
      }

      // 请求超过200条，应该被限制
      const result = manager.getConversationHistory(agentId, { limit: 300 });
      assert.strictEqual(result.messages.length, 200);
    });
  });

  describe("getConversationStats", () => {
    it("应该返回错误当智能体不存在时", () => {
      const result = manager.getConversationStats("nonexistent");
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error, "conversation_not_found");
    });

    it("应该返回会话统计信息", () => {
      const agentId = "test-agent-7";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      conv.push(
        { role: "user", content: "User message 1", timestamp: "2026-01-29T10:00:00Z" },
        { role: "assistant", content: "Assistant message 1", timestamp: "2026-01-29T11:00:00Z" },
        { role: "user", content: "User message 2", timestamp: "2026-01-29T12:00:00Z" }
      );

      const result = manager.getConversationStats(agentId);
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.stats.totalMessages, 4); // 包含系统消息
      assert.strictEqual(result.stats.messagesByRole.system, 1);
      assert.strictEqual(result.stats.messagesByRole.user, 2);
      assert.strictEqual(result.stats.messagesByRole.assistant, 1);
      assert.strictEqual(result.stats.hasToolCalls, false);
      assert.strictEqual(result.stats.firstMessageTime, "2026-01-29T10:00:00Z");
      assert.strictEqual(result.stats.lastMessageTime, "2026-01-29T12:00:00Z");
    });

    it("应该检测到工具调用", () => {
      const agentId = "test-agent-8";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      conv.push({
        role: "assistant",
        content: "Let me call a tool",
        tool_calls: [
          { id: "call_123", type: "function", function: { name: "test_tool", arguments: "{}" } }
        ]
      });

      const result = manager.getConversationStats(agentId);
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.stats.hasToolCalls, true);
    });

    it("应该处理没有时间戳的消息", () => {
      const agentId = "test-agent-9";
      manager.ensureConversation(agentId, "System prompt");

      const conv = manager.getConversation(agentId);
      conv.push(
        { role: "user", content: "Message without timestamp" }
      );

      const result = manager.getConversationStats(agentId);
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.stats.firstMessageTime, null);
      assert.strictEqual(result.stats.lastMessageTime, null);
    });
  });
});
