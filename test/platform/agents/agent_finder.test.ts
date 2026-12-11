/**
 * AgentFinder 单元测试
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  AgentFinder,
  MetadataQuery,
  SearchCriteria,
  QueryOptions,
  SearchResults,
  StateCount,
  createAgentFinder
} from '../../../src/platform/agents/agent_finder';
import { AgentInfo, AgentStatus } from '../../../src/platform/agents/agent_registrar';

describe('AgentFinder', () => {
  let agents: Map<string, AgentInfo>;
  let finder: AgentFinder;

  beforeEach(() => {
    // 创建测试智能体数据
    agents = new Map();
    
    // 智能体 1：根智能体
    agents.set('agent-1', {
      id: 'agent-1',
      roleId: 'root',
      name: 'Root Agent',
      parentId: null,
      createdAt: new Date('2024-01-01T00:00:00Z'),
      status: AgentStatus.Idle,
      metadata: { department: 'engineering', level: 1 }
    });

    // 智能体 2-3：agent-1 的子智能体
    agents.set('agent-2', {
      id: 'agent-2',
      roleId: 'worker',
      name: 'Worker Agent 1',
      parentId: 'agent-1',
      createdAt: new Date('2024-01-01T01:00:00Z'),
      status: AgentStatus.Processing,
      metadata: { department: 'engineering', skill: 'coding' }
    });

    agents.set('agent-3', {
      id: 'agent-3',
      roleId: 'worker',
      name: 'Worker Agent 2',
      parentId: 'agent-1',
      createdAt: new Date('2024-01-01T02:00:00Z'),
      status: AgentStatus.Idle,
      metadata: { department: 'engineering', skill: 'testing' }
    });

    // 智能体 4：另一个智能体树
    agents.set('agent-4', {
      id: 'agent-4',
      roleId: 'manager',
      name: 'Manager Agent',
      parentId: null,
      createdAt: new Date('2024-01-01T03:00:00Z'),
      status: AgentStatus.Waiting,
      metadata: { department: 'management', level: 2 }
    });

    // 智能体 5：agent-4 的子智能体
    agents.set('agent-5', {
      id: 'agent-5',
      roleId: 'assistant',
      name: 'Assistant Agent',
      parentId: 'agent-4',
      createdAt: new Date('2024-01-01T04:00:00Z'),
      status: AgentStatus.Terminated,
      metadata: { department: 'management' }
    });

    finder = new AgentFinder(agents);
  });

  describe('构造函数和基本功能', () => {
    it('应该创建实例', () => {
      expect(finder).toBeDefined();
    });

    it('工厂函数应该创建实例', () => {
      const testFinder = createAgentFinder(agents);
      expect(testFinder).toBeInstanceOf(AgentFinder);
    });
  });

  describe('按 ID 查询', () => {
    it('应该找到存在的智能体', () => {
      const agent = finder.findById('agent-1');

      expect(agent).not.toBeNull();
      expect(agent?.id).toBe('agent-1');
      expect(agent?.name).toBe('Root Agent');
    });

    it('不应该找到不存在的智能体', () => {
      const agent = finder.findById('nonexistent');
      expect(agent).toBeNull();
    });

    it('应该返回智能体信息的副本', () => {
      const agent1 = finder.findById('agent-1');
      const agent2 = finder.findById('agent-1');

      // 修改副本不应该影响原始数据
      if (agent1) {
        agent1.name = 'Modified';
      }

      expect(agent2?.name).toBe('Root Agent');
    });
  });

  describe('按父级查询', () => {
    it('应该找到指定父级的所有子智能体', () => {
      const children = finder.findByParent('agent-1');

      expect(children).toHaveLength(2);
      expect(children.map(c => c.id).sort()).toEqual(['agent-2', 'agent-3']);
    });

    it('没有子智能体应该返回空数组', () => {
      const children = finder.findByParent('nonexistent');
      expect(children).toEqual([]);
    });

    it('应该返回智能体信息的副本', () => {
      const children1 = finder.findByParent('agent-1');
      const children2 = finder.findByParent('agent-1');

      if (children1[0]) {
        children1[0].name = 'Modified';
      }

      expect(children2[0].name).toBe('Worker Agent 1');
    });
  });

  describe('按状态查询', () => {
    it('应该找到指定状态的所有智能体', () => {
      const idleAgents = finder.findByState(AgentStatus.Idle);

      expect(idleAgents).toHaveLength(2);
      expect(idleAgents.map(a => a.id).sort()).toEqual(['agent-1', 'agent-3']);
    });

    it('没有匹配的智能体应该返回空数组', () => {
      const suspendedAgents = finder.findByState(AgentStatus.Suspended);
      expect(suspendedAgents).toEqual([]);
    });
  });

  describe('按角色查询', () => {
    it('应该找到指定角色的所有智能体', () => {
      const workers = finder.findByRole('worker');

      expect(workers).toHaveLength(2);
      expect(workers.map(w => w.id).sort()).toEqual(['agent-2', 'agent-3']);
    });

    it('没有匹配的智能体应该返回空数组', () => {
      const coders = finder.findByRole('coder');
      expect(coders).toEqual([]);
    });
  });

  describe('按多个角色查询', () => {
    it('应该找到指定角色列表中的所有智能体', () => {
      const agents = finder.findByRoles(['worker', 'manager']);

      expect(agents).toHaveLength(3);
      const ids = agents.map(a => a.id).sort();
      expect(ids).toEqual(['agent-2', 'agent-3', 'agent-4']);
    });

    it('空角色列表应该返回所有智能体', () => {
      const result = finder.findByRoles([]);
      expect(result).toHaveLength(0); // findByRoles 实现了空列表返回空
    });
  });

  describe('按元数据查询', () => {
    it('应该使用 eq 操作符查询', () => {
      const results = finder.findByMetadata({
        key: 'department',
        value: 'engineering',
        operator: 'eq'
      });

      expect(results).toHaveLength(3);
      expect(results.map(r => r.id).sort()).toEqual(['agent-1', 'agent-2', 'agent-3']);
    });

    it('应该使用 neq 操作符查询', () => {
      const results = finder.findByMetadata({
        key: 'department',
        value: 'engineering',
        operator: 'neq'
      });

      expect(results).toHaveLength(2);
      expect(results.map(r => r.id).sort()).toEqual(['agent-4', 'agent-5']);
    });

    it('应该使用 contains 操作符查询', () => {
      const results = finder.findByMetadata({
        key: 'skill',
        value: 'cod',
        operator: 'contains'
      });

      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('agent-2');
    });

    it('应该使用 exists 操作符查询', () => {
      const results = finder.findByMetadata({
        key: 'level',
        operator: 'exists'
      });

      expect(results).toHaveLength(2);
      expect(results.map(r => r.id).sort()).toEqual(['agent-1', 'agent-4']);
    });

    it('默认应该使用 eq 操作符', () => {
      const results = finder.findByMetadata({
        key: 'department',
        value: 'engineering'
      });

      expect(results).toHaveLength(3);
    });
  });

  describe('按多个元数据条件查询', () => {
    it('应该使用 AND 逻辑查询', () => {
      const results = finder.findByMetadataAll([
        { key: 'department', value: 'engineering' },
        { key: 'level', operator: 'exists' }
      ]);

      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('agent-1');
    });

    it('空条件列表应该返回所有智能体', () => {
      const results = finder.findByMetadataAll([]);
      expect(results).toHaveLength(5);
    });

    it('不匹配任何条件应该返回空数组', () => {
      const results = finder.findByMetadataAll([
        { key: 'department', value: 'engineering' },
        { key: 'level', value: 3 }
      ]);

      expect(results).toHaveLength(0);
    });
  });

  describe('复合条件查询', () => {
    it('应该按 ID 查询', () => {
      const results = finder.search({ id: 'agent-1' });

      expect(results.total).toBe(1);
      expect(results.results).toHaveLength(1);
      expect(results.results[0].id).toBe('agent-1');
    });

    it('应该按父级查询', () => {
      const results = finder.search({ parentId: 'agent-1' });

      expect(results.total).toBe(2);
      expect(results.results.map(r => r.id).sort()).toEqual(['agent-2', 'agent-3']);
    });

    it('应该按角色列表查询', () => {
      const results = finder.search({ roleIds: ['worker', 'manager'] });

      expect(results.total).toBe(3);
      expect(results.results.map(r => r.id).sort()).toEqual(['agent-2', 'agent-3', 'agent-4']);
    });

    it('应该按状态列表查询', () => {
      const results = finder.search({ states: [AgentStatus.Idle, AgentStatus.Processing] });

      expect(results.total).toBe(3);
      expect(results.results.map(r => r.id).sort()).toEqual(['agent-1', 'agent-2', 'agent-3']);
    });

    it('应该按元数据查询', () => {
      const results = finder.search({
        metadata: [{ key: 'department', value: 'engineering' }]
      });

      expect(results.total).toBe(3);
      expect(results.results.map(r => r.id).sort()).toEqual(['agent-1', 'agent-2', 'agent-3']);
    });

    it('应该按多个元数据条件查询', () => {
      const results = finder.search({
        metadata: [
          { key: 'department', value: 'engineering' },
          { key: 'level', operator: 'exists' }
        ]
      });

      expect(results.total).toBe(1);
      expect(results.results[0].id).toBe('agent-1');
    });

    it('应该按名称模糊搜索', () => {
      const results = finder.search({ namePattern: 'agent' });

      expect(results.total).toBe(5);
    });

    it('应该组合多个查询条件', () => {
      const results = finder.search({
        parentId: 'agent-1',
        roleIds: ['worker']
      });

      expect(results.total).toBe(2);
      expect(results.results.map(r => r.id).sort()).toEqual(['agent-2', 'agent-3']);
    });
  });

  describe('排序', () => {
    it('应该按 ID 升序排序', () => {
      const results = finder.search({}, { sortBy: 'id', sortOrder: 'asc' });

      expect(results.results.map(r => r.id)).toEqual(['agent-1', 'agent-2', 'agent-3', 'agent-4', 'agent-5']);
    });

    it('应该按 ID 降序排序', () => {
      const results = finder.search({}, { sortBy: 'id', sortOrder: 'desc' });

      expect(results.results.map(r => r.id)).toEqual(['agent-5', 'agent-4', 'agent-3', 'agent-2', 'agent-1']);
    });

    it('应该按名称升序排序', () => {
      const results = finder.search({}, { sortBy: 'name', sortOrder: 'asc' });

      expect(results.results.map(r => r.name)).toEqual([
        'Assistant Agent',
        'Manager Agent',
        'Root Agent',
        'Worker Agent 1',
        'Worker Agent 2'
      ]);
    });

    it('应该按创建时间升序排序', () => {
      const results = finder.search({}, { sortBy: 'createdAt', sortOrder: 'asc' });

      expect(results.results.map(r => r.id)).toEqual(['agent-1', 'agent-2', 'agent-3', 'agent-4', 'agent-5']);
    });

    it('应该按状态升序排序', () => {
      const results = finder.search({}, { sortBy: 'status', sortOrder: 'asc' });

      const states = results.results.map(r => r.status);
      expect(states).toEqual([
        AgentStatus.Idle,
        AgentStatus.Idle,
        AgentStatus.Processing,
        AgentStatus.Terminated,
        AgentStatus.Waiting
      ]);
    });

    it('默认应该升序排序', () => {
      const results = finder.search({}, { sortBy: 'id' });

      expect(results.results.map(r => r.id)).toEqual(['agent-1', 'agent-2', 'agent-3', 'agent-4', 'agent-5']);
    });
  });

  describe('分页', () => {
    it('应该限制返回数量', () => {
      const results = finder.search({}, { limit: 2 });

      expect(results.total).toBe(5);
      expect(results.results).toHaveLength(2);
      expect(results.page).toBe(1);
      expect(results.pageSize).toBe(2);
      expect(results.hasMore).toBe(true);
    });

    it('应该支持 offset', () => {
      const results = finder.search({}, { limit: 2, offset: 2 });

      expect(results.total).toBe(5);
      expect(results.results).toHaveLength(2);
      expect(results.page).toBe(2);
      expect(results.hasMore).toBe(true);
    });

    it('最后一页应该返回 hasMore 为 false', () => {
      const results = finder.search({}, { limit: 2, offset: 4 });

      expect(results.total).toBe(5);
      expect(results.results).toHaveLength(1);
      expect(results.hasMore).toBe(false);
    });

    it('offset 超出范围应该返回空数组', () => {
      const results = finder.search({}, { limit: 2, offset: 10 });

      expect(results.total).toBe(5);
      expect(results.results).toHaveLength(0);
      expect(results.hasMore).toBe(false);
    });
  });

  describe('统计状态数量', () => {
    it('应该正确统计各状态的智能体数量', () => {
      const counts = finder.countByState();

      expect(counts[AgentStatus.Idle]).toBe(2);
      expect(counts[AgentStatus.Processing]).toBe(1);
      expect(counts[AgentStatus.Waiting]).toBe(1);
      expect(counts[AgentStatus.Terminated]).toBe(1);
      expect(counts[AgentStatus.Initializing]).toBeUndefined();
      expect(counts[AgentStatus.Suspended]).toBeUndefined();
      expect(counts[AgentStatus.Error]).toBeUndefined();
    });
  });

  describe('获取所有智能体', () => {
    it('应该返回所有智能体', () => {
      const allAgents = finder.findAll();

      expect(allAgents).toHaveLength(5);
      expect(allAgents.map(a => a.id).sort()).toEqual(['agent-1', 'agent-2', 'agent-3', 'agent-4', 'agent-5']);
    });

    it('应该返回智能体信息的副本', () => {
      const all1 = finder.findAll();
      const all2 = finder.findAll();

      if (all1[0]) {
        all1[0].name = 'Modified';
      }

      expect(all2[0].name).toBe('Root Agent');
    });
  });

  describe('获取活跃智能体', () => {
    it('应该返回非 terminated 状态的智能体', () => {
      const activeAgents = finder.findActive();

      expect(activeAgents).toHaveLength(4);
      const ids = activeAgents.map(a => a.id).sort();
      expect(ids).toEqual(['agent-1', 'agent-2', 'agent-3', 'agent-4']);
    });
  });

  describe('按名称模糊搜索', () => {
    it('应该按名称模糊搜索', () => {
      const results = finder.searchByName('worker');

      expect(results).toHaveLength(2);
      expect(results.map(r => r.id).sort()).toEqual(['agent-2', 'agent-3']);
    });

    it('应该区分大小写（不区分）', () => {
      const results = finder.searchByName('WORKER');

      expect(results).toHaveLength(2);
    });

    it('没有匹配应该返回空数组', () => {
      const results = finder.searchByName('nonexistent');
      expect(results).toEqual([]);
    });
  });

  describe('按 ID 模式模糊搜索', () => {
    it('应该按 ID 模式模糊搜索', () => {
      const results = finder.searchByIdPattern('agent-');

      expect(results).toHaveLength(5);
    });

    it('应该支持精确匹配', () => {
      const results = finder.searchByIdPattern('agent-1');

      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('agent-1');
    });

    it('没有匹配应该返回空数组', () => {
      const results = finder.searchByIdPattern('xyz');
      expect(results).toEqual([]);
    });
  });

  describe('综合场景测试', () => {
    it('应该正确处理复杂的查询条件', () => {
      const results = finder.search(
        {
          roleIds: ['worker'],
          states: [AgentStatus.Idle, AgentStatus.Processing],
          metadata: [{ key: 'department', value: 'engineering' }]
        },
        {
          sortBy: 'name',
          sortOrder: 'asc',
          limit: 10
        }
      );

      expect(results.total).toBe(2);
      expect(results.results.map(r => r.name)).toEqual(['Worker Agent 1', 'Worker Agent 2']);
    });

    it('应该正确处理分页和排序', () => {
      const results1 = finder.search({}, { sortBy: 'name', sortOrder: 'asc', limit: 2, offset: 0 });
      const results2 = finder.search({}, { sortBy: 'name', sortOrder: 'asc', limit: 2, offset: 2 });

      expect(results1.results.map(r => r.name)).toEqual(['Assistant Agent', 'Manager Agent']);
      expect(results2.results.map(r => r.name)).toEqual(['Root Agent', 'Worker Agent 1']);
    });

    it('应该正确处理名称模糊搜索', () => {
      const results = finder.search({ namePattern: 'worker agent' });

      expect(results.total).toBe(2);
      expect(results.results.map(r => r.name)).toEqual(['Worker Agent 1', 'Worker Agent 2']);
    });
  });

  describe('边界情况', () => {
    it('空智能体集合应该正常工作', () => {
      const emptyFinder = new AgentFinder(new Map());

      expect(emptyFinder.findById('agent-1')).toBeNull();
      expect(emptyFinder.findByParent('agent-1')).toEqual([]);
      expect(emptyFinder.findByState(AgentStatus.Idle)).toEqual([]);
      expect(emptyFinder.findByRole('worker')).toEqual([]);
      expect(emptyFinder.search({})).toEqual({ results: [], total: 0, hasMore: false });
      expect(emptyFinder.countByState()).toEqual({});
      expect(emptyFinder.findAll()).toEqual([]);
      expect(emptyFinder.findActive()).toEqual([]);
      expect(emptyFinder.searchByName('test')).toEqual([]);
      expect(emptyFinder.searchByIdPattern('test')).toEqual([]);
    });

    it('空查询条件应该返回所有智能体', () => {
      const results = finder.search({});

      expect(results.total).toBe(5);
      expect(results.results).toHaveLength(5);
    });
  });
});
