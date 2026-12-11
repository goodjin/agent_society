import { describe, test, expect } from "bun:test";
import fc from "fast-check";
import { ModelSelector } from "../../src/platform/services/llm/model_selector.ts";

// Mock LlmClient
class MockLlmClient {
  constructor(responseGenerator) {
    this.responseGenerator = responseGenerator;
    this.callCount = 0;
    this.lastMessages = null;
  }

  async chat(input) {
    this.callCount++;
    this.lastMessages = input.messages;
    const response = this.responseGenerator ? this.responseGenerator(input) : { content: '{"serviceId": null, "reason": "mock"}' };
    return response;
  }
}

// Mock ServiceRegistry
class MockServiceRegistry {
  constructor(services = []) {
    this._services = new Map(services.map(s => [s.id, s]));
  }

  hasServices() {
    return this._services.size > 0;
  }

  getServices() {
    return Array.from(this._services.values());
  }

  getServiceById(id) {
    return this._services.get(id) ?? null;
  }
}

// 生成有效的服务配置
const validServiceConfigArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0 && !s.includes('"')),
  name: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
  baseURL: fc.webUrl(),
  model: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
  apiKey: fc.string({ minLength: 0, maxLength: 100 }),
  capabilityTags: fc.array(fc.string({ minLength: 1, maxLength: 50 }), { minLength: 1, maxLength: 5 }),
  description: fc.string({ minLength: 0, maxLength: 200 })
});

describe("ModelSelector", () => {
  describe("基础功能测试", () => {
    test("空服务注册表时返回 null 且不调用 LLM", async () => {
      const mockLlm = new MockLlmClient();
      const emptyRegistry = new MockServiceRegistry([]);

      const selector = new ModelSelector({
        llmClient: mockLlm,
        serviceRegistry: emptyRegistry
      });

      const result = await selector.selectService("测试角色提示词");

      expect(result.serviceId).toBeNull();
      expect(mockLlm.callCount).toBe(0);
    });

    test("有服务时根据模式进行选择", async () => {
      const mockLlm = new MockLlmClient(() => ({
        content: '{"serviceId": "test-service", "reason": "匹配测试"}'
      }));

      const registry = new MockServiceRegistry([
        {
          id: "test-service",
          name: "测试服务",
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        llmClient: mockLlm,
        serviceRegistry: registry,
        mode: "llm-based"
      });

      const result = await selector.selectService("测试角色提示词");

      expect(result.serviceId).toBe("test-service");
      expect(mockLlm.callCount).toBe(1);
    });

    test("LLM 返回无效服务 ID 时返回 null", async () => {
      const mockLlm = new MockLlmClient(() => ({
        content: '{"serviceId": "non-existent-service", "reason": "测试"}'
      }));

      const registry = new MockServiceRegistry([
        {
          id: "valid-service",
          name: "有效服务",
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        llmClient: mockLlm,
        serviceRegistry: registry,
        mode: "llm-based"
      });

      const result = await selector.selectService("测试角色提示词");

      expect(result.serviceId).toBeNull();
    });

    test("LLM 调用异常时返回 null", async () => {
      const mockLlm = new MockLlmClient(() => {
        throw new Error("模拟 LLM 调用失败");
      });

      const registry = new MockServiceRegistry([
        {
          id: "test-service",
          name: "测试服务",
          capabilityTags: ["测试"],
          description: "测试描述"
        }
      ]);

      const selector = new ModelSelector({
        llmClient: mockLlm,
        serviceRegistry: registry,
        mode: "llm-based"
      });

      const result = await selector.selectService("测试角色提示词");

      expect(result.serviceId).toBeNull();
      expect(result.reason).toContain("异常");
    });
  });

  describe("优化功能测试", () => {
    describe("基于规则的选择", () => {
      test("编程相关关键词选择编程模型", async () => {
        const mockLlm = new MockLlmClient();

        const registry = new MockServiceRegistry([
          {
            id: "code-service",
            name: "编程服务",
            capabilityTags: ["编程", "代码"],
            description: "专业的编程模型"
          },
          {
            id: "general-service",
            name: "通用服务",
            capabilityTags: ["通用"],
            description: "通用模型"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "rule-based"
        });

        const result = await selector.selectService("你是一个专业的代码开发助手，负责编写和调试程序");

        expect(result.serviceId).toBe("code-service");
        expect(mockLlm.callCount).toBe(0); // 规则模式不调用 LLM
      });

      test("写作相关关键词选择写作模型", async () => {
        const mockLlm = new MockLlmClient();

        const registry = new MockServiceRegistry([
          {
            id: "writing-service",
            name: "写作服务",
            capabilityTags: ["写作", "文本"],
            description: "专业的写作模型"
          },
          {
            id: "general-service",
            name: "通用服务",
            capabilityTags: ["通用"],
            description: "通用模型"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "rule-based"
        });

        const result = await selector.selectService("你是一个专业的写作助手，负责创作高质量的文章和文案内容");

        expect(result.serviceId).toBe("writing-service");
        expect(mockLlm.callCount).toBe(0);
      });

      test("无匹配关键词时返回默认服务", async () => {
        const mockLlm = new MockLlmClient();

        const registry = new MockServiceRegistry([
          {
            id: "service-1",
            name: "服务1",
            capabilityTags: ["通用"],
            description: "通用服务"
          },
          {
            id: "service-2",
            name: "服务2",
            capabilityTags: ["通用"],
            description: "通用服务2"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "rule-based"
        });

        const result = await selector.selectService("这是一个普通的角色提示词");

        expect(result.serviceId).toBe("service-1"); // 返回第一个服务
        expect(mockLlm.callCount).toBe(0);
      });
    });

    describe("缓存机制", () => {
      test("缓存命中时避免 LLM 调用", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "test-service", "reason": "匹配"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "test-service",
            name: "测试服务",
            capabilityTags: ["测试"],
            description: "测试描述"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "llm-based",
          enableCache: true
        });

        // 第一次调用
        const result1 = await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(1);

        // 第二次调用相同内容，应该从缓存获取
        const result2 = await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(1); // 没有增加
        expect(result2.serviceId).toBe(result1.serviceId);

        const stats = selector.getStats();
        expect(stats.cacheHits).toBe(1);
        expect(stats.cacheMisses).toBe(1);
      });

      test("缓存失效后重新调用 LLM", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "test-service", "reason": "匹配"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "test-service",
            name: "测试服务",
            capabilityTags: ["测试"],
            description: "测试描述"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "llm-based",
          enableCache: true,
          cacheTTL: 100 // 100ms 过期
        });

        // 第一次调用
        await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(1);

        // 立即再次调用，应该命中缓存
        await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(1);

        // 等待缓存过期
        await new Promise(resolve => setTimeout(resolve, 150));

        // 缓存过期后，应该重新调用 LLM
        await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(2);
      });

      test("不同角色提示词不共享缓存", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "test-service", "reason": "匹配"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "test-service",
            name: "测试服务",
            capabilityTags: ["测试"],
            description: "测试描述"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "llm-based",
          enableCache: true
        });

        await selector.selectService("角色1");
        expect(mockLlm.callCount).toBe(1);

        await selector.selectService("角色2");
        expect(mockLlm.callCount).toBe(2); // 缓存未命中
      });

      test("可以手动清空缓存", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "test-service", "reason": "匹配"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "test-service",
            name: "测试服务",
            capabilityTags: ["测试"],
            description: "测试描述"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "llm-based",
          enableCache: true
        });

        await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(1);

        selector.clearCache();

        await selector.selectService("测试角色");
        expect(mockLlm.callCount).toBe(2); // 缓存已清空
      });
    });

    describe("混合模式", () => {
      test("简单场景使用规则选择", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "llm-service", "reason": "LLM选择"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "code-service",
            name: "编程服务",
            capabilityTags: ["编程"],
            description: "编程模型"
          },
          {
            id: "general-service",
            name: "通用服务",
            capabilityTags: ["通用"],
            description: "通用模型"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "hybrid"
        });

        // 简单且明确的编程场景
        const result = await selector.selectService("你是一个专业的代码开发助手，负责编写和调试程序");

        expect(result.serviceId).toBe("code-service");
        expect(mockLlm.callCount).toBe(0); // 使用规则，不调用 LLM

        const stats = selector.getStats();
        expect(stats.ruleBasedSelections).toBe(1);
      });

      test("复杂场景使用 LLM 选择", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "complex-service", "reason": "LLM分析"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "code-service",
            name: "编程服务",
            capabilityTags: ["编程"],
            description: "编程模型"
          },
          {
            id: "complex-service",
            name: "复杂服务",
            capabilityTags: ["通用"],
            description: "通用模型"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "hybrid"
        });

        // 复杂且长的提示词
        const complexPrompt = "你是一个专业的助手，负责处理各种复杂的任务。你的工作包括：编写代码、创作文章、分析数据、生成图像等多种职责。你需要根据具体的需求灵活切换不同的能力。";

        const result = await selector.selectService(complexPrompt);

        expect(result.serviceId).toBe("complex-service");
        expect(mockLlm.callCount).toBe(1); // 使用 LLM

        const stats = selector.getStats();
        expect(stats.llmBasedSelections).toBe(1);
      });

      test("只有一个服务时直接返回", async () => {
        const mockLlm = new MockLlmClient();

        const registry = new MockServiceRegistry([
          {
            id: "only-service",
            name: "唯一服务",
            capabilityTags: ["通用"],
            description: "唯一的服务"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "hybrid"
        });

        const result = await selector.selectService("任意角色提示词");

        expect(result.serviceId).toBe("only-service");
        expect(mockLlm.callCount).toBe(0); // 不需要选择
      });
    });

    describe("统计信息", () => {
      test("正确记录统计信息", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "test-service", "reason": "匹配"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "code-service",
            name: "编程服务",
            capabilityTags: ["编程"],
            description: "编程模型"
          },
          {
            id: "general-service",
            name: "通用服务",
            capabilityTags: ["通用"],
            description: "通用模型"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "hybrid",
          enableCache: true
        });

        // 规则选择（需要明确的编程关键词）
        await selector.selectService("你是一个专业的代码开发助手，负责编写和调试程序");
        // LLM 选择
        await selector.selectService("这是一个很长很复杂的角色提示词，包含多种不同的能力和职责要求");
        // 缓存命中
        await selector.selectService("你是一个专业的代码开发助手，负责编写和调试程序");

        const stats = selector.getStats();

        expect(stats.totalSelections).toBe(3);
        expect(stats.ruleBasedSelections).toBe(1);
        expect(stats.llmBasedSelections).toBe(1);
        expect(stats.cacheHits).toBe(1);
        expect(stats.cacheMisses).toBe(2);
        expect(stats.cacheHitRate).toBeGreaterThan(0);
      });

      test("可以重置统计信息", async () => {
        const mockLlm = new MockLlmClient(() => ({
          content: '{"serviceId": "test-service", "reason": "匹配"}'
        }));

        const registry = new MockServiceRegistry([
          {
            id: "test-service",
            name: "测试服务",
            capabilityTags: ["测试"],
            description: "测试描述"
          }
        ]);

        const selector = new ModelSelector({
          llmClient: mockLlm,
          serviceRegistry: registry,
          mode: "llm-based"
        });

        await selector.selectService("测试角色");

        let stats = selector.getStats();
        expect(stats.totalSelections).toBe(1);

        selector.resetStats();

        stats = selector.getStats();
        expect(stats.totalSelections).toBe(0);
      });
    });
  });

  /**
   * Feature: llm-service-selector, Property 5: 空配置跳过选择
   * *For any* 角色创建操作，当服务注册表为空时，模型选择器应返回 null 且不调用 LLM 进行选择。
   * **Validates: Requirements 3.2**
   */
  describe("Property 5: 空配置跳过选择", () => {
    test("任意角色提示词，空注册表时不调用 LLM", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 0, maxLength: 1000 }),
          async (rolePrompt) => {
            const mockLlm = new MockLlmClient();
            const emptyRegistry = new MockServiceRegistry([]);
            
            const selector = new ModelSelector({
              llmClient: mockLlm,
              serviceRegistry: emptyRegistry
            });
            
            const result = await selector.selectService(rolePrompt);
            
            // 服务注册表为空时，应返回 null 且不调用 LLM
            expect(result.serviceId).toBeNull();
            expect(selector.getLlmCallCount()).toBe(0);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  /**
   * Feature: llm-service-selector, Property 6: 选择结果解析与验证
   * *For any* LLM 返回的选择结果，当 serviceId 在注册表中存在时应返回该 ID；
   * 当 serviceId 无效或不存在时应返回 null。
   * **Validates: Requirements 3.4, 3.5**
   */
  describe("Property 6: 选择结果解析与验证", () => {
    test("LLM 返回有效服务 ID 时正确返回", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(validServiceConfigArb, { minLength: 1, maxLength: 5 }),
          fc.nat({ max: 4 }),
          async (services, selectedIndex) => {
            // 确保每个服务有唯一 ID
            const uniqueServices = services.map((s, i) => ({
              ...s,
              id: `service-${i}`
            }));
            
            const actualIndex = selectedIndex % uniqueServices.length;
            const selectedService = uniqueServices[actualIndex];
            
            const mockLlm = new MockLlmClient(() => ({
              content: JSON.stringify({
                serviceId: selectedService.id,
                reason: "测试选择"
              })
            }));
            
            const registry = new MockServiceRegistry(uniqueServices);

            const selector = new ModelSelector({
              llmClient: mockLlm,
              serviceRegistry: registry,
              mode: "llm-based"
            });
            
            const result = await selector.selectService("测试角色");
            
            // 有效的服务 ID 应该被正确返回
            expect(result.serviceId).toBe(selectedService.id);
          }
        ),
        { numRuns: 100 }
      );
    });

    test("LLM 返回无效服务 ID 时返回 null", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(validServiceConfigArb, { minLength: 1, maxLength: 5 }),
          fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
          async (services, invalidId) => {
            // 确保每个服务有唯一 ID，且 invalidId 不在其中
            const uniqueServices = services.map((s, i) => ({
              ...s,
              id: `valid-service-${i}`
            }));
            
            const actualInvalidId = `invalid-${invalidId}-${Date.now()}`;
            
            const mockLlm = new MockLlmClient(() => ({
              content: JSON.stringify({
                serviceId: actualInvalidId,
                reason: "测试无效选择"
              })
            }));
            
            const registry = new MockServiceRegistry(uniqueServices);

            const selector = new ModelSelector({
              llmClient: mockLlm,
              serviceRegistry: registry,
              mode: "llm-based"
            });
            
            const result = await selector.selectService("测试角色");
            
            // 无效的服务 ID 应该返回 null
            expect(result.serviceId).toBeNull();
          }
        ),
        { numRuns: 100 }
      );
    });

    test("LLM 返回 null serviceId 时正确处理", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(validServiceConfigArb, { minLength: 1, maxLength: 5 }),
          async (services) => {
            const uniqueServices = services.map((s, i) => ({
              ...s,
              id: `service-${i}`
            }));
            
            const mockLlm = new MockLlmClient(() => ({
              content: JSON.stringify({
                serviceId: null,
                reason: "没有合适的服务"
              })
            }));
            
            const registry = new MockServiceRegistry(uniqueServices);

            const selector = new ModelSelector({
              llmClient: mockLlm,
              serviceRegistry: registry,
              mode: "llm-based"
            });
            
            const result = await selector.selectService("测试角色");
            
            // null serviceId 应该被正确返回
            expect(result.serviceId).toBeNull();
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
