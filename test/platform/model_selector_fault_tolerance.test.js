import { describe, test, expect } from "bun:test";
import { ModelSelector } from "../../src/platform/services/llm/model_selector.ts";

// Mock ServiceRegistry
class MockServiceRegistry {
  constructor(services = []) {
    this._services = new Map(services.map(s => [s.id, s]));
  }

  hasServices() {
    return this._services.size > 0;
  }

  getServices(options = {}) {
    const { includeDisabled = false } = options;
    const services = Array.from(this._services.values());

    if (includeDisabled) {
      return services;
    }

    // 只返回启用的服务（weight > 0）
    return services.filter(service => service.weight > 0);
  }

  getServiceById(id, options = {}) {
    return this._services.get(id) ?? null;
  }

  getServiceCount() {
    return this._services.size;
  }
}

describe("ModelSelector (简化版本 - 基于权重)", () => {
  describe("基础功能测试", () => {
    test("空服务注册表时返回 null", async () => {
      const emptyRegistry = new MockServiceRegistry([]);

      const selector = new ModelSelector({
        serviceRegistry: emptyRegistry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const result = await selector.selectService("test-agent");

      expect(result.serviceId).toBeNull();
      expect(result.reason).toContain("没有可用的 LLM 服务");
    });

    test("单个服务时直接返回", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const result = await selector.selectService("test-agent");

      expect(result.serviceId).toBe("service-1");
      expect(result.fromCache).toBe(false);
    });

    test("多个服务时根据权重选择", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 70,
          capabilityTags: ["测试"],
          description: "测试描述"
        },
        {
          id: "service-2",
          name: "服务2",
          weight: 30,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      // 多次选择，service-1 应该被选中的次数更多
      const counts = { "service-1": 0, "service-2": 0 };
      const trials = 100;

      for (let i = 0; i < trials; i++) {
        const result = await selector.selectService(`agent-${i}`);
        if (result.serviceId) {
          counts[result.serviceId]++;
        }
      }

      // service-1 的权重是 70，service-2 的权重是 30
      // 所以 service-1 被选中的次数应该更多
      expect(counts["service-1"]).toBeGreaterThan(counts["service-2"]);

      // 但 service-2 也应该被选中一些次数
      expect(counts["service-2"]).toBeGreaterThan(0);
    });

    test("root 智能体不使用缓存", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCache: true,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const result1 = await selector.selectService("root");
      const result2 = await selector.selectService("root");

      expect(result1.fromCache).toBe(false);
      expect(result2.fromCache).toBe(false);
    });

    test("普通智能体使用缓存", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCache: true,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const result1 = await selector.selectService("agent-1");
      const result2 = await selector.selectService("agent-1");

      expect(result1.fromCache).toBe(false);
      expect(result2.fromCache).toBe(true);
      expect(result1.serviceId).toBe(result2.serviceId);
    });

    test("不同智能体不共享缓存", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCache: true,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const result1 = await selector.selectService("agent-1");
      const result2 = await selector.selectService("agent-2");

      expect(result1.fromCache).toBe(false);
      expect(result2.fromCache).toBe(false);
    });
  });

  describe("故障转移测试", () => {
    test("记录成功后重置失败计数", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: true,
        enableHealthCheck: false
      });

      // 记录两次失败
      await selector.recordFailure("service-1", new Error("测试失败"));

      const status1 = selector.getServiceStatus("service-1");
      expect(status1.failureCount).toBe(1);

      // 记录成功
      await selector.recordSuccess("service-1");

      const status2 = selector.getServiceStatus("service-1");
      expect(status2.failureCount).toBe(0);
    });

    test("连续失败超过阈值时应故障转移", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: true,
        enableHealthCheck: false
      });

      // 记录三次失败
      for (let i = 0; i < 3; i++) {
        const shouldFallback = await selector.recordFailure("service-1", new Error("测试失败"));
        if (i >= 2) {
          expect(shouldFallback).toBe(true);
        }
      }

      const status = selector.getServiceStatus("service-1");
      expect(status.failureCount).toBe(3);
    });

    test("认证错误立即故障转移", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const shouldFallback = await selector.recordFailure(
        "service-1",
        new Error("authentication failed: invalid api key")
      );

      expect(shouldFallback).toBe(true);
    });

    test("支持排除故障服务", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 50,
          capabilityTags: ["测试"],
          description: "测试描述"
        },
        {
          id: "service-2",
          name: "服务2",
          weight: 50,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      // 排除 service-1
      const result = await selector.selectService("test-agent", {
        excludedServiceIds: ["service-1"]
      });

      expect(result.serviceId).toBe("service-2");
    });

    test("排除所有服务时返回 null", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      const result = await selector.selectService("test-agent", {
        excludedServiceIds: ["service-1"]
      });

      expect(result.serviceId).toBeNull();
      expect(result.reason).toContain("没有可用的 LLM 服务");
    });
  });

  describe("统计信息测试", () => {
    test("正确记录统计信息", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCache: true,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      // 第一次调用（缓存未命中）
      await selector.selectService("agent-1");
      // 第二次调用（缓存命中）
      await selector.selectService("agent-1");
      // 第三次调用（不同智能体，缓存未命中）
      await selector.selectService("agent-2");

      const stats = selector.getStats();

      expect(stats.totalSelections).toBe(3);
      expect(stats.cacheHits).toBe(1);
      expect(stats.cacheMisses).toBe(2);
      expect(stats.cacheSize).toBe(2);
      expect(stats.cacheHitRate).toBeGreaterThan(0);
    });

    test("可以重置统计信息", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      await selector.selectService("agent-1");

      let stats = selector.getStats();
      expect(stats.totalSelections).toBe(1);

      selector.resetStats();

      stats = selector.getStats();
      expect(stats.totalSelections).toBe(0);
    });
  });

  describe("缓存管理测试", () => {
    test("可以清除特定智能体的缓存", async () => {
      const registry = new MockServiceRegistry([
        {
          id: "service-1",
          name: "服务1",
          weight: 100,
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        serviceRegistry: registry,
        enableCache: true,
        enableCircuitBreaker: false,
        enableHealthCheck: false
      });

      // 第一次调用（缓存未命中）
      const result1 = await selector.selectService("agent-1");
      expect(result1.fromCache).toBe(false);

      // 第二次调用（缓存命中）
      const result2 = await selector.selectService("agent-1");
      expect(result2.fromCache).toBe(true);

      // 清除缓存
      selector.clearAgentCache("agent-1");

      // 第三次调用（缓存未命中）
      const result3 = await selector.selectService("agent-1");
      expect(result3.fromCache).toBe(false);
    });
  });
});
