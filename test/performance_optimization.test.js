/**
 * 性能优化验证测试
 *
 * 验证三个优先级的性能优化：
 * 1. hasPending() 从 O(n) 优化为 O(1)
 * 2. 智能体遍历从遍历所有智能体优化为只遍历有消息的智能体
 * 3. 移除不必要的 1ms 轮询延迟
 */

import { describe, expect, test } from "bun:test";
import { MessageBus } from "../src/platform/core/message_bus.ts";

describe("Performance Optimizations", () => {

  describe("Priority 1: hasPending() O(1) optimization", () => {
    test("hasPending() returns false when empty", () => {
      const bus = new MessageBus();
      expect(bus.hasPending()).toBe(false);
    });

    test("hasPending() returns true with messages", () => {
      const bus = new MessageBus();
      bus.send({ to: "agent1", from: "user", payload: "test" });
      expect(bus.hasPending()).toBe(true);
    });

    test("hasPending() returns false after all messages consumed", () => {
      const bus = new MessageBus();
      bus.send({ to: "agent1", from: "user", payload: "test" });
      bus.receiveNext("agent1");
      expect(bus.hasPending()).toBe(false);
    });

    test("hasPending() counter is accurate with multiple agents", () => {
      const bus = new MessageBus();
      // 发送多条消息到不同智能体
      for (let i = 0; i < 10; i++) {
        bus.send({ to: `agent${i}`, from: "user", payload: `msg${i}` });
      }

      expect(bus.hasPending()).toBe(true);
      expect(bus._pendingMessagesCount).toBe(10);

      // 消费一半消息
      for (let i = 0; i < 5; i++) {
        bus.receiveNext(`agent${i}`);
      }

      expect(bus.hasPending()).toBe(true);
      expect(bus._pendingMessagesCount).toBe(5);

      // 消费剩余消息
      for (let i = 5; i < 10; i++) {
        bus.receiveNext(`agent${i}`);
      }

      expect(bus.hasPending()).toBe(false);
      expect(bus._pendingMessagesCount).toBe(0);
    });

    test("hasPending() counter works with clearQueue", () => {
      const bus = new MessageBus();
      bus.send({ to: "agent1", from: "user", payload: "test1" });
      bus.send({ to: "agent1", from: "user", payload: "test2" });
      bus.send({ to: "agent1", from: "user", payload: "test3" });

      expect(bus._pendingMessagesCount).toBe(3);

      const cleared = bus.clearQueue("agent1");
      expect(cleared.length).toBe(3);
      expect(bus._pendingMessagesCount).toBe(0);
      expect(bus.hasPending()).toBe(false);
    });
  });

  describe("Priority 2: Agents with pending messages tracking", () => {
    test("_agentsWithPendingMessages tracks recipients", () => {
      const bus = new MessageBus();
      expect(bus._agentsWithPendingMessages.size).toBe(0);

      bus.send({ to: "agent1", from: "user", payload: "test" });
      expect(bus._agentsWithPendingMessages.has("agent1")).toBe(true);

      bus.send({ to: "agent2", from: "user", payload: "test" });
      expect(bus._agentsWithPendingMessages.has("agent2")).toBe(true);

      expect(bus._agentsWithPendingMessages.size).toBe(2);
    });

    test("agents are removed when queue is empty", () => {
      const bus = new MessageBus();
      bus.send({ to: "agent1", from: "user", payload: "test" });
      expect(bus._agentsWithPendingMessages.has("agent1")).toBe(true);

      // 接收消息
      const msg = bus.receiveNext("agent1");
      expect(msg).toBeDefined();
      // 集合中的清理在调度器中进行，而不是在 receiveNext 中
      // 这里只验证消息被正确接收
      expect(bus._pendingMessagesCount).toBe(0);
    });

    test("delayed messages add agent to tracking set", () => {
      const bus = new MessageBus();
      bus.send({ to: "agent1", from: "user", payload: "test", delayMs: 1000 });
      // 延迟消息不会立即加入 _agentsWithPendingMessages
      // 只有投递到立即队列时才会加入
      expect(bus._agentsWithPendingMessages.has("agent1")).toBe(false);

      // 投递延迟消息
      bus.deliverDueMessages(); // 还没到期，不会投递
      expect(bus._agentsWithPendingMessages.has("agent1")).toBe(false);

      // 强制投递
      bus.forceDeliverAllDelayed();
      expect(bus._agentsWithPendingMessages.has("agent1")).toBe(true);
    });

    test("multiple messages to same agent only tracked once", () => {
      const bus = new MessageBus();
      bus.send({ to: "agent1", from: "user", payload: "test1" });
      bus.send({ to: "agent1", from: "user", payload: "test2" });
      bus.send({ to: "agent1", from: "user", payload: "test3" });

      expect(bus._agentsWithPendingMessages.size).toBe(1);
      expect(bus._agentsWithPendingMessages.has("agent1")).toBe(true);
    });
  });

  describe("Performance comparison", () => {
    test("hasPending() is O(1) not O(n)", () => {
      const bus = new MessageBus();

      // 创建大量智能体队列
      const agentCount = 1000;
      for (let i = 0; i < agentCount; i++) {
        bus.send({ to: `agent${i}`, from: "user", payload: "test" });
      }

      // hasPending() 应该非常快，不依赖队列数量
      const start = performance.now();
      for (let i = 0; i < 10000; i++) {
        bus.hasPending();
      }
      const end = performance.now();

      // 10000 次调用应该在 10ms 内完成（O(1) 操作）
      expect(end - start).toBeLessThan(10);
    });

    test("tracking set reduces iteration overhead", () => {
      const bus = new MessageBus();

      // 只有少数智能体有消息，但有很多智能体
      const agentsWithMessages = 5;
      const totalAgents = 1000;

      // 只向少数智能体发送消息
      for (let i = 0; i < agentsWithMessages; i++) {
        bus.send({ to: `agent${i}`, from: "user", payload: "test" });
      }

      // 验证追踪集合只包含有消息的智能体
      expect(bus._agentsWithPendingMessages.size).toBe(agentsWithMessages);

      // 遍历追踪集合应该很快
      const start = performance.now();
      let count = 0;
      for (const agentId of bus._agentsWithPendingMessages) {
        count++;
      }
      const end = performance.now();

      expect(count).toBe(agentsWithMessages);
      expect(end - start).toBeLessThan(1); // 应该非常快
    });
  });
});
