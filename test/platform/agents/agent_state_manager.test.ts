/**
 * AgentStateManager 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  AgentStateManager,
  AgentStatus,
  StateChange,
  StateStats,
  StateEventType,
  StateEvent,
  EventBus,
  Logger,
  createAgentStateManager
} from '../../../src/platform/agents/agent_state_manager';

// 创建模拟的事件总线
class MockEventBus implements EventBus {
  private events: Map<string, any[]> = new Map();

  emit(event: string, data: any): void {
    const events = this.events.get(event) || [];
    events.push(data);
    this.events.set(event, events);
  }

  getEvents(event: string): any[] {
    return this.events.get(event) || [];
  }

  getEventCount(event: string): number {
    return this.getEvents(event).length;
  }

  reset(): void {
    this.events.clear();
  }
}

// 创建模拟的日志器
class MockLogger implements Logger {
  private logs: { level: string; message: string; meta?: any }[] = [];

  info(message: string, meta?: any): void {
    this.logs.push({ level: 'info', message, meta });
  }

  warn(message: string, meta?: any): void {
    this.logs.push({ level: 'warn', message, meta });
  }

  error(message: string, meta?: any): void {
    this.logs.push({ level: 'error', message, meta });
  }

  debug(message: string, meta?: any): void {
    this.logs.push({ level: 'debug', message, meta });
  }

  getLogs(): { level: string; message: string; meta?: any }[] {
    return this.logs;
  }

  getLogsByLevel(level: string): { level: string; message: string; meta?: any }[] {
    return this.logs.filter(log => log.level === level);
  }

  reset(): void {
    this.logs.clear();
  }
}

describe('AgentStateManager', () => {
  let stateManager: AgentStateManager;
  let eventBus: MockEventBus;
  let logger: MockLogger;

  beforeEach(() => {
    eventBus = new MockEventBus();
    logger = new MockLogger();
    stateManager = new AgentStateManager(eventBus, logger);
  });

  afterEach(() => {
    stateManager.dispose();
  });

  describe('构造函数和基本功能', () => {
    it('应该创建实例而不传入事件总线和日志器', () => {
      const testStateManager = new AgentStateManager();
      expect(testStateManager).toBeDefined();
      testStateManager.dispose();
    });

    it('应该创建实例并传入事件总线和日志器', () => {
      expect(stateManager).toBeDefined();
      expect(eventBus).toBeDefined();
      expect(logger).toBeDefined();
    });

    it('工厂函数应该创建实例', () => {
      const testStateManager = createAgentStateManager(eventBus, logger);
      expect(testStateManager).toBeInstanceOf(AgentStateManager);
      testStateManager.dispose();
    });
  });

  describe('更新智能体状态', () => {
    it('应该允许设置任何状态作为初始状态', () => {
      const agentId1 = 'agent-1';
      stateManager.updateState(agentId1, AgentStatus.Initializing);
      expect(stateManager.getState(agentId1)).toBe(AgentStatus.Initializing);

      const agentId2 = 'agent-2';
      stateManager.updateState(agentId2, AgentStatus.Idle);
      expect(stateManager.getState(agentId2)).toBe(AgentStatus.Idle);

      const agentId3 = 'agent-3';
      stateManager.updateState(agentId3, AgentStatus.Processing);
      expect(stateManager.getState(agentId3)).toBe(AgentStatus.Processing);

      const agentId4 = 'agent-4';
      stateManager.updateState(agentId4, AgentStatus.Terminated);
      expect(stateManager.getState(agentId4)).toBe(AgentStatus.Terminated);
    });

    it('应该允许从 initializing 转换到 idle', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);

      const state = stateManager.getState(agentId);
      expect(state).toBe(AgentStatus.Idle);
    });

    it('应该允许从 idle 转换到 processing', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);

      const state = stateManager.getState(agentId);
      expect(state).toBe(AgentStatus.Processing);
    });

    it('应该允许从 processing 转换到 idle', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);
      stateManager.updateState(agentId, AgentStatus.Idle);

      const state = stateManager.getState(agentId);
      expect(state).toBe(AgentStatus.Idle);
    });

    it('应该允许任意状态转换到 terminated', () => {
      const agentId1 = 'agent-1';
      stateManager.updateState(agentId1, AgentStatus.Idle);
      stateManager.updateState(agentId1, AgentStatus.Terminated);
      expect(stateManager.getState(agentId1)).toBe(AgentStatus.Terminated);

      const agentId2 = 'agent-2';
      stateManager.updateState(agentId2, AgentStatus.Processing);
      stateManager.updateState(agentId2, AgentStatus.Terminated);
      expect(stateManager.getState(agentId2)).toBe(AgentStatus.Terminated);

      const agentId3 = 'agent-3';
      stateManager.updateState(agentId3, AgentStatus.Error);
      stateManager.updateState(agentId3, AgentStatus.Terminated);
      expect(stateManager.getState(agentId3)).toBe(AgentStatus.Terminated);
    });

    it('应该记录状态变化原因', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle, 'Initialization complete');

      const history = stateManager.getHistory(agentId);
      expect(history[0].reason).toBe('Initialization complete');
    });

    it('应该记录状态变化时间戳', () => {
      const before = Date.now();
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);
      const after = Date.now();

      const history = stateManager.getHistory(agentId);
      expect(history[0].timestamp).toBeInstanceOf(Date);
      expect(history[0].timestamp.getTime()).toBeGreaterThanOrEqual(before);
      expect(history[0].timestamp.getTime()).toBeLessThanOrEqual(after);
    });

    it('无效的状态转换应该抛出异常', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);

      expect(() => {
        stateManager.updateState(agentId, AgentStatus.Initializing);
      }).toThrow('Invalid state transition');
    });

    it('terminated 状态不能转换到其他状态', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Terminated);

      expect(() => {
        stateManager.updateState(agentId, AgentStatus.Idle);
      }).toThrow('Invalid state transition');
    });

    it('应该发布状态变化事件', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);

      expect(eventBus.getEventCount(StateEventType.StateChanged)).toBe(1);
    });
  });

  describe('获取智能体状态', () => {
    it('应该返回已设置的状态', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);

      const state = stateManager.getState(agentId);
      expect(state).toBe(AgentStatus.Idle);
    });

    it('未设置的智能体应该返回 undefined', () => {
      const state = stateManager.getState('nonexistent-agent');
      expect(state).toBeUndefined();
    });
  });

  describe('获取状态历史', () => {
    it('应该返回状态变化历史', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);

      const history = stateManager.getHistory(agentId);

      expect(history).toHaveLength(3);
      expect(history[0].oldState).toBeNull();
      expect(history[0].newState).toBe(AgentStatus.Initializing);
      expect(history[1].oldState).toBe(AgentStatus.Initializing);
      expect(history[1].newState).toBe(AgentStatus.Idle);
      expect(history[2].oldState).toBe(AgentStatus.Idle);
      expect(history[2].newState).toBe(AgentStatus.Processing);
    });

    it('应该支持 limit 参数', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);
      stateManager.updateState(agentId, AgentStatus.Idle);

      const history = stateManager.getHistory(agentId, { limit: 2 });

      expect(history).toHaveLength(2);
      expect(history[0].newState).toBe(AgentStatus.Initializing);
      expect(history[1].newState).toBe(AgentStatus.Idle);
    });

    it('应该支持 offset 参数', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);

      const history = stateManager.getHistory(agentId, { offset: 1 });

      expect(history).toHaveLength(2);
      expect(history[0].newState).toBe(AgentStatus.Idle);
      expect(history[1].newState).toBe(AgentStatus.Processing);
    });

    it('应该同时支持 limit 和 offset 参数', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);
      stateManager.updateState(agentId, AgentStatus.Idle);

      const history = stateManager.getHistory(agentId, { offset: 1, limit: 2 });

      expect(history).toHaveLength(2);
      expect(history[0].newState).toBe(AgentStatus.Idle);
      expect(history[1].newState).toBe(AgentStatus.Processing);
    });

    it('未设置的智能体应该返回空数组', () => {
      const history = stateManager.getHistory('nonexistent-agent');
      expect(history).toEqual([]);
    });
  });

  describe('获取最新状态变化', () => {
    it('应该返回最新的状态变化（倒序）', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);

      const latest = stateManager.getLatestHistory(agentId, 1);

      expect(latest).toHaveLength(1);
      expect(latest[0].oldState).toBe(AgentStatus.Idle);
      expect(latest[0].newState).toBe(AgentStatus.Processing);
    });

    it('应该返回多条最新的状态变化', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);

      const latest = stateManager.getLatestHistory(agentId, 2);

      expect(latest).toHaveLength(2);
      expect(latest[0].newState).toBe(AgentStatus.Processing);
      expect(latest[1].newState).toBe(AgentStatus.Idle);
    });

    it('未设置的智能体应该返回空数组', () => {
      const latest = stateManager.getLatestHistory('nonexistent-agent');
      expect(latest).toEqual([]);
    });
  });

  describe('获取处于指定状态的智能体', () => {
    it('应该返回处于指定状态的所有智能体', () => {
      stateManager.updateState('agent-1', AgentStatus.Idle);
      stateManager.updateState('agent-2', AgentStatus.Idle);
      stateManager.updateState('agent-3', AgentStatus.Processing);

      const idleAgents = stateManager.getAgentsByState(AgentStatus.Idle);
      const processingAgents = stateManager.getAgentsByState(AgentStatus.Processing);

      expect(idleAgents).toHaveLength(2);
      expect(idleAgents).toContain('agent-1');
      expect(idleAgents).toContain('agent-2');

      expect(processingAgents).toHaveLength(1);
      expect(processingAgents).toContain('agent-3');
    });

    it('没有智能体时应该返回空数组', () => {
      const agents = stateManager.getAgentsByState(AgentStatus.Idle);
      expect(agents).toEqual([]);
    });
  });

  describe('获取活跃的智能体', () => {
    it('应该返回非 terminated 状态的智能体', () => {
      stateManager.updateState('agent-1', AgentStatus.Idle);
      stateManager.updateState('agent-2', AgentStatus.Processing);
      stateManager.updateState('agent-3', AgentStatus.Terminated);
      stateManager.updateState('agent-4', AgentStatus.Error);

      const activeAgents = stateManager.getActiveAgents();

      expect(activeAgents).toHaveLength(3);
      expect(activeAgents).toContain('agent-1');
      expect(activeAgents).toContain('agent-2');
      expect(activeAgents).toContain('agent-4');
      expect(activeAgents).not.toContain('agent-3');
    });

    it('没有活跃智能体时应该返回空数组', () => {
      stateManager.updateState('agent-1', AgentStatus.Terminated);

      const activeAgents = stateManager.getActiveAgents();
      expect(activeAgents).toEqual([]);
    });
  });

  describe('获取状态转换次数', () => {
    it('应该正确计算转换次数', () => {
      const agentId = 'agent-1';
      expect(stateManager.getTransitionCount(agentId)).toBe(0);

      stateManager.updateState(agentId, AgentStatus.Initializing);
      expect(stateManager.getTransitionCount(agentId)).toBe(1);

      stateManager.updateState(agentId, AgentStatus.Idle);
      expect(stateManager.getTransitionCount(agentId)).toBe(2);

      stateManager.updateState(agentId, AgentStatus.Processing);
      expect(stateManager.getTransitionCount(agentId)).toBe(3);
    });

    it('未设置的智能体应该返回 0', () => {
      const count = stateManager.getTransitionCount('nonexistent-agent');
      expect(count).toBe(0);
    });
  });

  describe('清除历史记录', () => {
    it('应该清除指定智能体的历史记录', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);

      expect(stateManager.getHistory(agentId)).toHaveLength(3);

      stateManager.clearHistory(agentId);

      const history = stateManager.getHistory(agentId);
      expect(history).toEqual([]);
    });

    it('应该清除所有智能体的历史记录', () => {
      stateManager.updateState('agent-1', AgentStatus.Idle);
      stateManager.updateState('agent-2', AgentStatus.Processing);

      stateManager.clearHistory();

      expect(stateManager.getHistory('agent-1')).toEqual([]);
      expect(stateManager.getHistory('agent-2')).toEqual([]);
    });

    it('清除历史不应该影响当前状态', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);

      stateManager.clearHistory(agentId);

      const state = stateManager.getState(agentId);
      expect(state).toBe(AgentStatus.Idle);
    });
  });

  describe('获取状态统计信息', () => {
    it('应该返回正确的统计信息', () => {
      stateManager.updateState('agent-1', AgentStatus.Initializing);
      stateManager.updateState('agent-2', AgentStatus.Idle);
      stateManager.updateState('agent-3', AgentStatus.Idle);
      stateManager.updateState('agent-4', AgentStatus.Processing);
      stateManager.updateState('agent-5', AgentStatus.Waiting);
      stateManager.updateState('agent-6', AgentStatus.Suspended);
      stateManager.updateState('agent-7', AgentStatus.Terminated);
      stateManager.updateState('agent-8', AgentStatus.Error);

      const stats = stateManager.getStats();

      expect(stats.totalAgents).toBe(8);
      expect(stats.stateDistribution[AgentStatus.Initializing]).toBe(1);
      expect(stats.stateDistribution[AgentStatus.Idle]).toBe(2);
      expect(stats.stateDistribution[AgentStatus.Processing]).toBe(1);
      expect(stats.stateDistribution[AgentStatus.Waiting]).toBe(1);
      expect(stats.stateDistribution[AgentStatus.Suspended]).toBe(1);
      expect(stats.stateDistribution[AgentStatus.Terminated]).toBe(1);
      expect(stats.stateDistribution[AgentStatus.Error]).toBe(1);
      expect(stats.totalTransitions).toBe(8);
    });

    it('应该正确计算总转换次数', () => {
      const agentId1 = 'agent-1';
      const agentId2 = 'agent-2';

      stateManager.updateState(agentId1, AgentStatus.Initializing);
      stateManager.updateState(agentId1, AgentStatus.Idle);
      stateManager.updateState(agentId1, AgentStatus.Processing);

      stateManager.updateState(agentId2, AgentStatus.Idle);
      stateManager.updateState(agentId2, AgentStatus.Processing);

      const stats = stateManager.getStats();

      expect(stats.totalTransitions).toBe(5);
    });

    it('空状态管理器应该返回零统计', () => {
      const stats = stateManager.getStats();

      expect(stats.totalAgents).toBe(0);
      expect(stats.totalTransitions).toBe(0);

      for (const state of Object.values(AgentStatus)) {
        expect(stats.stateDistribution[state]).toBe(0);
      }
    });
  });

  describe('销毁后的行为', () => {
    it('销毁后应该清除所有状态', () => {
      stateManager.updateState('agent-1', AgentStatus.Idle);
      stateManager.updateState('agent-2', AgentStatus.Processing);

      stateManager.dispose();

      const stats = stateManager.getStats();
      expect(stats.totalAgents).toBe(0);
    });

    it('销毁后应该清除所有历史记录', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);

      stateManager.dispose();

      const history = stateManager.getHistory(agentId);
      expect(history).toEqual([]);
    });

    it('销毁后获取状态应该返回 undefined', () => {
      const agentId = 'agent-1';
      stateManager.updateState(agentId, AgentStatus.Idle);

      stateManager.dispose();

      const state = stateManager.getState(agentId);
      expect(state).toBeUndefined();
    });

    it('销毁后更新状态应该抛出异常', () => {
      stateManager.dispose();

      expect(() => {
        stateManager.updateState('agent-1', AgentStatus.Idle);
      }).toThrow('AgentStateManager has been disposed');
    });

    it('销毁后获取历史应该返回空数组', () => {
      stateManager.dispose();

      const history = stateManager.getHistory('agent-1');
      expect(history).toEqual([]);
    });

    it('销毁后获取最新历史应该返回空数组', () => {
      stateManager.dispose();

      const latest = stateManager.getLatestHistory('agent-1');
      expect(latest).toEqual([]);
    });

    it('销毁后获取指定状态的智能体应该返回空数组', () => {
      stateManager.dispose();

      const agents = stateManager.getAgentsByState(AgentStatus.Idle);
      expect(agents).toEqual([]);
    });

    it('销毁后获取活跃智能体应该返回空数组', () => {
      stateManager.dispose();

      const agents = stateManager.getActiveAgents();
      expect(agents).toEqual([]);
    });

    it('销毁后获取转换次数应该返回 0', () => {
      stateManager.dispose();

      const count = stateManager.getTransitionCount('agent-1');
      expect(count).toBe(0);
    });

    it('销毁后清除历史应该抛出异常', () => {
      stateManager.dispose();

      expect(() => {
        stateManager.clearHistory('agent-1');
      }).toThrow('AgentStateManager has been disposed');
    });

    it('销毁后获取统计信息应该返回零统计', () => {
      stateManager.dispose();

      const stats = stateManager.getStats();
      expect(stats.totalAgents).toBe(0);
      expect(stats.totalTransitions).toBe(0);
    });

    it('重复销毁应该安全', () => {
      stateManager.dispose();
      expect(() => {
        stateManager.dispose();
      }).not.toThrow();
    });
  });

  describe('综合场景测试', () => {
    it('应该正确处理完整的智能体生命周期', () => {
      const agentId = 'agent-1';

      // 初始化
      stateManager.updateState(agentId, AgentStatus.Initializing, 'Agent created');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Initializing);
      expect(stateManager.getTransitionCount(agentId)).toBe(1);

      // 就绪
      stateManager.updateState(agentId, AgentStatus.Idle, 'Ready for tasks');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Idle);
      expect(stateManager.getTransitionCount(agentId)).toBe(2);

      // 处理任务
      stateManager.updateState(agentId, AgentStatus.Processing, 'Processing task');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Processing);
      expect(stateManager.getTransitionCount(agentId)).toBe(3);

      // 回到空闲
      stateManager.updateState(agentId, AgentStatus.Idle, 'Task completed');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Idle);
      expect(stateManager.getTransitionCount(agentId)).toBe(4);

      // 等待
      stateManager.updateState(agentId, AgentStatus.Waiting, 'Waiting for response');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Waiting);
      expect(stateManager.getTransitionCount(agentId)).toBe(5);

      // 恢复
      stateManager.updateState(agentId, AgentStatus.Idle, 'Response received');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Idle);
      expect(stateManager.getTransitionCount(agentId)).toBe(6);

      // 终止
      stateManager.updateState(agentId, AgentStatus.Terminated, 'Agent terminated');
      expect(stateManager.getState(agentId)).toBe(AgentStatus.Terminated);
      expect(stateManager.getTransitionCount(agentId)).toBe(7);

      // 验证历史记录
      const history = stateManager.getHistory(agentId);
      expect(history).toHaveLength(7);
      expect(history[0].reason).toBe('Agent created');
      expect(history[6].reason).toBe('Agent terminated');
    });

    it('应该正确处理错误状态', () => {
      const agentId = 'agent-1';

      stateManager.updateState(agentId, AgentStatus.Initializing);
      stateManager.updateState(agentId, AgentStatus.Idle);
      stateManager.updateState(agentId, AgentStatus.Processing);
      stateManager.updateState(agentId, AgentStatus.Error, 'Processing failed');
      stateManager.updateState(agentId, AgentStatus.Idle, 'Recovered from error');

      expect(stateManager.getState(agentId)).toBe(AgentStatus.Idle);

      const errorAgents = stateManager.getAgentsByState(AgentStatus.Error);
      expect(errorAgents).toHaveLength(0);
    });

    it('应该正确处理多个智能体', () => {
      const count = 10;
      const agentIds: string[] = [];

      for (let i = 0; i < count; i++) {
        const agentId = `agent-${i}`;
        agentIds.push(agentId);
        stateManager.updateState(agentId, AgentStatus.Initializing);
        stateManager.updateState(agentId, AgentStatus.Idle);
      }

      const stats = stateManager.getStats();
      expect(stats.totalAgents).toBe(count);
      expect(stats.stateDistribution[AgentStatus.Idle]).toBe(count);
      expect(stats.totalTransitions).toBe(count * 2);

      // 验证所有智能体都处于 idle 状态
      const idleAgents = stateManager.getAgentsByState(AgentStatus.Idle);
      expect(idleAgents).toHaveLength(count);
    });
  });
});
