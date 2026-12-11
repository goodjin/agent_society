// @ts-nocheck
/**
 * RootContextBuilder 测试
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { RootContextBuilder, MessageType } from '../../src/platform/runtime/root_context_builder.js';
import { TaskHistoryManager } from '../../src/platform/runtime/task_history_manager.js';

describe('RootContextBuilder', () => {
  let builder;
  let taskHistoryManager;
  let mockRuntime;

  beforeEach(() => {
    // 创建模拟的 Runtime
    mockRuntime = {
      llm: {
        chat: jest.fn().mockResolvedValue({
          content: JSON.stringify({
            taskId: 'task-1',
            reasoning: 'Test reasoning'
          })
        })
      },
      log: {
        info: jest.fn(),
        debug: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      }
    };

    // 创建 TaskHistoryManager
    taskHistoryManager = new TaskHistoryManager({
      llmClient: mockRuntime.llm,
      options: {
        compressThreshold: 50,
        keepLatestMessages: 20
      }
    });

    // 创建 RootContextBuilder
    builder = new RootContextBuilder({
      runtime: mockRuntime,
      taskHistoryManager: taskHistoryManager,
      logger: mockRuntime.log,
      options: {
        contextWindowPercent: 0.5,
        enableTaskClassification: true,
        defaultToRecentTask: true
      }
    });
  });

  describe('消息类型识别', () => {
    it('应该识别用户消息', () => {
      const message = { from: 'user', payload: { text: 'Hello' } };
      const type = builder.identifyMessageType(message);

      expect(type).toBe(MessageType.USER);
    });

    it('应该识别子智能体消息', () => {
      const message = { from: 'agent-123', payload: { text: 'Hello' } };
      const type = builder.identifyMessageType(message);

      expect(type).toBe(MessageType.AGENT);
    });

    it('应该识别系统消息', () => {
      const message = { from: 'system', payload: { kind: 'error' } };
      const type = builder.identifyMessageType(message);

      expect(type).toBe(MessageType.SYSTEM);
    });

    it('应该将未知消息识别为用户消息', () => {
      const message = { from: 'unknown', payload: { text: 'Hello' } };
      const type = builder.identifyMessageType(message);

      expect(type).toBe(MessageType.USER);
    });
  });

  describe('用户消息任务查找', () => {
    it('应该从消息中提取任务 ID', async () => {
      const message = {
        from: 'user',
        payload: { text: '请完成任务 12345678-1234-1234-1234-123456789abc' }
      };

      const taskId = await builder.findTaskForUserMessage(message);

      expect(taskId).toBe('12345678-1234-1234-1234-123456789abc');
    });

    it('应该使用消息中的 taskId', async () => {
      const message = {
        from: 'user',
        taskId: 'task-123',
        payload: { text: 'Hello' }
      };

      const taskId = await builder.findTaskForUserMessage(message);

      expect(taskId).toBe('task-123');
    });

    it('应该使用 payload 中的 taskId', async () => {
      const message = {
        from: 'user',
        payload: {
          text: 'Hello',
          taskId: 'task-456'
        }
      };

      const taskId = await builder.findTaskForUserMessage(message);

      expect(taskId).toBe('task-456');
    });

    it('应该返回最近活跃的任务', async () => {
      // 创建一些任务
      taskHistoryManager.addMessage('msg-1', 'task-1', { role: 'user', content: 'First' });
      taskHistoryManager.addMessage('msg-2', 'task-2', { role: 'user', content: 'Second' });

      const message = {
        from: 'user',
        payload: { text: '继续' }
      };

      const taskId = await builder.findTaskForUserMessage(message);

      expect(taskId).toBe('task-2'); // 最近活跃的任务
    });

    it('应该在没有任何任务时返回 null', async () => {
      builder.updateOptions({ defaultToRecentTask: false });

      const message = {
        from: 'user',
        payload: { text: 'Hello' }
      };

      const taskId = await builder.findTaskForUserMessage(message);

      expect(taskId).toBeNull();
    });
  });

  describe('上下文构建', () => {
    it('应该为用户消息构建上下文', async () => {
      // 创建任务历史
      taskHistoryManager.addMessage('msg-1', 'task-1', { role: 'user', content: 'Hello' });
      taskHistoryManager.addMessage('msg-2', 'task-1', { role: 'assistant', content: 'Hi' });

      const message = {
        from: 'user',
        taskId: 'task-1',
        payload: { text: '继续' }
      };

      const context = await builder.buildContext(message, 'System prompt', 64000);

      expect(context.length).toBeGreaterThan(0);
      expect(context[0]).toEqual({
        role: 'system',
        content: 'System prompt'
      });
    });

    it('应该为子智能体消息构建上下文', async () => {
      // 创建任务历史
      taskHistoryManager.addMessage('msg-1', 'task-1', { role: 'user', content: 'Hello' });

      const message = {
        from: 'agent-123',
        taskId: 'task-1',
        payload: { text: 'Task completed' }
      };

      const context = await builder.buildContext(message, 'System prompt', 64000);

      expect(context.length).toBeGreaterThan(0);
    });

    it('应该为系统消息构建最小上下文', async () => {
      const message = {
        from: 'system',
        payload: { kind: 'error', message: 'Error occurred' }
      };

      const context = await builder.buildContext(message, 'System prompt', 64000);

      expect(context).toEqual([
        { role: 'system', content: 'System prompt' }
      ]);
    });

    it('应该为新用户消息创建空上下文', async () => {
      // 禁用默认最近任务
      builder.updateOptions({ defaultToRecentTask: false });

      const message = {
        from: 'user',
        payload: { text: '开始新任务' }
      };

      const context = await builder.buildContext(message, 'System prompt', 64000);

      expect(context).toEqual([
        { role: 'system', content: 'System prompt' }
      ]);
    });

    it('应该为没有 taskId 的子智能体消息构建最小上下文', async () => {
      const message = {
        from: 'agent-123',
        payload: { text: 'Task completed' }
      };

      const context = await builder.buildContext(message, 'System prompt', 64000);

      expect(context).toEqual([
        { role: 'system', content: 'System prompt' }
      ]);
    });
  });

  describe('LLM 任务分类', () => {
    it('应该使用 LLM 分类任务', async () => {
      // 创建活跃任务
      taskHistoryManager.addMessage('msg-1', 'task-1', { role: 'user', content: '登录功能' });
      taskHistoryManager.addMessage('msg-2', 'task-2', { role: 'user', content: '注册功能' });

      const message = {
        from: 'user',
        payload: { text: '继续登录功能的开发' }
      };

      const activeTasks = taskHistoryManager.getActiveTasks();
      const taskId = await builder.classifyTaskWithLLM(message, activeTasks);

      expect(taskId).toBeDefined();
      expect(mockRuntime.llm.chat).toHaveBeenCalled();
    });

    it('应该在 LLM 失败时回退到规则判断', async () => {
      // 模拟 LLM 失败
      mockRuntime.llm.chat.mockRejectedValueOnce(new Error('LLM error'));

      // 创建任务历史
      taskHistoryManager.addMessage('msg-1', 'task-1', { role: 'user', content: 'Hello' });

      const message = {
        from: 'user',
        payload: { text: '继续' }
      };

      const activeTasks = taskHistoryManager.getActiveTasks();
      const taskId = await builder.classifyTaskWithLLM(message, activeTasks);

      // 应该回退到规则判断，返回最近活跃的任务
      expect(taskId).toBe('task-1');
    });
  });

  describe('配置更新', () => {
    it('应该更新配置选项', () => {
      builder.updateOptions({
        contextWindowPercent: 0.7,
        enableTaskClassification: false
      });

      expect(builder.options.contextWindowPercent).toBe(0.7);
      expect(builder.options.enableTaskClassification).toBe(false);
    });
  });
});
