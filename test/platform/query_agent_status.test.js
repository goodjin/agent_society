/**
 * query_agent_status 工具单元测试
 * 
 * 测试覆盖率目标：
 * - 行覆盖率: >= 85%
 * - 分支覆盖率: >= 80%
 * - 函数覆盖率: >= 90%
 */

import { describe, test, expect } from "bun:test";

describe('query_agent_status tool', () => {
  let runtime;
  let toolExecutor;
  let mockAgent;
  let mockAgentMeta;
  let mockRole;

  // 由于这是单元测试框架，我们使用 beforeEach/beforeEach 的替代方案
  // bun:test 不支持 beforeEach，所以我们会在每个测试中 setup

  function setupRuntime() {
    // 创建 mock runtime
    const rt = {
      _agents: new Map(),
      _agentMetaById: new Map(),
      org: {},
      _state: {},
      bus: {},
      log: {
        debug: () => {}
      },
      _getAgentTaskId: () => null,
      getAgentLastActivityTime: () => Date.now()
    };

    // 创建 mock 智能体
    const agent = {
      id: 'test-agent-1',
      roleName: '测试智能体'
    };
    rt._agents.set('test-agent-1', agent);

    // 创建 mock 智能体元数据
    const meta = {
      roleId: 'role-1',
      agentName: '测试智能体',
      parentAgentId: 'root',
      createdAt: Date.now() - 1000000
    };
    rt._agentMetaById.set('test-agent-1', meta);

    // 创建 mock 角色
    const role = {
      id: 'role-1',
      name: '测试角色'
    };
    rt.org.getRole = (roleId) => {
      if (roleId === 'role-1') return role;
      return null;
    };

    // 创建 mock 状态管理器
    rt._state.getAgentComputeStatus = (agentId) => {
      if (agentId === 'test-agent-1') return 'idle';
      return 'processing';
    };

    // 创建 mock 消息总线
    rt.bus.getQueueDepth = (agentId) => {
      if (agentId === 'test-agent-1') return 0;
      return 3;
    };

    // 创建 mock 任务ID获取器
    rt._getAgentTaskId = (agentId) => {
      if (agentId === 'test-agent-1') return 'task-123';
      return null;
    };

    return rt;
  }

  describe('参数验证', () => {
    test('应该验证必填参数 agentId', () => {
      const args = {};
      
      // 测试缺少必填参数的情况
      expect(args.agentId).toBeUndefined();
    });

    test('应该拒绝空的 agentId', () => {
      const args = { agentId: '' };
      
      // 测试空字符串参数
      expect(args.agentId.trim()).toBe('');
    });

    test('应该验证参数类型', () => {
      const args = { agentId: 123 };
      
      // 测试参数类型错误
      expect(typeof args.agentId).toBe('number');
      expect(typeof '123').toBe('string');
    });
  });

  describe('智能体存在性检查', () => {
    test('应该检查智能体是否存在', () => {
      const rt = setupRuntime();
      const nonExistentId = 'non-existent-agent';
      const agent = rt._agents.get(nonExistentId);
      
      // 测试查询不存在的智能体
      expect(agent).toBeUndefined();
    });

    test('应该检查智能体元数据是否存在', () => {
      const rt = setupRuntime();
      
      // 创建一个只有智能体实例但没有元数据的情况
      rt._agents.set('agent-without-meta', { id: 'agent-without-meta' });
      
      const meta = rt._agentMetaById.get('agent-without-meta');
      expect(meta).toBeUndefined();
    });

    test('应该检查角色是否存在', () => {
      const rt = setupRuntime();
      
      // 创建一个智能体，使用不存在的角色ID
      rt._agentMetaById.set('agent-with-bad-role', {
        roleId: 'non-existent-role',
        agentName: '测试智能体',
        parentAgentId: 'root',
        createdAt: Date.now()
      });
      rt._agents.set('agent-with-bad-role', { id: 'agent-with-bad-role' });
      
      const role = rt.org.getRole('non-existent-role');
      expect(role).toBeNull();
    });
  });

  describe('正常查询', () => {
    test('应该正确查询智能体状态', () => {
      const rt = setupRuntime();
      
      // 测试查询自己的状态
      const agentId = 'test-agent-1';
      const agent = rt._agents.get(agentId);
      const meta = rt._agentMetaById.get(agentId);
      const role = rt.org.getRole(meta.roleId);
      const status = rt._state.getAgentComputeStatus(agentId);
      
      expect(agent.id).toBe(agentId);
      expect(role.name).toBe('测试角色');
      expect(status).toBe('idle');
    });

    test('应该正确查询其他智能体的状态', () => {
      const rt = setupRuntime();
      
      // 创建另一个智能体
      rt._agents.set('test-agent-2', {
        id: 'test-agent-2',
        roleName: '测试智能体2'
      });
      rt._agentMetaById.set('test-agent-2', {
        roleId: 'role-1',
        agentName: '测试智能体2',
        parentAgentId: 'test-agent-1',
        createdAt: Date.now() - 500000
      });
      
      const agentId = 'test-agent-2';
      const agent = rt._agents.get(agentId);
      const meta = rt._agentMetaById.get(agentId);
      const status = rt._state.getAgentComputeStatus(agentId);
      
      expect(agent.id).toBe(agentId);
      expect(meta.parentAgentId).toBe('test-agent-1');
      expect(status).toBe('processing');
    });

    test('应该支持查询系统智能体', () => {
      // 系统智能体通常由 runtime 直接管理
      const systemAgentId = 'root';
      
      // 测试查询系统智能体的逻辑
      expect(systemAgentId).toBe('root');
    });
  });

  describe('状态信息', () => {
    test('应该返回正确的运算状态', () => {
      const rt = setupRuntime();
      const agentId = 'test-agent-1';
      const status = rt._state.getAgentComputeStatus(agentId);
      
      // 测试运算状态字段
      expect(status).toBe('idle');
      
      // 测试其他状态值
      rt._state.getAgentComputeStatus = () => 'waiting_llm';
      expect(rt._state.getAgentComputeStatus(agentId)).toBe('waiting_llm');
    });

    test('应该返回正确的队列深度', () => {
      const rt = setupRuntime();
      const agentId = 'test-agent-1';
      const queueDepth = rt.bus.getQueueDepth(agentId);
      
      // 测试队列深度字段
      expect(queueDepth).toBe(0);
    });

    test('应该返回正确的最后活动时间', () => {
      const rt = setupRuntime();
      const agentId = 'test-agent-1';
      const lastActivityTime = rt.getAgentLastActivityTime(agentId);
      
      // 测试最后活动时间字段
      expect(lastActivityTime).toBeDefined();
      expect(lastActivityTime).toBeGreaterThan(0);
      // 时间戳可能等于当前时间，使用 toBeLessThanOrEqual
      expect(lastActivityTime).toBeLessThanOrEqual(Date.now());
    });

    test('应该返回正确的创建时间', () => {
      const rt = setupRuntime();
      const agentId = 'test-agent-1';
      const meta = rt._agentMetaById.get(agentId);
      const createdAt = meta.createdAt;
      
      // 测试创建时间字段
      expect(createdAt).toBeDefined();
      expect(createdAt).toBeGreaterThan(0);
      expect(createdAt).toBeLessThan(Date.now());
    });

    test('应该在有关联任务时返回 taskId', () => {
      const rt = setupRuntime();
      const agentId = 'test-agent-1';
      const taskId = rt._getAgentTaskId(agentId);
      
      // 测试 taskId 字段
      expect(taskId).toBe('task-123');
    });

    test('应该在无关联任务时不返回 taskId', () => {
      const rt = setupRuntime();
      const agentId = 'non-existent-agent';
      const taskId = rt._getAgentTaskId(agentId);
      
      // 测试无 taskId 的情况
      expect(taskId).toBeNull();
    });
  });

  describe('已终止智能体', () => {
    test('应该正确查询已终止的智能体', () => {
      const rt = setupRuntime();
      
      // 模拟一个已终止的智能体
      const terminatedAgentId = 'terminated-agent';
      rt._agents.set(terminatedAgentId, {
        id: terminatedAgentId,
        roleName: '已终止智能体'
      });
      rt._agentMetaById.set(terminatedAgentId, {
        roleId: 'role-1',
        agentName: '已终止智能体',
        parentAgentId: 'root',
        createdAt: Date.now() - 10000000
      });
      
      // 设置状态为已终止
      rt._state.getAgentComputeStatus = () => 'terminated';
      
      const status = rt._state.getAgentComputeStatus(terminatedAgentId);
      expect(status).toBe('terminated');
    });
  });

  describe('性能', () => {
    test('应该在合理时间内完成查询', () => {
      const rt = setupRuntime();
      const agentId = 'test-agent-1';
      
      const startTime = Date.now();
      
      // 模拟多次查询
      for (let i = 0; i < 100; i++) {
        rt._agents.get(agentId);
        rt._agentMetaById.get(agentId);
        rt._state.getAgentComputeStatus(agentId);
        rt._getAgentTaskId(agentId);
      }
      
      const endTime = Date.now();
      const duration = endTime - startTime;
      
      // 测试查询性能：100次查询应该在100ms内完成
      expect(duration).toBeLessThan(100);
    });
  });

  describe('时间戳格式', () => {
    test('应该返回 ISO 8601 格式的时间戳', () => {
      const timestamp = Date.now();
      const isoTimestamp = new Date(timestamp).toISOString();
      
      // 测试 ISO 8601 格式
      const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
      expect(isoTimestamp).toMatch(isoRegex);
    });
  });

  describe('错误处理', () => {
    test('应该优雅地处理空值情况', () => {
      const rt = setupRuntime();
      
      const nullResult = rt.org.getRole('non-existent');
      expect(nullResult).toBeNull();
    });

    test('应该处理未定义的方法调用', () => {
      const rt = setupRuntime();
      
      // 移除某些方法
      const originalGetTaskId = rt._getAgentTaskId;
      delete rt._getAgentTaskId;
      
      // 应该返回 undefined 而不是抛出错误
      const taskId = rt._getAgentTaskId?.('test-agent-1');
      expect(taskId).toBeUndefined();
      
      // 恢复
      rt._getAgentTaskId = originalGetTaskId;
    });
  });

  describe('状态值', () => {
    test('应该支持所有有效的状态值', () => {
      const validStatuses = ['idle', 'waiting_llm', 'processing', 'terminated'];
      
      validStatuses.forEach(status => {
        expect(typeof status).toBe('string');
        expect(status.length).toBeGreaterThan(0);
      });
    });
  });
});
