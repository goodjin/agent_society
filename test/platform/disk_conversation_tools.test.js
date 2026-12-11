/**
 * 测试从磁盘读取历史会话的工具
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { ConversationManager } from "../../src/platform/services/conversation/conversation_manager.ts";
import path from "node:path";
import { writeFile, mkdir, rm } from "node:fs/promises";

describe("ConversationManager - 磁盘历史会话读取工具", () => {
  let testDir;
  let manager;

  beforeEach(async () => {
    // 创建唯一的测试目录
    testDir = path.join(process.cwd(), `test-temp-conversations-${Date.now()}`);
    await mkdir(testDir, { recursive: true });

    // 创建 ConversationManager 实例
    manager = new ConversationManager({
      maxContextMessages: 100,
      conversationsDir: testDir
    });
  });

  afterEach(async () => {
    // 清理测试目录
    if (testDir) {
      try {
        await rm(testDir, { recursive: true, force: true });
        // 同时清理可能的 web/messages 目录
        const webDir = path.join(path.dirname(testDir), "web");
        await rm(webDir, { recursive: true, force: true });
      } catch (error) {
        // 忽略清理错误
      }
    }
  });

  describe("readHistoryFromDisk", () => {
    it("应该从 JSON 文件读取历史会话", async () => {
      const agentId = "test-agent-json";

      // 创建测试 JSON 文件
      const testData = {
        agentId,
        messages: [
          { role: "system", content: "System prompt" },
          { role: "user", content: "Hello", timestamp: "2026-01-29T10:00:00Z" },
          { role: "assistant", content: "Hi there!", timestamp: "2026-01-29T10:00:01Z" },
          { role: "user", content: "How are you?", timestamp: "2026-01-29T10:00:02Z" }
        ],
        updatedAt: "2026-01-29T10:00:02Z"
      };

      const filePath = path.join(testDir, `${agentId}.json`);
      await writeFile(filePath, JSON.stringify(testData, null, 2), "utf8");

      // 读取历史
      const result = await manager.readHistoryFromDisk(agentId, {
        limit: 10,
        includeSystemMessages: false
      });

      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.source, "json");
      assert.strictEqual(result.messages.length, 3); // 不包含系统消息
      assert.strictEqual(result.total, 3);
    });

    it("应该支持分页", async () => {
      const agentId = "test-agent-pagination";

      // 创建包含 10 条消息的测试数据
      const messages = [];
      for (let i = 0; i < 10; i++) {
        messages.push({
          role: "user",
          content: `Message ${i}`,
          timestamp: `2026-01-29T10:00:0${i}.000Z`
        });
      }

      const testData = {
        agentId,
        messages,
        updatedAt: "2026-01-29T10:00:09Z"
      };

      const filePath = path.join(testDir, `${agentId}.json`);
      await writeFile(filePath, JSON.stringify(testData, null, 2), "utf8");

      // 第一页
      const page1 = await manager.readHistoryFromDisk(agentId, { limit: 5, offset: 0 });
      assert.strictEqual(page1.messages.length, 5);
      assert.strictEqual(page1.total, 10);
      assert.strictEqual(page1.hasMore, true);

      // 第二页
      const page2 = await manager.readHistoryFromDisk(agentId, { limit: 5, offset: 5 });
      assert.strictEqual(page2.messages.length, 5);
      assert.strictEqual(page2.total, 10);
      assert.strictEqual(page2.hasMore, false);
    });

    it("应该支持按角色筛选", async () => {
      const agentId = "test-agent-roles";

      const testData = {
        agentId,
        messages: [
          { role: "system", content: "System prompt" },
          { role: "user", content: "User message 1" },
          { role: "assistant", content: "Assistant message 1" },
          { role: "user", content: "User message 2" },
          { role: "assistant", content: "Assistant message 2" }
        ],
        updatedAt: "2026-01-29T10:00:00Z"
      };

      const filePath = path.join(testDir, `${agentId}.json`);
      await writeFile(filePath, JSON.stringify(testData, null, 2), "utf8");

      const result = await manager.readHistoryFromDisk(agentId, { roles: ["user"] });
      assert.strictEqual(result.messages.length, 2);
      assert.strictEqual(result.messages[0].role, "user");
      assert.strictEqual(result.messages[1].role, "user");
    });

    it("应该支持按时间范围筛选", async () => {
      const agentId = "test-agent-timerange";

      const testData = {
        agentId,
        messages: [
          { role: "user", content: "Message 1", timestamp: "2026-01-29T10:00:00Z" },
          { role: "user", content: "Message 2", timestamp: "2026-01-29T11:00:00Z" },
          { role: "user", content: "Message 3", timestamp: "2026-01-29T12:00:00Z" }
        ],
        updatedAt: "2026-01-29T12:00:00Z"
      };

      const filePath = path.join(testDir, `${agentId}.json`);
      await writeFile(filePath, JSON.stringify(testData, null, 2), "utf8");

      const result = await manager.readHistoryFromDisk(agentId, {
        startDate: "2026-01-29T10:30:00Z",
        endDate: "2026-01-29T11:30:00Z"
      });

      assert.strictEqual(result.messages.length, 1);
      assert.strictEqual(result.messages[0].content, "Message 2");
    });

    it("应该在文件不存在时返回错误", async () => {
      const result = await manager.readHistoryFromDisk("nonexistent-agent");
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error, "conversation_file_not_found");
    });

    it("应该限制最大返回数量", async () => {
      const agentId = "test-agent-limit";

      // 创建 300 条消息
      const messages = [];
      for (let i = 0; i < 300; i++) {
        messages.push({ role: "user", content: `Message ${i}` });
      }

      const testData = {
        agentId,
        messages,
        updatedAt: "2026-01-29T10:00:00Z"
      };

      const filePath = path.join(testDir, `${agentId}.json`);
      await writeFile(filePath, JSON.stringify(testData, null, 2), "utf8");

      // 请求超过 200 条
      const result = await manager.readHistoryFromDisk(agentId, { limit: 300 });
      assert.strictEqual(result.messages.length, 200);
    });
  });

  describe("listAvailableConversations", () => {
    it("应该列出所有可用的会话文件", async () => {
      // 创建几个测试文件
      const agentIds = ["agent-1", "agent-2", "agent-3"];

      for (const agentId of agentIds) {
        const testData = {
          agentId,
          messages: [{ role: "user", content: "Test message" }],
          updatedAt: "2026-01-29T10:00:00Z"
        };

        const filePath = path.join(testDir, `${agentId}.json`);
        await writeFile(filePath, JSON.stringify(testData, null, 2), "utf8");
      }

      const result = await manager.listAvailableConversations();

      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.agentIds.length, 3);
      assert(result.agentIds.includes("agent-1"));
      assert(result.agentIds.includes("agent-2"));
      assert(result.agentIds.includes("agent-3"));
    });

    it("应该在目录为空时返回空列表", async () => {
      const result = await manager.listAvailableConversations();
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.agentIds.length, 0);
    });
  });

  describe("_readFromJsonlFile", () => {
    it("应该从 JSONL 文件读取历史会话", async () => {
      const agentId = "test-agent-jsonl";

      // 创建测试 JSONL 文件
      const lines = [
        JSON.stringify({ role: "system", content: "System prompt" }),
        JSON.stringify({ role: "user", content: "Hello", timestamp: "2026-01-29T10:00:00Z" }),
        JSON.stringify({ role: "assistant", content: "Hi there!", timestamp: "2026-01-29T10:00:01Z" }),
        JSON.stringify({ role: "user", content: "How are you?", timestamp: "2026-01-29T10:00:02Z" })
      ];

      const webMessagesDir = path.join(path.dirname(testDir), "web", "messages");
      await mkdir(webMessagesDir, { recursive: true });

      const filePath = path.join(webMessagesDir, `${agentId}.jsonl`);
      await writeFile(filePath, lines.join("\n"), "utf8");

      // 读取历史
      const result = await manager.readHistoryFromDisk(agentId, {
        limit: 10,
        includeSystemMessages: false
      });

      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.source, "jsonl");
      assert.strictEqual(result.messages.length, 3); // 不包含系统消息
      assert.strictEqual(result.total, 3);
    });

    it("应该跳过无效的 JSONL 行", async () => {
      const agentId = "test-agent-jsonl-invalid";

      // 创建包含无效行的 JSONL 文件
      const lines = [
        JSON.stringify({ role: "user", content: "Valid message 1" }),
        "invalid json line",
        JSON.stringify({ role: "user", content: "Valid message 2" }),
        "",
        JSON.stringify({ role: "user", content: "Valid message 3" })
      ];

      const webMessagesDir = path.join(path.dirname(testDir), "web", "messages");
      await mkdir(webMessagesDir, { recursive: true });

      const filePath = path.join(webMessagesDir, `${agentId}.jsonl`);
      await writeFile(filePath, lines.join("\n"), "utf8");

      // 读取历史
      const result = await manager.readHistoryFromDisk(agentId);

      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.messages.length, 3); // 只读取有效的行
    });
  });
});
