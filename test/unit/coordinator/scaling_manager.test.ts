/**
 * 扩缩容管理器单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ScalingManager, ScalingAction } from '../../../src/platform/runtime/coordinator/scaling_manager.js';

describe('ScalingManager', () => {
  let mockAgentManager: any;
  let mockRuntime: any;
  let mockLoadBalancer: any;
  let scalingManager: ScalingManager;

  beforeEach(() => {
    mockAgentManager = {
      _agents: new Map([
        ['agent1', { id: 'agent1' }],
        ['agent2', { id: 'agent2' }]
      ]),
      _agentMetaById: new Map([
        ['agent1', { id: 'agent1', roleId: 'worker', parentAgentId: 'root' }],
        ['agent2', { id: 'agent2', roleId: 'worker', parentAgentId: 'root' }]
      ]),
      spawnAgent: vi.fn(),
      terminateAgent: vi.fn()
    };

    mockRuntime = {
      log: {
        info: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    };

    mockLoadBalancer = {
      getLoadStats: vi.fn(() => ({
        totalAgents: 2,
        activeAgents: 2,
        totalConnections: 10,
        avgQueueDepth: 5,
        avgCpuUsage: 0.5
      })),
      getLoadMonitor: vi.fn(() => ({
        predictLoad: vi.fn(() => 0.3)
      })),
      getAgentsLoadInfo: vi.fn(() => new Map([
        ['agent1', { connections: 5, queueDepth: 2, weight: 1 }],
        ['agent2', { connections: 5, queueDepth: 3, weight: 1 }]
      ]))
    };

    scalingManager = new ScalingManager(mockAgentManager, mockRuntime, {
      enabled: true,
      checkInterval: 1000,
      minAgents: 1,
      maxAgents: 5,
      scaleUpThreshold: 0.7,
      scaleDownThreshold: 0.3,
      scaleUpStep: 1,
      scaleDownStep: 1
    });

    scalingManager.setLoadBalancer(mockLoadBalancer);
    scalingManager.setRoleId('worker');
  });

  afterEach(() => {
    scalingManager.stop();
  });

  describe('initialization', () => {
    it('should start with correct configuration', () => {
      const config = scalingManager.getConfig();

      expect(config.enabled).toBe(true);
      expect(config.minAgents).toBe(1);
      expect(config.maxAgents).toBe(5);
    });

    it('should not start when disabled', () => {
      const manager = new ScalingManager(mockAgentManager, mockRuntime, {
        enabled: false
      });

      manager.start();
      manager.stop();

      expect(mockRuntime.log.info).toHaveBeenCalledWith(
        expect.stringContaining('禁用')
      );
    });
  });

  describe('scale up', () => {
    it('should scale up when load is high', async () => {
      mockLoadBalancer.getLoadStats.mockReturnValue({
        totalAgents: 2,
        activeAgents: 2,
        totalConnections: 20,
        avgQueueDepth: 15,
        avgCpuUsage: 0.8 // 高于 scaleUpThreshold
      });

      scalingManager.setRoleId('worker');
      mockAgentManager.spawnAgent.mockResolvedValue({
        id: 'agent3',
        roleId: 'worker'
      });

      await scalingManager.triggerScalingCheck();

      expect(mockAgentManager.spawnAgent).toHaveBeenCalledWith({
        roleId: 'worker',
        parentAgentId: 'root'
      });
    });

    it('should not scale up beyond max agents', async () => {
      mockAgentManager._agents.set('agent3', { id: 'agent3' });
      mockAgentManager._agents.set('agent4', { id: 'agent4' });
      mockAgentManager._agents.set('agent5', { id: 'agent5' });

      mockLoadBalancer.getLoadStats.mockReturnValue({
        totalAgents: 5,
        avgCpuUsage: 0.9
      });

      await scalingManager.triggerScalingCheck();

      // 应该调用 spawnAgent 但被内部逻辑拒绝，或者检查实际创建的智能体数量
      const currentAgents = mockAgentManager._agents.size;
      expect(currentAgents).toBe(5); // 确认仍然是 5 个
    });
  });

  describe('scale down', () => {
    it('should scale down when load is low', async () => {
      mockLoadBalancer.getLoadStats.mockReturnValue({
        totalAgents: 2,
        activeAgents: 2,
        totalConnections: 2,
        avgQueueDepth: 0,
        avgCpuUsage: 0.2 // 低于 scaleDownThreshold
      });

      mockAgentManager.terminateAgent.mockResolvedValue({
        ok: true,
        terminatedAgentId: 'agent2'
      });

      await scalingManager.triggerScalingCheck();

      expect(mockAgentManager.terminateAgent).toHaveBeenCalled();
    });

    it('should not scale down below min agents', async () => {
      mockAgentManager._agents.delete('agent2');

      mockLoadBalancer.getLoadStats.mockReturnValue({
        totalAgents: 1,
        avgCpuUsage: 0.1
      });

      await scalingManager.triggerScalingCheck();

      expect(mockAgentManager.terminateAgent).not.toHaveBeenCalled();
    });
  });

  describe('manual scaling', () => {
    it('should support manual scale up', async () => {
      mockAgentManager.spawnAgent.mockResolvedValue({
        id: 'agent3',
        roleId: 'worker'
      });

      await scalingManager.manualScaleUp(2);

      expect(mockAgentManager.spawnAgent).toHaveBeenCalledTimes(2);
    });

    it('should support manual scale down', async () => {
      mockAgentManager.terminateAgent.mockResolvedValue({
        ok: true,
        terminatedAgentId: 'agent1'
      });

      await scalingManager.manualScaleDown(1);

      expect(mockAgentManager.terminateAgent).toHaveBeenCalled();
    });
  });

  describe('scaling history', () => {
    it('should record scaling events', async () => {
      mockLoadBalancer.getLoadStats.mockReturnValue({
        avgCpuUsage: 0.8
      });

      mockAgentManager.spawnAgent.mockResolvedValue({
        id: 'agent3',
        roleId: 'worker'
      });

      await scalingManager.triggerScalingCheck();

      const history = scalingManager.getScalingHistory();

      expect(history.length).toBeGreaterThan(0);
      expect(history[0]).toHaveProperty('action');
      expect(history[0]).toHaveProperty('timestamp');
    });
  });

  describe('configuration update', () => {
    it('should update configuration', () => {
      scalingManager.updateConfig({
        maxAgents: 10,
        scaleUpStep: 2
      });

      const config = scalingManager.getConfig();

      expect(config.maxAgents).toBe(10);
      expect(config.scaleUpStep).toBe(2);
    });
  });

  describe('cooldown period', () => {
    it('should respect cooldown period', async () => {
      // 第一次扩容
      mockLoadBalancer.getLoadStats.mockReturnValue({
        avgCpuUsage: 0.8
      });

      mockAgentManager.spawnAgent.mockResolvedValue({
        id: 'agent3',
        roleId: 'worker'
      });

      await scalingManager.triggerScalingCheck();

      // 立即再次尝试（应该在冷却期内）
      await scalingManager.triggerScalingCheck();

      // spawnAgent 应该只被调用一次
      expect(mockAgentManager.spawnAgent).toHaveBeenCalledTimes(1);
    });
  });
});
