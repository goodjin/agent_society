/**
 * AgentRegistrar 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  AgentRegistrar,
  AgentStatus,
  AgentRegistrationData,
  AgentInfo,
  RegistrarStats,
  RegistrationEventType,
  EventBus,
  Logger,
  createAgentRegistrar
} from '../../../src/platform/agents/agent_registrar';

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

describe('AgentRegistrar', () => {
  let registrar: AgentRegistrar;
  let eventBus: MockEventBus;
  let logger: MockLogger;

  beforeEach(() => {
    eventBus = new MockEventBus();
    logger = new MockLogger();
    registrar = new AgentRegistrar(eventBus, logger);
  });

  afterEach(() => {
    registrar.dispose();
  });

  describe('构造函数和基本功能', () => {
    it('应该创建实例而不传入事件总线和日志器', () => {
      const testRegistrar = new AgentRegistrar();
      expect(testRegistrar).toBeDefined();
      testRegistrar.dispose();
    });

    it('应该创建实例并传入事件总线和日志器', () => {
      expect(registrar).toBeDefined();
      expect(eventBus).toBeDefined();
      expect(logger).toBeDefined();
    });

    it('工厂函数应该创建实例', () => {
      const testRegistrar = createAgentRegistrar(eventBus, logger);
      expect(testRegistrar).toBeInstanceOf(AgentRegistrar);
      testRegistrar.dispose();
    });
  });

  describe('注册智能体', () => {
    it('应该成功注册智能体', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        name: 'Test Agent'
      };

      const agentId = registrar.register(agentData);

      expect(agentId).toBeDefined();
      expect(typeof agentId).toBe('string');
      expect(agentId).toMatch(/^agent-/);
    });

    it('应该生成唯一的智能体 ID', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role'
      };

      const agentId1 = registrar.register(agentData);
      const agentId2 = registrar.register(agentData);

      expect(agentId1).not.toBe(agentId2);
    });

    it('应该为未指定名称的智能体生成默认名称', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role'
      };

      const agentId = registrar.register(agentData);
      const agent = registrar.get(agentId);

      expect(agent).toBeDefined();
      expect(agent?.name).toMatch(/^Agent-/);
    });

    it('应该正确保存智能体信息', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        name: 'Test Agent',
        parentId: undefined,
        metadata: { key: 'value' }
      };

      const agentId = registrar.register(agentData);
      const agent = registrar.get(agentId);

      expect(agent).toBeDefined();
      expect(agent?.id).toBe(agentId);
      expect(agent?.roleId).toBe('test-role');
      expect(agent?.name).toBe('Test Agent');
      expect(agent?.parentId).toBeNull();
      expect(agent?.status).toBe(AgentStatus.Initializing);
      expect(agent?.metadata).toEqual({ key: 'value' });
    });

    it('注册时应该设置默认状态为 Initializing', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role'
      };

      const agentId = registrar.register(agentData);
      const agent = registrar.get(agentId);

      expect(agent?.status).toBe(AgentStatus.Initializing);
    });

    it('注册时应该创建创建时间戳', () => {
      const before = Date.now();
      const agentData: AgentRegistrationData = {
        roleId: 'test-role'
      };

      const agentId = registrar.register(agentData);
      const agent = registrar.get(agentId);
      const after = Date.now();

      expect(agent?.createdAt).toBeInstanceOf(Date);
      expect(agent!.createdAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(agent!.createdAt.getTime()).toBeLessThanOrEqual(after);
    });

    it('应该发布注册事件', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        name: 'Test Agent'
      };

      registrar.register(agentData);

      expect(eventBus.getEventCount(RegistrationEventType.AgentRegistered)).toBe(1);
    });

    it('应该记录注册信息', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role'
      };

      registrar.register(agentData);

      const infoLogs = logger.getLogsByLevel('info');
      expect(infoLogs.some(log => log.message.includes('Agent registered'))).toBe(true);
    });
  });

  describe('父子关系管理', () => {
    it('应该注册父子关系', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const childData: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      const childId = registrar.register(childData);

      const parent = registrar.get(parentId);
      const child = registrar.get(childId);

      expect(parent).toBeDefined();
      expect(child?.parentId).toBe(parentId);
    });

    it('应该获取父智能体的子智能体', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const childData1: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      const childId1 = registrar.register(childData1);

      const childData2: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      const childId2 = registrar.register(childData2);

      const children = registrar.getByParentId(parentId);

      expect(children).toHaveLength(2);
      expect(children.some(c => c.id === childId1)).toBe(true);
      expect(children.some(c => c.id === childId2)).toBe(true);
    });

    it('应该获取子智能体数量', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      registrar.register({ roleId: 'child-role', parentId });
      registrar.register({ roleId: 'child-role', parentId });

      expect(registrar.getChildCount(parentId)).toBe(2);
    });

    it('注册不存在的父智能体应该抛出异常', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'child-role',
        parentId: 'nonexistent-parent'
      };

      expect(() => registrar.register(agentData)).toThrow('Parent agent not found');
    });

    it('没有子智能体时应该返回空数组', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const children = registrar.getByParentId(parentId);

      expect(children).toEqual([]);
    });

    it('没有子智能体时应该返回数量为 0', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      expect(registrar.getChildCount(parentId)).toBe(0);
    });
  });

  describe('获取智能体', () => {
    it('应该成功获取已注册的智能体', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        name: 'Test Agent'
      };

      const agentId = registrar.register(agentData);
      const agent = registrar.get(agentId);

      expect(agent).toBeDefined();
      expect(agent?.id).toBe(agentId);
    });

    it('获取不存在的智能体应该返回 undefined', () => {
      const agent = registrar.get('nonexistent-agent');

      expect(agent).toBeUndefined();
    });

    it('get 方法应该返回智能体信息的副本', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        name: 'Original Name'
      };

      const agentId = registrar.register(agentData);
      const agent1 = registrar.get(agentId);
      const agent2 = registrar.get(agentId);

      // 修改副本不应该影响原始数据
      if (agent1) {
        agent1.name = 'Modified Name';
      }

      expect(agent2?.name).toBe('Original Name');
    });
  });

  describe('检查智能体是否存在', () => {
    it('已注册的智能体应该存在', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      expect(registrar.exists(agentId)).toBe(true);
    });

    it('不存在的智能体应该不存在', () => {
      expect(registrar.exists('nonexistent-agent')).toBe(false);
    });
  });

  describe('获取所有智能体', () => {
    it('应该获取所有活跃的智能体', () => {
      registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });
      registrar.register({ roleId: 'role3' });

      const agents = registrar.getAll();

      expect(agents).toHaveLength(3);
    });

    it('默认不包含已终止的智能体', () => {
      const agentId1 = registrar.register({ roleId: 'role1' });
      const agentId2 = registrar.register({ roleId: 'role2' });

      registrar.unregister(agentId1, 'test reason');

      const agents = registrar.getAll();

      expect(agents).toHaveLength(1);
      expect(agents[0].id).toBe(agentId2);
    });

    it('应该包含已终止的智能体（当 includeTerminated 为 true）', () => {
      const agentId1 = registrar.register({ roleId: 'role1' });
      const agentId2 = registrar.register({ roleId: 'role2' });

      registrar.unregister(agentId1, 'test reason');

      const agents = registrar.getAll({ includeTerminated: true });

      expect(agents).toHaveLength(2);
    });

    it('getAll 方法应该返回智能体信息的副本', () => {
      registrar.register({ roleId: 'role1', name: 'Agent 1' });
      registrar.register({ roleId: 'role2', name: 'Agent 2' });

      const agents1 = registrar.getAll();
      const agents2 = registrar.getAll();

      // 修改副本不应该影响原始数据
      if (agents1[0]) {
        agents1[0].name = 'Modified';
      }

      expect(agents2[0].name).toBe('Agent 1');
    });
  });

  describe('获取智能体数量', () => {
    it('应该正确计算智能体数量', () => {
      registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });
      registrar.register({ roleId: 'role3' });

      expect(registrar.getCount()).toBe(3);
    });

    it('默认不包含已终止的智能体', () => {
      const agentId1 = registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });

      registrar.unregister(agentId1, 'test reason');

      expect(registrar.getCount()).toBe(1);
    });

    it('应该包含已终止的智能体（当 includeTerminated 为 true）', () => {
      const agentId1 = registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });

      registrar.unregister(agentId1, 'test reason');

      expect(registrar.getCount({ includeTerminated: true })).toBe(2);
    });
  });

  describe('更新智能体信息', () => {
    it('应该更新智能体名称', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        name: 'Original Name'
      };

      const agentId = registrar.register(agentData);
      registrar.updateInfo(agentId, { name: 'New Name' });

      const agent = registrar.get(agentId);

      expect(agent?.name).toBe('New Name');
    });

    it('应该更新智能体状态', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Initializing);

      registrar.updateInfo(agentId, { status: AgentStatus.Idle });

      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Idle);
    });

    it('应该更新智能体元数据', () => {
      const agentData: AgentRegistrationData = {
        roleId: 'test-role',
        metadata: { key1: 'value1' }
      };

      const agentId = registrar.register(agentData);
      registrar.updateInfo(agentId, { metadata: { key2: 'value2' } });

      const agent = registrar.get(agentId);

      expect(agent?.metadata).toEqual({ key1: 'value1', key2: 'value2' });
    });

    it('更新不存在的智能体应该抛出异常', () => {
      expect(() => {
        registrar.updateInfo('nonexistent-agent', { name: 'New Name' });
      }).toThrow('Agent not found');
    });

    it('状态改变时应该发布事件', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      registrar.updateInfo(agentId, { status: AgentStatus.Idle });

      expect(eventBus.getEventCount(RegistrationEventType.AgentStatusChanged)).toBe(1);
    });

    it('状态相同时不应该发布事件', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      registrar.updateInfo(agentId, { status: AgentStatus.Initializing });

      expect(eventBus.getEventCount(RegistrationEventType.AgentStatusChanged)).toBe(0);
    });
  });

  describe('设置父智能体', () => {
    it('应该设置新的父智能体', () => {
      const agentData: AgentRegistrationData = { roleId: 'agent-role' };
      const agentId = registrar.register(agentData);

      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      registrar.setParent(agentId, parentId);

      const agent = registrar.get(agentId);

      expect(agent?.parentId).toBe(parentId);
    });

    it('应该取消父智能体', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const childData: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      const childId = registrar.register(childData);

      registrar.setParent(childId, null);

      const child = registrar.get(childId);

      expect(child?.parentId).toBeNull();
    });

    it('设置不存在的父智能体应该抛出异常', () => {
      const agentData: AgentRegistrationData = { roleId: 'agent-role' };
      const agentId = registrar.register(agentData);

      expect(() => {
        registrar.setParent(agentId, 'nonexistent-parent');
      }).toThrow('Parent agent not found');
    });

    it('设置自己为父智能体应该抛出异常', () => {
      const agentData: AgentRegistrationData = { roleId: 'agent-role' };
      const agentId = registrar.register(agentData);

      expect(() => {
        registrar.setParent(agentId, agentId);
      }).toThrow('Cannot set agent as its own parent');
    });

    it('应该从旧父智能体的子列表中移除', () => {
      const oldParentData: AgentRegistrationData = { roleId: 'old-parent' };
      const oldParentId = registrar.register(oldParentData);

      const agentData: AgentRegistrationData = {
        roleId: 'agent-role',
        parentId: oldParentId
      };
      const agentId = registrar.register(agentData);

      expect(registrar.getChildCount(oldParentId)).toBe(1);

      const newParentData: AgentRegistrationData = { roleId: 'new-parent' };
      const newParentId = registrar.register(newParentData);

      registrar.setParent(agentId, newParentId);

      expect(registrar.getChildCount(oldParentId)).toBe(0);
      expect(registrar.getChildCount(newParentId)).toBe(1);
    });

    it('父智能体变更时应该发布事件', () => {
      const agentData: AgentRegistrationData = { roleId: 'agent-role' };
      const agentId = registrar.register(agentData);

      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      registrar.setParent(agentId, parentId);

      expect(eventBus.getEventCount(RegistrationEventType.AgentParentChanged)).toBe(1);
    });
  });

  describe('注销智能体', () => {
    it('应该成功注销智能体', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      registrar.unregister(agentId, 'test reason');

      const agent = registrar.get(agentId);

      expect(agent?.status).toBe(AgentStatus.Terminated);
    });

    it('注销智能体应该从父智能体的子列表中移除', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const childData: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      const childId = registrar.register(childData);

      expect(registrar.getChildCount(parentId)).toBe(1);

      registrar.unregister(childId, 'test reason');

      expect(registrar.getChildCount(parentId)).toBe(0);
    });

    it('注销不存在的智能体应该抛出异常', () => {
      expect(() => {
        registrar.unregister('nonexistent-agent', 'test reason');
      }).toThrow('Agent not found');
    });

    it('注销时应该发布事件', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      registrar.unregister(agentId, 'test reason');

      expect(eventBus.getEventCount(RegistrationEventType.AgentUnregistered)).toBe(1);
    });

    it('注销时应该记录日志', () => {
      const agentData: AgentRegistrationData = { roleId: 'test-role' };
      const agentId = registrar.register(agentData);

      registrar.unregister(agentId, 'test reason');

      const infoLogs = logger.getLogsByLevel('info');
      expect(infoLogs.some(log => log.message.includes('Agent unregistered'))).toBe(true);
    });
  });

  describe('获取统计信息', () => {
    it('应该返回正确的统计信息', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const childData1: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      registrar.register(childData1);

      const childData2: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      registrar.register(childData2);

      registrar.register({ roleId: 'orphan-role' });

      const stats = registrar.getStats();

      expect(stats.totalAgents).toBe(4);
      expect(stats.activeAgents).toBe(4);
      expect(stats.terminatedAgents).toBe(0);
      expect(stats.totalChildren).toBe(2);
    });

    it('应该正确统计已终止的智能体', () => {
      registrar.register({ roleId: 'role1' });
      const agentId2 = registrar.register({ roleId: 'role2' });
      registrar.register({ roleId: 'role3' });

      registrar.unregister(agentId2, 'test reason');

      const stats = registrar.getStats();

      expect(stats.totalAgents).toBe(3);
      expect(stats.activeAgents).toBe(2);
      expect(stats.terminatedAgents).toBe(1);
    });

    it('空注册表应该返回零统计', () => {
      const stats = registrar.getStats();

      expect(stats.totalAgents).toBe(0);
      expect(stats.activeAgents).toBe(0);
      expect(stats.terminatedAgents).toBe(0);
      expect(stats.totalChildren).toBe(0);
    });
  });

  describe('销毁后的行为', () => {
    it('销毁后应该清除所有智能体', () => {
      registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });

      registrar.dispose();

      const agents = registrar.getAll();
      expect(agents).toHaveLength(0);
    });

    it('销毁后应该清除父子关系', () => {
      const parentData: AgentRegistrationData = { roleId: 'parent-role' };
      const parentId = registrar.register(parentData);

      const childData: AgentRegistrationData = {
        roleId: 'child-role',
        parentId
      };
      registrar.register(childData);

      registrar.dispose();

      const children = registrar.getByParentId(parentId);
      expect(children).toHaveLength(0);
    });

    it('销毁后获取智能体应该返回 undefined', () => {
      const agentId = registrar.register({ roleId: 'test-role' });
      
      registrar.dispose();

      const agent = registrar.get(agentId);
      expect(agent).toBeUndefined();
    });

    it('销毁后检查存在应该返回 false', () => {
      const agentId = registrar.register({ roleId: 'test-role' });
      
      registrar.dispose();

      expect(registrar.exists(agentId)).toBe(false);
    });

    it('销毁后获取所有智能体应该返回空数组', () => {
      registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });

      registrar.dispose();

      const agents = registrar.getAll();
      expect(agents).toEqual([]);
    });

    it('销毁后注册智能体应该抛出异常', () => {
      registrar.dispose();

      expect(() => {
        registrar.register({ roleId: 'test-role' });
      }).toThrow('AgentRegistrar has been disposed');
    });

    it('销毁后更新信息应该抛出异常', () => {
      registrar.dispose();

      expect(() => {
        registrar.updateInfo('test-agent', { name: 'New Name' });
      }).toThrow('AgentRegistrar has been disposed');
    });

    it('销毁后设置父智能体应该抛出异常', () => {
      registrar.dispose();

      expect(() => {
        registrar.setParent('test-agent', 'parent-agent');
      }).toThrow('AgentRegistrar has been disposed');
    });

    it('销毁后注销智能体应该抛出异常', () => {
      registrar.dispose();

      expect(() => {
        registrar.unregister('test-agent', 'test reason');
      }).toThrow('AgentRegistrar has been disposed');
    });

    it('销毁后获取统计信息应该返回零统计', () => {
      registrar.register({ roleId: 'role1' });
      registrar.register({ roleId: 'role2' });

      registrar.dispose();

      const stats = registrar.getStats();
      expect(stats.totalAgents).toBe(0);
      expect(stats.activeAgents).toBe(0);
      expect(stats.terminatedAgents).toBe(0);
      expect(stats.totalChildren).toBe(0);
    });

    it('重复销毁应该安全', () => {
      registrar.dispose();
      expect(() => {
        registrar.dispose();
      }).not.toThrow();
    });
  });

  describe('综合场景测试', () => {
    it('应该正确管理复杂的智能体树', () => {
      // 创建根智能体
      const rootId = registrar.register({ roleId: 'root' });

      // 创建二级智能体
      const child1Id = registrar.register({ roleId: 'child', parentId: rootId });
      const child2Id = registrar.register({ roleId: 'child', parentId: rootId });

      // 创建三级智能体
      const grandchild1Id = registrar.register({ roleId: 'grandchild', parentId: child1Id });
      const grandchild2Id = registrar.register({ roleId: 'grandchild', parentId: child1Id });

      // 验证结构
      expect(registrar.getChildCount(rootId)).toBe(2);
      expect(registrar.getChildCount(child1Id)).toBe(2);
      expect(registrar.getChildCount(child2Id)).toBe(0);

      expect(registrar.getChildCount(grandchild1Id)).toBe(0);
      expect(registrar.getChildCount(grandchild2Id)).toBe(0);

      // 验证总数
      expect(registrar.getCount()).toBe(5);
    });

    it('应该正确处理智能体状态转换', () => {
      const agentId = registrar.register({ roleId: 'test-role' });

      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Initializing);

      registrar.updateInfo(agentId, { status: AgentStatus.Idle });
      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Idle);

      registrar.updateInfo(agentId, { status: AgentStatus.Processing });
      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Processing);

      registrar.updateInfo(agentId, { status: AgentStatus.Waiting });
      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Waiting);

      registrar.updateInfo(agentId, { status: AgentStatus.Idle });
      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Idle);

      registrar.unregister(agentId, 'test');
      expect(registrar.get(agentId)?.status).toBe(AgentStatus.Terminated);
    });

    it('应该正确处理大量智能体注册', () => {
      const count = 100;
      const agentIds: string[] = [];

      for (let i = 0; i < count; i++) {
        const agentId = registrar.register({ roleId: `role-${i % 10}` });
        agentIds.push(agentId);
      }

      expect(registrar.getCount()).toBe(count);
      expect(registrar.getAll()).toHaveLength(count);

      // 验证所有智能体都可以访问
      for (const agentId of agentIds) {
        expect(registrar.exists(agentId)).toBe(true);
        expect(registrar.get(agentId)).toBeDefined();
      }
    });
  });
});
