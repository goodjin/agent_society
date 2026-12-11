import { describe, it, expect, beforeEach, vi } from "vitest";
import { LlmClient } from "../../src/platform/services/llm/llm_client.ts";
import { createNoopModuleLogger } from "../../src/platform/utils/logger/logger.ts";

describe("LlmClient - 智能重试优化", () => {
  let client;
  let mockLogger;

  beforeEach(() => {
    mockLogger = {
      ...createNoopModuleLogger(),
      info: vi.fn().mockResolvedValue(undefined),
      warn: vi.fn().mockResolvedValue(undefined),
      error: vi.fn().mockResolvedValue(undefined),
      debug: vi.fn().mockResolvedValue(undefined),
      logLlmMetrics: vi.fn().mockResolvedValue(undefined)
    };

    client = new LlmClient({
      baseURL: "http://localhost:1234/v1",
      model: "test-model",
      apiKey: "test-key",
      maxRetries: 3,
      logger: mockLogger
    });

    // 重置统计
    client.resetRetryStats();
  });

  describe("默认配置优化", () => {
    it("应该将默认 maxRetries 从 3 减少到 2", () => {
      const defaultClient = new LlmClient({
        baseURL: "http://localhost:1234/v1",
        model: "test-model",
        apiKey: "test-key"
      });
      expect(defaultClient.maxRetries).toBe(2);
    });

    it("应该使用优化的默认重试配置", () => {
      const defaultClient = new LlmClient({
        baseURL: "http://localhost:1234/v1",
        model: "test-model",
        apiKey: "test-key"
      });
      expect(defaultClient.retryConfig).toEqual({
        initialDelayMs: 500,
        maxDelayMs: 2000,
        backoffStrategy: 'exponential'
      });
    });
  });

  describe("错误分类 (_isRetryableError)", () => {
    describe("可重试错误", () => {
      it("应该识别网络超时错误", () => {
        const error = new Error("ETIMEDOUT");
        error.code = "ETIMEDOUT";
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别连接重置错误", () => {
        const error = new Error("ECONNRESET");
        error.code = "ECONNRESET";
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别 5xx 服务器错误", () => {
        const error = new Error("Internal Server Error");
        error.status = 500;
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别 502 Bad Gateway 错误", () => {
        const error = new Error("Bad Gateway");
        error.status = 502;
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别 503 Service Unavailable 错误", () => {
        const error = new Error("Service Unavailable");
        error.status = 503;
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别 504 Gateway Timeout 错误", () => {
        const error = new Error("Gateway Timeout");
        error.status = 504;
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别 429 速率限制错误", () => {
        const error = new Error("Too Many Requests");
        error.status = 429;
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别网络错误消息", () => {
        const error = new Error("network error");
        expect(client._isRetryableError(error)).toBe(true);
      });

      it("应该识别连接超时消息", () => {
        const error = new Error("connection timed out");
        expect(client._isRetryableError(error)).toBe(true);
      });
    });

    describe("不可重试错误", () => {
      it("应该识别 400 Bad Request 错误", () => {
        const error = new Error("Bad Request");
        error.status = 400;
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("应该识别 401 Unauthorized 错误", () => {
        const error = new Error("Unauthorized");
        error.status = 401;
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("应该识别 403 Forbidden 错误", () => {
        const error = new Error("Forbidden");
        error.status = 403;
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("应该识别 404 Not Found 错误", () => {
        const error = new Error("Not Found");
        error.status = 404;
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("应该识别认证错误消息", () => {
        const error = new Error("invalid api key");
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("应该识别参数验证错误", () => {
        const error = new Error("validation error: invalid model");
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("应该识别配置错误", () => {
        const error = new Error("model not found");
        expect(client._isRetryableError(error)).toBe(false);
      });
    });

    describe("边界情况", () => {
      it("应该处理 null 错误", () => {
        expect(client._isRetryableError(null)).toBe(false);
      });

      it("应该处理 undefined 错误", () => {
        expect(client._isRetryableError(undefined)).toBe(false);
      });

      it("应该处理没有 message 的错误", () => {
        const error = {};
        expect(client._isRetryableError(error)).toBe(false);
      });

      it("默认情况下应该将未知错误标记为不可重试", () => {
        const error = new Error("some unknown error");
        expect(client._isRetryableError(error)).toBe(false);
      });
    });
  });

  describe("智能退避策略 (_calculateRetryDelay)", () => {
    it("应该使用指数退避策略（默认）", () => {
      client.retryConfig.backoffStrategy = 'exponential';
      client.retryConfig.initialDelayMs = 500;
      client.retryConfig.maxDelayMs = 2000;

      expect(client._calculateRetryDelay(0)).toBe(500); // 500 * 2^0
      expect(client._calculateRetryDelay(1)).toBe(1000); // 500 * 2^1
      expect(client._calculateRetryDelay(2)).toBe(2000); // 500 * 2^2 = 2000 (达到上限)
      expect(client._calculateRetryDelay(3)).toBe(2000); // 500 * 2^3 = 4000 → 2000 (限制在上限)
    });

    it("应该使用线性退避策略", () => {
      client.retryConfig.backoffStrategy = 'linear';
      client.retryConfig.initialDelayMs = 500;
      client.retryConfig.maxDelayMs = 2000;

      expect(client._calculateRetryDelay(0)).toBe(500); // 500 * (0 + 1)
      expect(client._calculateRetryDelay(1)).toBe(1000); // 500 * (1 + 1)
      expect(client._calculateRetryDelay(2)).toBe(1500); // 500 * (2 + 1)
      expect(client._calculateRetryDelay(3)).toBe(2000); // 500 * (3 + 1) = 2000 (达到上限)
      expect(client._calculateRetryDelay(4)).toBe(2000); // 500 * (4 + 1) = 2500 → 2000 (限制在上限)
    });

    it("应该使用固定延迟策略", () => {
      client.retryConfig.backoffStrategy = 'fixed';
      client.retryConfig.initialDelayMs = 500;
      client.retryConfig.maxDelayMs = 2000;

      expect(client._calculateRetryDelay(0)).toBe(500);
      expect(client._calculateRetryDelay(1)).toBe(500);
      expect(client._calculateRetryDelay(2)).toBe(500);
      expect(client._calculateRetryDelay(10)).toBe(500);
    });

    it("应该正确应用最大延迟上限", () => {
      client.retryConfig.initialDelayMs = 100;
      client.retryConfig.maxDelayMs = 1000;

      // 指数退避：100, 200, 400, 800, 1600→1000, 3200→1000
      expect(client._calculateRetryDelay(0)).toBe(100);
      expect(client._calculateRetryDelay(1)).toBe(200);
      expect(client._calculateRetryDelay(2)).toBe(400);
      expect(client._calculateRetryDelay(3)).toBe(800);
      expect(client._calculateRetryDelay(4)).toBe(1000); // 被限制
      expect(client._calculateRetryDelay(5)).toBe(1000); // 被限制
    });
  });

  describe("重试统计", () => {
    it("应该记录重试统计", () => {
      const retryableError = new Error("ETIMEDOUT");
      retryableError.code = "ETIMEDOUT";

      const nonRetryableError = new Error("invalid api key");

      client._recordRetryStats(retryableError, true);
      client._recordRetryStats(retryableError, true);
      client._recordRetryStats(nonRetryableError, false);

      const stats = client.getRetryStats();
      expect(stats.totalRetries).toBe(3);
      expect(stats.retryableErrors).toBe(2);
      expect(stats.nonRetryableErrors).toBe(1);
      expect(stats.byErrorType['Error']).toBe(3);
    });

    it("应该能够重置统计", () => {
      const error = new Error("ETIMEDOUT");
      error.code = "ETIMEDOUT";

      client._recordRetryStats(error, true);
      expect(client.getRetryStats().totalRetries).toBe(1);

      client.resetRetryStats();
      expect(client.getRetryStats().totalRetries).toBe(0);
      expect(client.getRetryStats().retryableErrors).toBe(0);
      expect(client.getRetryStats().nonRetryableErrors).toBe(0);
      expect(Object.keys(client.getRetryStats().byErrorType).length).toBe(0);
    });
  });

  describe("集成测试：实际重试行为", () => {
    it("应该对不可重试错误立即失败（不重试）", async () => {
      const error = new Error("invalid api key");
      const mockCreate = vi.fn().mockRejectedValue(error);

      client._client.chat.completions.create = mockCreate;

      const input = {
        messages: [{ role: "user", content: "test" }],
        meta: { agentId: "test-agent" }
      };

      await expect(client.chat(input)).rejects.toThrow("invalid api key");

      // 应该只调用一次（不重试）
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });

    it("应该对可重试错误进行重试", async () => {
      const error = new Error("ETIMEDOUT");
      error.code = "ETIMEDOUT";
      const mockCreate = vi.fn()
        .mockRejectedValueOnce(error)
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({
          choices: [{ message: { content: "success" } }]
        });

      client._client.chat.completions.create = mockCreate;

      const input = {
        messages: [{ role: "user", content: "test" }],
        meta: { agentId: "test-agent" }
      };

      const result = await client.chat(input);

      // 应该调用3次（初始 + 2次重试）
      expect(mockCreate).toHaveBeenCalledTimes(3);
      expect(result.content).toBe("success");
    });

    it("应该使用优化的延迟时间（指数退避 + 最大延迟上限）", async () => {
      const error = new Error("ETIMEDOUT");
      error.code = "ETIMEDOUT";

      const delays = [];
      const originalSleep = client._sleep;
      client._sleep = vi.fn().mockImplementation(async (ms) => {
        delays.push(ms);
        await originalSleep.call(client, ms, null);
      });

      const mockCreate = vi.fn()
        .mockRejectedValueOnce(error)
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({
          choices: [{ message: { content: "success" } }]
        });

      client._client.chat.completions.create = mockCreate;

      const input = {
        messages: [{ role: "user", content: "test" }],
        meta: { agentId: "test-agent" }
      };

      await client.chat(input);

      // 验证延迟时间：500ms, 1000ms（而不是旧的 1000ms, 2000ms）
      expect(delays).toEqual([500, 1000]);
    });

    it("应该正确记录重试统计", async () => {
      const retryableError = new Error("ETIMEDOUT");
      retryableError.code = "ETIMEDOUT";

      const nonRetryableError = new Error("invalid api key");

      const mockCreate = vi.fn()
        .mockRejectedValueOnce(retryableError)
        .mockRejectedValueOnce(nonRetryableError);

      client._client.chat.completions.create = mockCreate;

      const input = {
        messages: [{ role: "user", content: "test" }],
        meta: { agentId: "test-agent" }
      };

      await expect(client.chat(input)).rejects.toThrow();

      const stats = client.getRetryStats();
      expect(stats.totalRetries).toBeGreaterThanOrEqual(2);
      expect(stats.retryableErrors).toBeGreaterThanOrEqual(1);
      expect(stats.nonRetryableErrors).toBeGreaterThanOrEqual(1);
    });

    it("应该触发带 isRetryable 标记的重试事件", async () => {
      const retryEvents = [];
      client = new LlmClient({
        baseURL: "http://localhost:1234/v1",
        model: "test-model",
        apiKey: "test-key",
        maxRetries: 2,
        logger: mockLogger,
        onRetry: (event) => {
          retryEvents.push(event);
        }
      });

      const error = new Error("ETIMEDOUT");
      error.code = "ETIMEDOUT";

      const mockCreate = vi.fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({
          choices: [{ message: { content: "success" } }]
        });

      client._client.chat.completions.create = mockCreate;

      const input = {
        messages: [{ role: "user", content: "test" }],
        meta: { agentId: "test-agent" }
      };

      await client.chat(input);

      expect(retryEvents.length).toBeGreaterThanOrEqual(1);
      expect(retryEvents[0].isRetryable).toBe(true);
      expect(retryEvents[0].delayMs).toBeLessThan(1000); // 应该使用优化的延迟
    });
  });

  describe("性能对比", () => {
    it("应该减少最坏情况的总延迟时间", () => {
      // 旧策略：1s, 2s, 4s = 7s
      // 新策略：0.5s, 1s, 2s = 3.5s（受限于最大延迟）
      client.retryConfig.initialDelayMs = 500;
      client.retryConfig.maxDelayMs = 2000;
      client.retryConfig.backoffStrategy = 'exponential';

      const delays = [];
      for (let i = 0; i < 3; i++) {
        delays.push(client._calculateRetryDelay(i));
      }

      const totalDelay = delays.reduce((sum, delay) => sum + delay, 0);
      expect(totalDelay).toBeLessThan(7000); // 旧策略的总延迟
      expect(totalDelay).toBe(3500); // 0.5s + 1s + 2s = 3.5s
    });
  });

  describe("API 兼容性", () => {
    it("应该向后兼容旧的配置选项", () => {
      const oldConfigClient = new LlmClient({
        baseURL: "http://localhost:1234/v1",
        model: "test-model",
        apiKey: "test-key",
        maxRetries: 5 // 覆盖默认值
      });

      expect(oldConfigClient.maxRetries).toBe(5);
      expect(oldConfigClient.retryConfig.initialDelayMs).toBe(500);
      expect(oldConfigClient.retryConfig.maxDelayMs).toBe(2000);
    });

    it("应该支持新的 retryConfig 选项", () => {
      const newConfigClient = new LlmClient({
        baseURL: "http://localhost:1234/v1",
        model: "test-model",
        apiKey: "test-key",
        retryConfig: {
          initialDelayMs: 1000,
          maxDelayMs: 5000,
          backoffStrategy: 'linear'
        }
      });

      expect(newConfigClient.retryConfig.initialDelayMs).toBe(1000);
      expect(newConfigClient.retryConfig.maxDelayMs).toBe(5000);
      expect(newConfigClient.retryConfig.backoffStrategy).toBe('linear');
    });

    it("应该支持自定义重试配置", () => {
      const customClient = new LlmClient({
        baseURL: "http://localhost:1234/v1",
        model: "test-model",
        apiKey: "test-key",
        maxRetries: 1,
        retryConfig: {
          initialDelayMs: 200,
          maxDelayMs: 1000,
          backoffStrategy: 'fixed'
        }
      });

      expect(customClient._calculateRetryDelay(0)).toBe(200);
      expect(customClient._calculateRetryDelay(10)).toBe(200);
    });
  });
});
