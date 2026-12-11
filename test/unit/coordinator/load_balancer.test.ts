/**
 * 负载均衡器单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LoadBalancer } from '../../../src/platform/runtime/coordinator/load_balancer.js';
import type { AgentLoadInfo } from '../../../src/platform/runtime/coordinator/load_balancer.js';

describe('LoadBalancer', () => {
  let mockAgentManager: any;
  let mockRuntime: any;
  let loadBalancer: LoadBalancer;

  beforeEach(() => {
    // 模拟 AgentManager
    mockAgentManager = {
      _agents: new Map([
        ['agent1', { id: 'agent1' }],
        ['agent2', { id: 'agent2' }],
        ['agent3', { id: 'agent3' }]
      ]),
      _agentMetaById: new Map([
        ['agent1', { id: 'agent1', roleId: 'worker', parentAgentId: 'root' }],
        ['agent2', { id: 'agent2', roleId: 'worker', parentAgentId: 'root' }],
        ['agent3', { id: 'agent3', roleId: 'worker', parentAgentId: 'root' }]
      ]),
      getAgentStatus: vi.fn((agentId: string) => ({
        id: agentId,
        roleId: 'worker',
        queueDepth: 0
      }))
    };

    // 模拟 Runtime
    mockRuntime = {
      log: {
        info: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    };

    loadBalancer = new LoadBalancer(mockAgentManager, mockRuntime, {
      defaultStrategy: 'round_robin',
      monitorInterval: 1000,
      enableDynamicWeighting: false
    });
  });

  afterEach(async () => {
    await loadBalancer.stop();
  });

  describe('selectAgent', () => {
    it('should select agent using round-robin strategy', () => {
      const agentIds = ['agent1', 'agent2', 'agent3'];

      const selected1 = loadBalancer.selectAgent(agentIds, {});
      const selected2 = loadBalancer.selectAgent(agentIds, {});
      const selected3 = loadBalancer.selectAgent(agentIds, {});
      const selected4 = loadBalancer.selectAgent(agentIds, {});

      expect(selected1).toBe('agent1');
      expect(selected2).toBe('agent2');
      expect(selected3).toBe('agent3');
      expect(selected4).toBe('agent1'); // 循环回第一个
    });

    it('should return null for empty agent list', () => {
      const selected = loadBalancer.selectAgent([], {});
      expect(selected).toBeNull();
    });

    it('should filter out inactive agents', () => {
      const agentIds = ['agent1', 'agent999', 'agent2']; // agent999 不存在

      const selected = loadBalancer.selectAgent(agentIds, {});
      expect(selected).toBeTruthy();
      expect(['agent1', 'agent2']).toContain(selected);
    });
  });

  describe('switchStrategy', () => {
    it('should switch to least_connections strategy', () => {
      const result = loadBalancer.switchStrategy('least_connections');
      expect(result).toBe(true);
      expect(loadBalancer.getCurrentStrategy()).toBe('least_connections');
    });

    it('should switch to weighted_round_robin strategy', () => {
      const result = loadBalancer.switchStrategy('weighted_round_robin');
      expect(result).toBe(true);
      expect(loadBalancer.getCurrentStrategy()).toBe('weighted_round_robin');
    });

    it('should switch to consistent_hash strategy', () => {
      const result = loadBalancer.switchStrategy('consistent_hash');
      expect(result).toBe(true);
      expect(loadBalancer.getCurrentStrategy()).toBe('consistent_hash');
    });

    it('should return false for invalid strategy', () => {
      const result = loadBalancer.switchStrategy('invalid' as any);
      expect(result).toBe(false);
    });
  });

  describe('getAgentsLoadInfo', () => {
    it('should return load info for all agents', () => {
      const agentIds = ['agent1', 'agent2', 'agent3'];
      const loadInfo = loadBalancer.getAgentsLoadInfo(agentIds);

      expect(loadInfo.size).toBe(3);
      expect(loadInfo.has('agent1')).toBe(true);
      expect(loadInfo.has('agent2')).toBe(true);
      expect(loadInfo.has('agent3')).toBe(true);
    });

    it('should return empty map for empty agent list', () => {
      const loadInfo = loadBalancer.getAgentsLoadInfo([]);
      expect(loadInfo.size).toBe(0);
    });
  });

  describe('getLoadStats', () => {
    it('should return system load statistics', () => {
      const stats = loadBalancer.getLoadStats();

      expect(stats).toHaveProperty('totalAgents');
      expect(stats).toHaveProperty('activeAgents');
      expect(stats).toHaveProperty('totalConnections');
      expect(stats).toHaveProperty('avgQueueDepth');
      expect(stats.totalAgents).toBeGreaterThanOrEqual(0);
    });
  });

  describe('strategy behavior', () => {
    it('should select least connections agent correctly', () => {
      loadBalancer.switchStrategy('least_connections');

      const agentIds = ['agent1', 'agent2', 'agent3'];
      const loadMonitor = loadBalancer.getLoadMonitor();

      // 设置不同的负载
      (loadMonitor as any).agentLoadInfo.set('agent1', {
        agentId: 'agent1',
        connections: 5,
        queueDepth: 2,
        lastActivityTime: Date.now(),
        weight: 1
      });
      (loadMonitor as any).agentLoadInfo.set('agent2', {
        agentId: 'agent2',
        connections: 1,
        queueDepth: 0,
        lastActivityTime: Date.now(),
        weight: 1
      });
      (loadMonitor as any).agentLoadInfo.set('agent3', {
        agentId: 'agent3',
        connections: 3,
        queueDepth: 1,
        lastActivityTime: Date.now(),
        weight: 1
      });

      const selected = loadBalancer.selectAgent(agentIds, {});
      // 应该选择连接数最少的 agent2
      expect(selected).toBe('agent2');
    });

    it('should use consistent hash for same task type', () => {
      loadBalancer.switchStrategy('consistent_hash');

      const agentIds = ['agent1', 'agent2', 'agent3'];

      const selected1 = loadBalancer.selectAgent(agentIds, { taskType: 'type_a' });
      const selected2 = loadBalancer.selectAgent(agentIds, { taskType: 'type_a' });
      const selected3 = loadBalancer.selectAgent(agentIds, { taskType: 'type_b' });

      // 相同的任务类型应该选择相同的智能体
      expect(selected1).toBe(selected2);
      // 不同的任务类型可能选择不同的智能体
      expect(selected1).toBeTruthy();
    });
  });
});
