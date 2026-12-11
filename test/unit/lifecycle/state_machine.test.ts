/**
 * StateMachine 单元测试
 *
 * 测试状态机的状态转换功能，包括：
 * - 状态转换验证
 * - 状态转换执行
 * - 状态转换日志
 * - 非法状态转换检测
 */

import { describe, expect, test, beforeEach } from "bun:test";
import {
  StateMachine,
  StateMachineManager,
  InvalidStateTransitionError
} from "../../../src/platform/runtime/state_machine.ts";
import type { AgentStatus } from "../../../src/types/global.ts";

describe("StateMachine", () => {
  let stateMachine: StateMachine;

  beforeEach(() => {
    stateMachine = new StateMachine({
      initialState: 'active',
      logger: null
    });
  });

  describe("初始化", () => {
    test("应该创建具有初始状态的状态机", () => {
      expect(stateMachine.currentState).toBe('active');
    });

    test("应该记录初始状态到转换历史", () => {
      const history = stateMachine.getTransitionHistory();
      expect(history.length).toBe(1);
      expect(history[0].fromState).toBe('active');
      expect(history[0].toState).toBe('active');
      expect(history[0].reason).toBe('initial_state');
    });
  });

  describe("状态转换验证", () => {
    test("应该允许从 active 转换到 paused", () => {
      expect(stateMachine.canTransitionTo('paused')).toBe(true);
    });

    test("应该允许从 active 转换到 stopped", () => {
      expect(stateMachine.canTransitionTo('stopped')).toBe(true);
    });

    test("应该允许从 active 转换到 terminated", () => {
      expect(stateMachine.canTransitionTo('terminated')).toBe(true);
    });

    test("应该不允许从 active 转换到 active", () => {
      expect(stateMachine.canTransitionTo('active')).toBe(false);
    });

    test("应该允许从 paused 转换到 active", () => {
      stateMachine.transitionTo({
        targetState: 'paused',
        agentId: 'test_agent',
        reason: 'test_pause'
      });
      expect(stateMachine.canTransitionTo('active')).toBe(true);
    });

    test("应该不允许从 terminated 转换到任何状态", () => {
      stateMachine.transitionTo({
        targetState: 'terminated',
        agentId: 'test_agent',
        reason: 'test_terminate'
      });

      expect(stateMachine.canTransitionTo('active')).toBe(false);
      expect(stateMachine.canTransitionTo('paused')).toBe(false);
      expect(stateMachine.canTransitionTo('stopped')).toBe(false);
      expect(stateMachine.canTransitionTo('terminated')).toBe(false);
    });

    test("应该返回允许的目标状态列表", () => {
      const allowed = stateMachine.getAllowedTransitions();
      expect(allowed).toContain('paused');
      expect(allowed).toContain('stopped');
      expect(allowed).toContain('terminated');
      expect(allowed).not.toContain('active');
    });
  });

  describe("状态转换执行", () => {
    test("应该成功执行合法的状态转换", () => {
      const result = stateMachine.transitionTo({
        targetState: 'paused',
        agentId: 'test_agent',
        reason: 'manual_pause'
      });

      expect(result.success).toBe(true);
      expect(stateMachine.currentState).toBe('paused');
      expect(result.previousState).toBe('active');
    });

    test("应该拒绝非法的状态转换", () => {
      const result = stateMachine.transitionTo({
        targetState: 'active',
        agentId: 'test_agent',
        reason: 'invalid_transition'
      });

      expect(result.success).toBe(false);
      expect(stateMachine.currentState).toBe('active');
      expect(result.error).toBeDefined();
    });

    test("应该记录状态转换到历史", () => {
      stateMachine.transitionTo({
        targetState: 'paused',
        agentId: 'test_agent',
        reason: 'test_pause'
      });

      const history = stateMachine.getTransitionHistory();
      expect(history.length).toBe(2); // 初始状态 + 暂停转换
      expect(history[1].fromState).toBe('active');
      expect(history[1].toState).toBe('paused');
      expect(history[1].reason).toBe('test_pause');
    });

    test("应该支持状态转换链", () => {
      // active -> paused
      const result1 = stateMachine.transitionTo({
        targetState: 'paused',
        agentId: 'test_agent',
        reason: 'pause'
      });
      expect(result1.success).toBe(true);
      expect(stateMachine.currentState).toBe('paused');

      // paused -> active
      const result2 = stateMachine.transitionTo({
        targetState: 'active',
        agentId: 'test_agent',
        reason: 'resume'
      });
      expect(result2.success).toBe(true);
      expect(stateMachine.currentState).toBe('active');

      // active -> paused -> stopped -> terminated
      stateMachine.transitionTo({ targetState: 'paused', agentId: 'test_agent' });
      stateMachine.transitionTo({ targetState: 'stopped', agentId: 'test_agent' });
      const result3 = stateMachine.transitionTo({
        targetState: 'terminated',
        agentId: 'test_agent',
        reason: 'final_termination'
      });
      expect(result3.success).toBe(true);
      expect(stateMachine.currentState).toBe('terminated');
    });
  });

  describe("状态转换历史", () => {
    test("应该返回完整的转换历史", () => {
      stateMachine.transitionTo({ targetState: 'paused', agentId: 'test_agent' });
      stateMachine.transitionTo({ targetState: 'active', agentId: 'test_agent' });
      stateMachine.transitionTo({ targetState: 'paused', agentId: 'test_agent' });

      const history = stateMachine.getTransitionHistory();
      expect(history.length).toBe(4); // 初始状态 + 3次转换
    });

    test("应该支持时间范围过滤", async () => {
      const now = new Date();
      const past = new Date(now.getTime() - 10000);

      stateMachine.transitionTo({
        targetState: 'paused',
        agentId: 'test_agent',
        reason: 'first_pause'
      });

      // 等待一小段时间
      await new Promise(resolve => setTimeout(resolve, 10));

      stateMachine.transitionTo({
        targetState: 'active',
        agentId: 'test_agent',
        reason: 'resume'
      });

      const recentHistory = stateMachine.getTransitionHistory({
        startTime: new Date(now.getTime() + 5)
      });

      // 应该只返回最近的转换
      expect(recentHistory.length).toBeLessThan(stateMachine.getTransitionHistory().length);
    });

    test("应该返回最后一次转换", () => {
      stateMachine.transitionTo({ targetState: 'paused', agentId: 'test_agent' });
      stateMachine.transitionTo({ targetState: 'active', agentId: 'test_agent' });

      const lastTransition = stateMachine.getLastTransition();
      expect(lastTransition).toBeDefined();
      expect(lastTransition?.fromState).toBe('paused');
      expect(lastTransition?.toState).toBe('active');
    });

    test("应该清除指定时间之前的历史", async () => {
      const cutoffTime = new Date();

      stateMachine.transitionTo({ targetState: 'paused', agentId: 'test_agent' });
      await new Promise(resolve => setTimeout(resolve, 10));
      stateMachine.transitionTo({ targetState: 'active', agentId: 'test_agent' });

      stateMachine.clearTransitionHistory({ beforeTime: cutoffTime });

      const history = stateMachine.getTransitionHistory();
      // 应该保留 cutoffTime 之后的转换
      expect(history.every(log => log.timestamp >= cutoffTime)).toBe(true);
    });
  });

  describe("强制设置状态", () => {
    test("应该能够强制设置状态跳过验证", () => {
      stateMachine.forceSetState('terminated', 'test_agent', 'force_terminate');

      expect(stateMachine.currentState).toBe('terminated');
    });

    test("应该记录强制状态转换", () => {
      stateMachine.forceSetState('paused', 'test_agent', 'force_pause');

      const history = stateMachine.getTransitionHistory();
      const forceLog = history.find(log => log.reason === 'force_pause');

      expect(forceLog).toBeDefined();
      expect(forceLog?.fromState).toBe('active');
      expect(forceLog?.toState).toBe('paused');
    });
  });

  describe("状态转换元数据", () => {
    test("应该记录转换元数据", () => {
      const metadata = {
        userId: 'user123',
        timestamp: Date.now(),
        reason: 'maintenance'
      };

      stateMachine.transitionTo({
        targetState: 'paused',
        agentId: 'test_agent',
        reason: 'maintenance_pause',
        metadata
      });

      const history = stateMachine.getTransitionHistory();
      const transition = history[history.length - 1];

      expect(transition.metadata).toEqual(metadata);
    });
  });
});

describe("StateMachineManager", () => {
  let manager: StateMachineManager;

  beforeEach(() => {
    manager = new StateMachineManager({ logger: null });
  });

  describe("状态机管理", () => {
    test("应该为每个智能体创建独立的状态机", () => {
      const machine1 = manager.getOrCreateMachine('agent1', 'active');
      const machine2 = manager.getOrCreateMachine('agent2', 'paused');

      expect(machine1).not.toBe(machine2);
      expect(machine1.currentState).toBe('active');
      expect(machine2.currentState).toBe('paused');
    });

    test("应该返回已存在的状态机", () => {
      const machine1 = manager.getOrCreateMachine('agent1', 'active');
      const machine2 = manager.getOrCreateMachine('agent1', 'paused');

      expect(machine1).toBe(machine2);
      expect(machine1.currentState).toBe('active'); // 保持初始状态
    });

    test("应该能够获取状态机", () => {
      manager.getOrCreateMachine('agent1', 'active');

      const machine = manager.getMachine('agent1');
      expect(machine).toBeDefined();
      expect(machine?.currentState).toBe('active');
    });

    test("应该返回 undefined 对于不存在的状态机", () => {
      const machine = manager.getMachine('nonexistent');
      expect(machine).toBeUndefined();
    });

    test("应该能够移除状态机", () => {
      manager.getOrCreateMachine('agent1', 'active');
      expect(manager.getMachine('agent1')).toBeDefined();

      const removed = manager.removeMachine('agent1');
      expect(removed).toBe(true);
      expect(manager.getMachine('agent1')).toBeUndefined();
    });

    test("应该返回 false 当移除不存在的状态机", () => {
      const removed = manager.removeMachine('nonexistent');
      expect(removed).toBe(false);
    });
  });

  describe("批量状态查询", () => {
    test("应该获取所有智能体的状态", () => {
      manager.getOrCreateMachine('agent1', 'active');
      manager.getOrCreateMachine('agent2', 'paused');
      manager.getOrCreateMachine('agent3', 'stopped');

      const states = manager.getAllStates();

      expect(states.size).toBe(3);
      expect(states.get('agent1')).toBe('active');
      expect(states.get('agent2')).toBe('paused');
      expect(states.get('agent3')).toBe('stopped');
    });

    test("应该返回状态机数量", () => {
      expect(manager.size).toBe(0);

      manager.getOrCreateMachine('agent1', 'active');
      expect(manager.size).toBe(1);

      manager.getOrCreateMachine('agent2', 'paused');
      expect(manager.size).toBe(2);
    });

    test("应该能够清除所有状态机", () => {
      manager.getOrCreateMachine('agent1', 'active');
      manager.getOrCreateMachine('agent2', 'paused');

      expect(manager.size).toBe(2);

      manager.clear();

      expect(manager.size).toBe(0);
      expect(manager.getMachine('agent1')).toBeUndefined();
      expect(manager.getMachine('agent2')).toBeUndefined();
    });
  });

  describe("独立状态管理", () => {
    test("每个状态机的状态应该独立", () => {
      const machine1 = manager.getOrCreateMachine('agent1', 'active');
      const machine2 = manager.getOrCreateMachine('agent2', 'active');

      // 转换 agent1 到 paused
      machine1.transitionTo({ targetState: 'paused', agentId: 'agent1' });

      expect(machine1.currentState).toBe('paused');
      expect(machine2.currentState).toBe('active');
    });

    test("每个状态机的历史应该独立", () => {
      const machine1 = manager.getOrCreateMachine('agent1', 'active');
      const machine2 = manager.getOrCreateMachine('agent2', 'active');

      machine1.transitionTo({ targetState: 'paused', agentId: 'agent1' });
      machine2.transitionTo({ targetState: 'stopped', agentId: 'agent2' });

      expect(machine1.getTransitionHistory().length).toBe(2);
      expect(machine2.getTransitionHistory().length).toBe(2);

      expect(machine1.getLastTransition()?.toState).toBe('paused');
      expect(machine2.getLastTransition()?.toState).toBe('stopped');
    });
  });
});

describe("状态转换规则", () => {
  test("应该正确实现所有状态转换规则", () => {
    const machine = new StateMachine({ initialState: 'active', logger: null });

    // active -> paused, stopped, terminated
    expect(machine.canTransitionTo('paused')).toBe(true);
    expect(machine.canTransitionTo('stopped')).toBe(true);
    expect(machine.canTransitionTo('terminated')).toBe(true);
    expect(machine.canTransitionTo('active')).toBe(false);

    // 转换到 paused
    machine.transitionTo({ targetState: 'paused', agentId: 'test' });

    // paused -> active, stopped, terminated
    expect(machine.canTransitionTo('active')).toBe(true);
    expect(machine.canTransitionTo('stopped')).toBe(true);
    expect(machine.canTransitionTo('terminated')).toBe(true);
    expect(machine.canTransitionTo('paused')).toBe(false);

    // 转换到 stopped
    machine.transitionTo({ targetState: 'stopped', agentId: 'test' });

    // stopped -> terminated
    expect(machine.canTransitionTo('terminated')).toBe(true);
    expect(machine.canTransitionTo('active')).toBe(false);
    expect(machine.canTransitionTo('paused')).toBe(false);
    expect(machine.canTransitionTo('stopped')).toBe(false);

    // 转换到 terminated
    machine.transitionTo({ targetState: 'terminated', agentId: 'test' });

    // terminated -> (无)
    expect(machine.canTransitionTo('active')).toBe(false);
    expect(machine.canTransitionTo('paused')).toBe(false);
    expect(machine.canTransitionTo('stopped')).toBe(false);
    expect(machine.canTransitionTo('terminated')).toBe(false);
  });
});
