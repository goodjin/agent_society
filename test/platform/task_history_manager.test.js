// @ts-nocheck
/**
 * TaskHistoryManager 测试
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { TaskHistoryManager } from '../../src/platform/runtime/task_history_manager.js';

describe('TaskHistoryManager', () => {
  let manager;
  let mockLlmClient;

  beforeEach(() => {
    // 模拟 LLM 客户端
    mockLlmClient = {
      chat: jest.fn().mockResolvedValue({
        content: '摘要内容'
      })
    };

    manager = new TaskHistoryManager({
      llmClient: mockLlmClient,
      options: {
        compressThreshold: 50,
        keepLatestMessages: 20,
        contextWindowPercent: 0.5,
        taskRetentionDays: 7
      }
    });
  });

  describe('添加消息', () => {
    it('应该创建新的任务历史', () => {
      manager.addMessage('msg-1', 'task-1', {
        role: 'user',
        content: 'Hello'
      });

      const history = manager.getTaskHistory('task-1');
      expect(history).toBeDefined();
      expect(history.taskId).toBe('task-1');
      expect(history.messages.length).toBe(1);
    });

    it('应该添加消息到已有任务历史', () => {
      manager.addMessage('msg-1', 'task-1', {
        role: 'user',
        content: 'Hello'
      });

      manager.addMessage('msg-2', 'task-1', {
        role: 'assistant',
        content: 'Hi there'
      });

      const history = manager.getTaskHistory('task-1');
      expect(history.messages.length).toBe(2);
    });

    it('应该建立消息到任务的映射', () => {
      manager.addMessage('msg-1', 'task-1', {
        role: 'user',
        content: 'Hello'
      });

      const taskId = manager.getTaskIdByMessage('msg-1');
      expect(taskId).toBe('task-1');
    });
  });

  describe('压缩历史', () => {
    it('应该在达到阈值时触发压缩', async () => {
      // 添加 50 条消息
      for (let i = 0; i < 50; i++) {
        manager.addMessage(`msg-${i}`, 'task-1', {
          role: 'user',
          content: `Message ${i}`
        });
      }

      const history = manager.getTaskHistory('task-1');

      // 应该只保留最新 20 条
      expect(history.messages.length).toBe(20);

      // 应该有压缩条目
      expect(history.compressed.length).toBeGreaterThan(0);
    });

    it('应该在未达到阈值时不触发压缩', () => {
      // 添加 49 条消息
      for (let i = 0; i < 49; i++) {
        manager.addMessage(`msg-${i}`, 'task-1', {
          role: 'user',
          content: `Message ${i}`
        });
      }

      const history = manager.getTaskHistory('task-1');

      // 应该保留所有消息
      expect(history.messages.length).toBe(49);

      // 不应该有压缩条目
      expect(history.compressed.length).toBe(0);
    });
  });

  describe('加载上下文', () => {
    it('应该为新任务返回最小上下文', async () => {
      const context = await manager.loadContext('new-task', 'System prompt', 64000);

      expect(context).toEqual([
        { role: 'system', content: 'System prompt' }
      ]);
    });

    it('应该为已有任务加载上下文', async () => {
      // 添加一些消息
      for (let i = 0; i < 10; i++) {
        manager.addMessage(`msg-${i}`, 'task-1', {
          role: 'user',
          content: `Message ${i}`
        });
      }

      const context = await manager.loadContext('task-1', 'System prompt', 64000);

      expect(context.length).toBeGreaterThan(1);
      expect(context[0]).toEqual({
        role: 'system',
        content: 'System prompt'
      });
    });

    it('应该遵守 Token 限制', async () => {
      // 添加一些消息
      for (let i = 0; i < 30; i++) {
        manager.addMessage(`msg-${i}`, 'task-1', {
          role: 'user',
          content: `Message ${i}`.repeat(1000) // 长消息
        });
      }

      // 设置很小的 Token 限制
      const context = await manager.loadContext('task-1', 'System prompt', 1000);

      // 应该只包含少量消息
      expect(context.length).toBeLessThan(35);
    });
  });

  describe('活跃任务', () => {
    it('应该返回活跃任务列表', () => {
      // 创建任务
      manager.addMessage('msg-1', 'task-1', { role: 'user', content: 'Hello' });
      manager.addMessage('msg-2', 'task-2', { role: 'user', content: 'Hello' });

      const activeTasks = manager.getActiveTasks();

      expect(activeTasks.length).toBe(2);
      expect(activeTasks[0].taskId).toBeDefined();
    });

    it('应该按活跃时间排序', () => {
      // 创建任务
      manager.addMessage('msg-1', 'task-1', { role: 'user', content: 'Hello' });

      // 等待一小段时间
      await new Promise(resolve => setTimeout(resolve, 10));

      manager.addMessage('msg-2', 'task-2', { role: 'user', content: 'Hello' });

      const activeTasks = manager.getActiveTasks();

      // 最近活跃的任务应该在前
      expect(activeTasks[0].taskId).toBe('task-2');
      expect(activeTasks[1].taskId).toBe('task-1');
    });
  });

  describe('清理过期任务', () => {
    it('应该清理过期任务', () => {
      // 创建一个任务
      manager.addMessage('msg-1', 'old-task', {
        role: 'user',
        content: 'Hello'
      });

      // 手动设置过期时间
      const history = manager.getTaskHistory('old-task');
      history.lastActiveAt = Date.now() - (8 * 24 * 60 * 60 * 1000); // 8 天前

      // 清理
      const cleaned = manager.cleanupOldTasks();

      expect(cleaned).toBe(1);
      expect(manager.getTaskHistory('old-task')).toBeUndefined();
    });

    it('不应该清理活跃任务', () => {
      // 创建一个任务
      manager.addMessage('msg-1', 'active-task', {
        role: 'user',
        content: 'Hello'
      });

      // 清理
      const cleaned = manager.cleanupOldTasks();

      expect(cleaned).toBe(0);
      expect(manager.getTaskHistory('active-task')).toBeDefined();
    });
  });

  describe('统计信息', () => {
    it('应该返回正确的统计信息', () => {
      // 创建多个任务
      manager.addMessage('msg-1', 'task-1', { role: 'user', content: 'Hello' });
      manager.addMessage('msg-2', 'task-1', { role: 'user', content: 'World' });
      manager.addMessage('msg-3', 'task-2', { role: 'user', content: 'Test' });

      const stats = manager.getStats();

      expect(stats.totalTasks).toBe(2);
      expect(stats.totalMessages).toBe(3);
      expect(stats.activeTasks).toBe(2);
    });
  });

  describe('Token 估算', () => {
    it('应该正确估算中文 Token', () => {
      const tokens = manager.estimateTokens('你好世界');
      expect(tokens).toBeGreaterThan(0);
      expect(tokens).toBeLessThan(10);
    });

    it('应该正确估算英文 Token', () => {
      const tokens = manager.estimateTokens('Hello world');
      expect(tokens).toBeGreaterThan(0);
      expect(tokens).toBeLessThan(10);
    });

    it('应该处理空字符串', () => {
      const tokens = manager.estimateTokens('');
      expect(tokens).toBe(0);
    });

    it('应该处理混合文本', () => {
      const tokens = manager.estimateTokens('Hello 你好 World 世界');
      expect(tokens).toBeGreaterThan(0);
    });
  });

  describe('任务目标', () => {
    it('应该设置任务目标', () => {
      manager.setTaskObjective('task-1', '完成用户登录功能');

      const history = manager.getTaskHistory('task-1');
      expect(history.taskObjective).toBe('完成用户登录功能');
    });

    it('应该为新任务设置目标', () => {
      manager.setTaskObjective('new-task', '新任务目标');

      const history = manager.getTaskHistory('new-task');
      expect(history).toBeDefined();
      expect(history.taskObjective).toBe('新任务目标');
    });
  });
});
