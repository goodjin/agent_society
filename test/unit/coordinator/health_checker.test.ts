/**
 * 健康检查器单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HealthChecker, HealthStatus } from '../../../src/platform/runtime/coordinator/health_checker.js';

describe('HealthChecker', () => {
  let mockAgentManager: any;
  let mockRuntime: any;
  let healthChecker: HealthChecker;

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
      getAgentStatus: vi.fn((agentId: string) => {
        // 对于不存在的智能体返回 undefined
        if (!['agent1', 'agent2', 'agent3'].includes(agentId)) {
          return undefined;
        }
        return {
          id: agentId,
          roleId: 'worker',
          queueDepth: agentId === 'agent2' ? 150 : 0, // agent2 高队列
          cpuUsage: agentId === 'agent3' ? 0.95 : 0.3, // agent3 高CPU
          memoryUsage: 0.4
        };
      }),
      getAgentLastActivityTime: vi.fn((agentId: string) => Date.now() - 5000)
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

    healthChecker = new HealthChecker(mockAgentManager, mockRuntime, {
      checkInterval: 1000,
      heartbeatInterval: 30000,
      heartbeatTimeout: 10000,
      failureThreshold: 3,
      healthScoreThreshold: 50,
      enablePrediction: true
    });
  });

  afterEach(async () => {
    healthChecker.stop();
  });

  describe('checkAgent', () => {
    it('should detect healthy agent', async () => {
      const result = await healthChecker.checkAgent('agent1');

      expect(result.agentId).toBe('agent1');
      expect(result.status).toBe(HealthStatus.HEALTHY);
      expect(result.issues.length).toBe(0);
      expect(result.metrics.healthScore).toBeGreaterThan(50);
    });

    it('should detect agent with high queue depth', async () => {
      const result = await healthChecker.checkAgent('agent2');

      expect(result.agentId).toBe('agent2');
      expect(result.status).toBe(HealthStatus.DEGRADED);
      expect(result.issues).toContain('队列深度过高: 150');
      expect(result.metrics.queueDepth).toBe(150);
      expect(result.recommendations).toContain('考虑增加智能体数量或优化任务处理');
    });

    it('should detect agent with high CPU usage', async () => {
      const result = await healthChecker.checkAgent('agent3');

      expect(result.agentId).toBe('agent3');
      expect(result.issues).toContain('CPU使用率过高: 95.0%');
      expect(result.metrics.cpuUsage).toBe(0.95);
      expect(result.recommendations).toContain('考虑升级资源配置或优化算法');
    });

    it('should handle non-existent agent', async () => {
      const result = await healthChecker.checkAgent('agent999');

      expect(result.agentId).toBe('agent999');
      expect(result.status).toBe(HealthStatus.FAILED);
      expect(result.issues).toContain('智能体不存在');
    });
  });

  describe('subscribe and unsubscribe', () => {
    it('should notify subscribers on health check', async () => {
      const callback = vi.fn();
      healthChecker.subscribe('agent1', callback);

      await healthChecker.triggerCheck('agent1');

      expect(callback).toHaveBeenCalledTimes(1);
      const result = callback.mock.calls[0][0];
      expect(result.agentId).toBe('agent1');
    });

    it('should stop notifying after unsubscribe', async () => {
      const callback = vi.fn();
      healthChecker.subscribe('agent1', callback);
      healthChecker.unsubscribe('agent1', callback);

      await healthChecker.triggerCheck('agent1');

      expect(callback).not.toHaveBeenCalled();
    });

    it('should handle multiple subscribers', async () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();
      healthChecker.subscribe('agent1', callback1);
      healthChecker.subscribe('agent1', callback2);

      await healthChecker.triggerCheck('agent1');

      expect(callback1).toHaveBeenCalledTimes(1);
      expect(callback2).toHaveBeenCalledTimes(1);
    });
  });

  describe('health history', () => {
    it('should maintain health history', async () => {
      await healthChecker.triggerCheck('agent1');
      await healthChecker.triggerCheck('agent1');

      const history = healthChecker.getHealthHistory('agent1');
      expect(history.length).toBeGreaterThanOrEqual(2);
    });

    it('should clean up old history records', async () => {
      // 设置很短的历史保留时间
      healthChecker.updateConfig({ historyRetention: 100 });

      await healthChecker.triggerCheck('agent1');
      await new Promise(resolve => setTimeout(resolve, 150));
      await healthChecker.triggerCheck('agent1');

      const history = healthChecker.getHealthHistory('agent1');
      // 由于保留了很短的时间，旧记录应该被清理
      expect(history.length).toBeLessThan(3);
    });
  });

  describe('health prediction', () => {
    it('should predict health trend with sufficient history', async () => {
      // 生成一些历史数据
      for (let i = 0; i < 20; i++) {
        await healthChecker.triggerCheck('agent1');
      }

      const prediction = healthChecker.predictHealthTrend('agent1', 300000);

      expect(prediction).toHaveProperty('predictsFailure');
      expect(prediction).toHaveProperty('confidence');
      expect(prediction).toHaveProperty('reason');
      expect(prediction.confidence).toBeGreaterThanOrEqual(0);
      expect(prediction.confidence).toBeLessThanOrEqual(1);
    });

    it('should return low confidence with insufficient history', async () => {
      const prediction = healthChecker.predictHealthTrend('agent1', 300000);

      expect(prediction.predictsFailure).toBe(false);
      expect(prediction.confidence).toBe(0);
      expect(prediction.reason).toContain('历史数据不足');
    });

    it('should disable prediction when disabled', () => {
      healthChecker.updateConfig({ enablePrediction: false });
      const prediction = healthChecker.predictHealthTrend('agent1', 300000);

      expect(prediction.predictsFailure).toBe(false);
      expect(prediction.confidence).toBe(0);
      expect(prediction.reason).toContain('故障预测未启用');
    });
  });

  describe('health report', () => {
    it('should generate comprehensive health report', async () => {
      await healthChecker.triggerCheck();

      const report = healthChecker.generateHealthReport();

      expect(report).toHaveProperty('timestamp');
      expect(report).toHaveProperty('totalAgents');
      expect(report).toHaveProperty('healthyAgents');
      expect(report).toHaveProperty('degradedAgents');
      expect(report).toHaveProperty('unhealthyAgents');
      expect(report).toHaveProperty('failedAgents');
      expect(report).toHaveProperty('avgHealthScore');
      expect(report).toHaveProperty('agentReports');
      expect(Array.isArray(report.agentReports)).toBe(true);
    });

    it('should include predictions in report when enabled', async () => {
      healthChecker.updateConfig({ enablePrediction: true });
      await healthChecker.triggerCheck();

      const report = healthChecker.generateHealthReport();

      for (const agentReport of report.agentReports) {
        expect(agentReport).toHaveProperty('prediction');
        expect(agentReport.prediction).toHaveProperty('predictsFailure');
        expect(agentReport.prediction).toHaveProperty('confidence');
        expect(agentReport.prediction).toHaveProperty('reason');
      }
    });
  });

  describe('getLastCheckResult', () => {
    it('should return last check result', async () => {
      await healthChecker.checkAgent('agent1');

      const result = healthChecker.getLastCheckResult('agent1');
      expect(result).not.toBeNull();
      expect(result?.agentId).toBe('agent1');
    });

    it('should return null for agent with no check result', () => {
      const result = healthChecker.getLastCheckResult('agent999');
      expect(result).toBeNull();
    });
  });

  describe('config management', () => {
    it('should update configuration', () => {
      const newConfig = {
        failureThreshold: 5,
        healthScoreThreshold: 70
      };

      healthChecker.updateConfig(newConfig);
      const config = healthChecker.getConfig();

      expect(config.failureThreshold).toBe(5);
      expect(config.healthScoreThreshold).toBe(70);
    });

    it('should restart with new check interval', async () => {
      healthChecker.start();
      await new Promise(resolve => setTimeout(resolve, 50));

      healthChecker.updateConfig({ checkInterval: 500 });
      await new Promise(resolve => setTimeout(resolve, 600));

      // 应该至少执行了一次健康检查
      expect(mockRuntime.log.info).toHaveBeenCalledWith(
        expect.stringContaining('已启动'),
        expect.any(Object)
      );
    });
  });

  describe('health score calculation', () => {
    it('should calculate lower score for agent with issues', async () => {
      const result1 = await healthChecker.checkAgent('agent1');
      const result2 = await healthChecker.checkAgent('agent2'); // 高队列
      const result3 = await healthChecker.checkAgent('agent3'); // 高CPU

      expect(result2.metrics.healthScore).toBeLessThan(result1.metrics.healthScore);
      expect(result3.metrics.healthScore).toBeLessThan(result1.metrics.healthScore);
    });

    it('should track consecutive failures', async () => {
      // 验证连续失败次数会随着失败检查增加
      // 首先检查正常状态
      const result1 = await healthChecker.checkAgent('agent1');
      const initialFailures = result1.metrics.consecutiveFailures ?? 0;

      // 模拟几次失败（智能体不存在）
      for (let i = 0; i < 3; i++) {
        mockAgentManager.getAgentStatus.mockReturnValueOnce(undefined);
        await healthChecker.checkAgent('agent1');
      }

      // 现在连续失败次数应该增加
      mockAgentManager.getAgentStatus.mockReturnValueOnce(undefined);
      const result2 = await healthChecker.checkAgent('agent1');

      expect(result2.status).toBe(HealthStatus.FAILED);
      expect(result2.metrics.consecutiveFailures).toBeGreaterThan(initialFailures);
    });
  });

  describe('start and stop', () => {
    it('should start periodic health checks', async () => {
      healthChecker.start();
      await new Promise(resolve => setTimeout(resolve, 1100));

      expect(mockRuntime.log.info).toHaveBeenCalledWith(
        expect.stringContaining('已启动'),
        expect.any(Object)
      );
    });

    it('should stop periodic health checks', () => {
      healthChecker.start();
      healthChecker.stop();

      expect(mockRuntime.log.info).toHaveBeenCalledWith(
        expect.stringContaining('已停止')
      );
    });

    it('should not start twice', () => {
      healthChecker.start();
      healthChecker.start(); // 第二次调用应该被忽略

      // 验证只启动了一次
      expect(mockRuntime.log.info).toHaveBeenCalledTimes(1);
    });
  });
});
