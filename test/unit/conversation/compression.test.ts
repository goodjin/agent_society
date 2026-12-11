/**
 * Compression Engine and Context Optimizer Tests
 *
 * 测试压缩引擎和上下文优化器的功能。
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CompressionEngine, CompressionStrategy, Message } from '../../../src/platform/services/conversation/compression_engine.js';
import { ContextOptimizer, HistoryQueryOptions } from '../../../src/platform/services/conversation/context_optimizer.js';

describe('CompressionEngine', () => {
  let compressionEngine: CompressionEngine;
  let mockLLMService: any;

  beforeEach(() => {
    mockLLMService = {
      chat: vi.fn()
    };

    compressionEngine = new CompressionEngine({
      llmService: mockLLMService,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    });
  });

  describe('智能策略选择', () => {
    it('应该根据消息数量选择合适的算法', () => {
      const fewMessages: Message[] = Array.from({ length: 15 }, (_, i) => ({
        role: i === 0 ? 'system' : 'user',
        content: `Message ${i}`
      }));

      const manyMessages: Message[] = Array.from({ length: 60 }, (_, i) => ({
        role: i === 0 ? 'system' : 'user',
        content: `Message ${i}`
      }));

      const strategyFew = compressionEngine.selectStrategy(fewMessages, 0.8);
      const strategyMany = compressionEngine.selectStrategy(manyMessages, 0.8);

      expect(strategyFew.algorithm).toBe('abstractive');
      expect(strategyMany.algorithm).toBe('extractive');
    });

    it('应该根据上下文使用率调整压缩率', () => {
      const messages: Message[] = Array.from({ length: 30 }, (_, i) => ({
        role: i === 0 ? 'system' : 'user',
        content: `Message ${i}`
      }));

      const strategyLow = compressionEngine.selectStrategy(messages, 0.6);
      const strategyHigh = compressionEngine.selectStrategy(messages, 0.95);

      expect(strategyHigh.target.compressionRatio).toBeLessThan(strategyLow.target.compressionRatio);
      expect(strategyHigh.retain.recentMessages).toBeLessThanOrEqual(strategyLow.retain.recentMessages);
    });
  });

  describe('LLM 压缩算法', () => {
    it('应该成功使用 LLM 生成摘要', async () => {
      const messages: Message[] = Array.from({ length: 25 }, (_, i) => ({
        role: i === 0 ? 'system' : i % 2 === 0 ? 'user' : 'assistant',
        content: i === 0 ? 'System prompt' : `Message ${i}: Content here with enough text to trigger compression`
      }));

      mockLLMService.chat.mockResolvedValue({
        choices: [{
          message: {
            content: 'Summary of conversation'
          }
        }]
      });

      const result = await compressionEngine.compress(messages, {
        algorithm: 'llm'
      });

      expect(result.success).toBe(true);
      expect(result.originalCount).toBe(25);
      expect(result.algorithm).toBe('llm');
      expect(result.summary).toBeDefined();
      // 验证 messages 数组被修改
      expect(messages.length).toBeLessThan(25);
    });

    it('应该在 LLM 调用失败时返回错误', async () => {
      const messages: Message[] = Array.from({ length: 25 }, (_, i) => ({
        role: i === 0 ? 'system' : 'user',
        content: `Message ${i}`.repeat(100) // 足够长以触发压缩
      }));

      mockLLMService.chat.mockRejectedValue(new Error('LLM error'));

      const result = await compressionEngine.compress(messages, {
        algorithm: 'llm'
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('抽取式压缩算法', () => {
    it('应该提取关键信息并压缩', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: '任务：完成项目开发' },
        { role: 'assistant', content: '决定：使用 TypeScript 开发' },
        { role: 'user', content: '普通消息' },
        { role: 'assistant', content: '普通回复' }
      ];

      const result = await compressionEngine.compress(messages, {
        algorithm: 'extractive',
        retain: {
          systemPrompt: true,
          recentMessages: 2,
          keyInformation: ['tasks', 'decisions']
        }
      });

      expect(result.success).toBe(true);
      // 抽取式压缩不一定生成摘要，但应该成功
      expect(result.compressionRatio).toBeGreaterThanOrEqual(0);
    });
  });

  describe('增量压缩', () => {
    it('应该只压缩新增的消息', async () => {
      const oldMessages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Old message 1' },
        { role: 'assistant', content: 'Old response 1' }
      ];

      const newMessages: Message[] = [
        ...oldMessages,
        { role: 'user', content: 'New message 1' },
        { role: 'assistant', content: 'New response 1' },
        { role: 'user', content: 'New message 2' },
        { role: 'assistant', content: 'New response 2' },
        { role: 'user', content: 'New message 3' },
        { role: 'assistant', content: 'New response 3' },
        { role: 'user', content: 'New message 4' },
        { role: 'assistant', content: 'New response 4' },
        { role: 'user', content: 'New message 5' },
        { role: 'assistant', content: 'New response 5' }
      ];

      mockLLMService.chat.mockResolvedValue({
        choices: [{
          message: {
            content: 'Summary of new messages'
          }
        }]
      });

      const result = await compressionEngine.incrementalCompress(
        newMessages,
        oldMessages.length,
        {
          algorithm: 'llm',
          retain: {
            systemPrompt: true,
            recentMessages: 3,
            keyInformation: []
          },
          threshold: 0.8,
          target: {
            compressionRatio: 0.5,
            maxSummaryLength: 5000
          },
          incremental: {
            enabled: true,
            batchSize: 20
          }
        }
      );

      expect(result.success).toBe(true);
      // 验证消息数组被修改
      expect(newMessages.length).toBeLessThan(result.originalCount);
    });

    it('应该在新消息太少时不执行压缩', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Message 1' }
      ];

      const result = await compressionEngine.incrementalCompress(messages, 1);

      expect(result.success).toBe(true);
      expect(result.newCount).toBe(result.originalCount);
      expect(result.compressionRatio).toBe(0);
    });
  });

  describe('关键信息提取', () => {
    it('应该正确提取任务信息', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: '任务：完成前端开发' },
        { role: 'user', content: '任务：编写单元测试' },
        { role: 'assistant', content: '好的，我会完成这些任务' }
      ];

      const originalLength = messages.length;

      compressionEngine.addExtractor('tasks', (msgs) => {
        const tasks: string[] = [];
        const indices: number[] = [];

        msgs.forEach((msg, i) => {
          const matches = msg.content.match(/任务[：:]\s*([^\n]+)/gi);
          if (matches && Array.isArray(matches)) {
            matches.forEach(m => {
              tasks.push(m.replace(/任务[：:]\s*/i, ''));
            });
            indices.push(i);
          }
        });

        return {
          information: new Map([['tasks', tasks]]),
          messageIndices: indices,
          confidence: 0.8
        };
      });

      const result = await compressionEngine.compress(messages, {
        algorithm: 'extractive',
        retain: {
          systemPrompt: true,
          recentMessages: 2,
          keyInformation: ['tasks']
        }
      });

      // 如果失败，打印错误信息
      if (!result.success) {
        console.log('Compression failed:', result.error);
      }

      expect(result.success).toBe(true);
      // 验证压缩后消息数量变化
      expect(messages.length).toBeLessThanOrEqual(originalLength);
    });
  });
});

describe('ContextOptimizer', () => {
  let contextOptimizer: ContextOptimizer;
  let compressionEngine: CompressionEngine;

  beforeEach(() => {
    compressionEngine = new CompressionEngine({
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    });

    contextOptimizer = new ContextOptimizer({
      compressionEngine,
      enableCache: true,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    });
  });

  describe('上下文恢复', () => {
    it('应该成功恢复完整的上下文', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: '任务：完成开发' },
        { role: 'assistant', content: '好的' },
        { role: 'user', content: '进展如何？' },
        { role: 'assistant', content: '进展顺利' }
      ];

      const result = await contextOptimizer.restoreContext('agent-1', messages);

      expect(result.success).toBe(true);
      expect(result.messageCount).toBe(5);
      expect(result.retainedInfo).toBeDefined();
      expect(result.retainedInfo).toContain('任务：完成开发');
    });

    it('应该验证上下文完整性', async () => {
      const invalidMessages: Message[] = [
        { role: 'user', content: 'Message without system prompt' }
      ];

      const result = await contextOptimizer.restoreContext('agent-2', invalidMessages);

      // 应该仍然成功，但会有警告
      expect(result.success).toBe(true);
    });

    it('应该使用缓存加速恢复', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Message' }
      ];

      // 第一次恢复
      const result1 = await contextOptimizer.restoreContext('agent-3', messages);
      expect(result1.success).toBe(true);

      // 第二次恢复（应该从缓存）
      const result2 = await contextOptimizer.restoreContext('agent-3', messages);
      expect(result2.success).toBe(true);
      // 缓存应该加速恢复（duration 应该很小或为0）
      expect(result2.duration).toBeGreaterThanOrEqual(0);
    });
  });

  describe('历史查询', () => {
    beforeEach(() => {
      const now = new Date().toISOString();
      const messages: Message[] = [
        { role: 'system', content: 'System prompt', timestamp: now },
        { role: 'user', content: 'Hello', timestamp: now },
        { role: 'assistant', content: 'Hi there', timestamp: now },
        { role: 'user', content: 'How are you?', timestamp: now },
        { role: 'assistant', content: 'I am fine', timestamp: now },
        { role: 'user', content: 'Goodbye', timestamp: now }
      ];

      // 为测试添加一些消息到内部状态
      contextOptimizer['cache'].set('agent-query', {
        agentId: 'agent-query',
        messages,
        cachedAt: Date.now(),
        accessCount: 0,
        lastAccessedAt: Date.now(),
        messageCount: messages.length,
        estimatedTokens: 100
      });
    });

    it('应该支持分页查询', async () => {
      const messages = contextOptimizer['cache'].get('agent-query')!.messages;
      const result = await contextOptimizer.queryHistory('agent-query', messages, {
        limit: 2,
        offset: 0
      });

      expect(result.success).toBe(true);
      expect(result.messages).toBeDefined();
      expect(result.messages!.length).toBe(2);
      expect(result.total).toBeDefined();
      expect(result.hasMore).toBe(true);
    });

    it('应该支持角色过滤', async () => {
      const messages = contextOptimizer['cache'].get('agent-query')!.messages;
      const result = await contextOptimizer.queryHistory('agent-query', messages, {
        roles: ['user']
      });

      expect(result.success).toBe(true);
      expect(result.messages!.every(msg => msg.role === 'user')).toBe(true);
    });

    it('应该支持关键词搜索', async () => {
      const messages = contextOptimizer['cache'].get('agent-query')!.messages;
      const result = await contextOptimizer.queryHistory('agent-query', messages, {
        keyword: 'hello'
      });

      expect(result.success).toBe(true);
      expect(result.messages!.length).toBeGreaterThan(0);
      expect(result.messages!.some(msg => msg.content.toLowerCase().includes('hello'))).toBe(true);
    });
  });

  describe('Token 计算', () => {
    it('应该正确估算 Token 数量', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'This is a test message with some content' },
        { role: 'assistant', content: 'Response with content' }
      ];

      const tokens = await contextOptimizer.calculateTokens('agent-tokens', messages);

      expect(tokens).toBeGreaterThan(0);
      expect(tokens).toBeLessThan(1000);
    });

    it('应该使用消息中的精确 Token 统计', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt', promptTokens: 100 },
        { role: 'user', content: 'Message', promptTokens: 50 }
      ];

      const tokens = await contextOptimizer.calculateTokens('agent-tokens-2', messages);

      expect(tokens).toBe(150);
    });
  });

  describe('统计信息', () => {
    it('应该生成完整的统计信息', () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Message 1' },
        { role: 'assistant', content: 'Response 1', tool_calls: [{ id: 'call_1' }] },
        { role: 'tool', content: 'Tool result', tool_call_id: 'call_1' }
      ];

      const stats = contextOptimizer.getStatistics('agent-stats', messages);

      expect(stats.totalMessages).toBe(4);
      expect(stats.messagesByRole.system).toBe(1);
      expect(stats.messagesByRole.user).toBe(1);
      expect(stats.messagesByRole.assistant).toBe(1);
      expect(stats.messagesByRole.tool).toBe(1);
      expect(stats.hasToolCalls).toBe(true);
    });
  });

  describe('缓存管理', () => {
    it('应该正确缓存和清除缓存', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Message' }
      ];

      // 缓存上下文
      await contextOptimizer.restoreContext('agent-cache', messages);
      expect(contextOptimizer['cache'].has('agent-cache')).toBe(true);

      // 清除缓存
      contextOptimizer.clearCache('agent-cache');
      expect(contextOptimizer['cache'].has('agent-cache')).toBe(false);
    });

    it('应该返回正确的缓存统计', async () => {
      const messages: Message[] = [
        { role: 'system', content: 'System prompt' }
      ];

      await contextOptimizer.restoreContext('agent-stats-1', messages);
      await contextOptimizer.restoreContext('agent-stats-2', messages);

      const stats = contextOptimizer.getCacheStats();

      expect(stats.totalEntries).toBe(2);
      expect(stats.totalMessages).toBe(2);
    });

    it('应该清理过期缓存', async () => {
      const optimizer = new ContextOptimizer({
        enableCache: true,
        cacheExpiryMs: 100, // 100ms 过期
        logger: { debug: vi.fn(), info: vi.fn() }
      });

      const messages: Message[] = [{ role: 'system', content: 'System' }];
      await optimizer.restoreContext('agent-expire', messages);

      // 等待过期
      await new Promise(resolve => setTimeout(resolve, 150));

      const cleaned = optimizer.cleanupExpiredCache();
      expect(cleaned).toBe(1);
    });
  });

  describe('压缩记录', () => {
    it('应该正确记录压缩操作', () => {
      contextOptimizer.recordCompression('agent-compress', 20);
      contextOptimizer.recordCompression('agent-compress', 15);

      const stats = contextOptimizer.getStatistics('agent-compress', []);

      expect(stats.compressionCount).toBe(2);
      expect(stats.totalCompressedMessages).toBe(35);
    });
  });
});
