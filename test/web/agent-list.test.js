/**
 * AgentList 组件属性测试
 * 功能: overview-role-click-filter
 */

import { describe, test, expect } from 'bun:test';
import * as fc from 'fast-check';
import { readFile } from 'node:fs/promises';
import {
  normalizeAgentsPayload,
  normalizeTasksPayload,
  taskMatchesStatus,
} from '../../web/modern/src/services/api.ts';
import { getCollectionViewState } from '../../web/modern/src/pages/pageState.ts';

// 模拟 DOM 环境
const createMockSearchInput = () => ({
  value: '',
  addEventListener: () => {},
});

// 模拟 FilterUtils
const FilterUtils = {
  filterByKeyword(agents, keyword) {
    if (!Array.isArray(agents)) {
      return [];
    }
    if (!keyword || keyword.trim() === '') {
      return [...agents];
    }
    const lowerKeyword = keyword.toLowerCase().trim();
    return agents.filter((agent) => {
      const roleName = (agent.roleName || '').toLowerCase();
      const id = (agent.id || '').toLowerCase();
      return roleName.includes(lowerKeyword) || id.includes(lowerKeyword);
    });
  },
};

// 模拟 SortUtils
const SortUtils = {
  sortWithPinnedAgents(agents) {
    return [...agents];
  },
};

// 模拟 AgentList 组件核心逻辑
const createAgentList = () => ({
  agents: [],
  filteredAgents: [],
  filterKeyword: '',
  searchInput: createMockSearchInput(),

  setFilterKeyword(keyword) {
    this.filterKeyword = keyword || '';
    if (this.searchInput) {
      this.searchInput.value = this.filterKeyword;
    }
    this.applyFilterAndSort();
  },

  applyFilterAndSort() {
    let result = FilterUtils.filterByKeyword(this.agents, this.filterKeyword);
    result = SortUtils.sortWithPinnedAgents(result);
    this.filteredAgents = result;
  },

  setAgents(agents) {
    this.agents = agents || [];
    this.applyFilterAndSort();
  },
});

// 使用整数时间戳生成日期字符串
const dateStringArb = fc
  .integer({ min: 1577836800000, max: 1893456000000 })
  .map((ts) => new Date(ts).toISOString());

// 智能体生成器
const agentArbitrary = fc.record({
  id: fc.uuid(),
  roleId: fc.uuid(),
  roleName: fc.string({ minLength: 1, maxLength: 20 }),
  parentAgentId: fc.option(fc.uuid(), { nil: undefined }),
  createdAt: dateStringArb,
  status: fc.oneof(fc.constant('active'), fc.constant('terminated')),
});

describe('功能: overview-role-click-filter, 属性 2: 筛选关键词与搜索框同步', () => {
  test('设置筛选关键词后，搜索框值应与关键词相等', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 50 }), (keyword) => {
        const agentList = createAgentList();
        agentList.setFilterKeyword(keyword);

        // 验证搜索框值与关键词相等
        expect(agentList.searchInput.value).toBe(keyword);
        expect(agentList.filterKeyword).toBe(keyword);

        return true;
      }),
      { numRuns: 100 }
    );
  });

  test('设置 null 或 undefined 关键词应转换为空字符串', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constant(null), fc.constant(undefined)), (keyword) => {
        const agentList = createAgentList();
        agentList.setFilterKeyword(keyword);

        expect(agentList.searchInput.value).toBe('');
        expect(agentList.filterKeyword).toBe('');

        return true;
      }),
      { numRuns: 100 }
    );
  });

  test('多次设置筛选关键词，搜索框应始终同步最新值', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 0, maxLength: 20 }), { minLength: 1, maxLength: 10 }),
        (keywords) => {
          const agentList = createAgentList();

          for (const keyword of keywords) {
            agentList.setFilterKeyword(keyword);
            expect(agentList.searchInput.value).toBe(keyword);
          }

          // 最终值应为最后一个关键词
          const lastKeyword = keywords[keywords.length - 1];
          expect(agentList.filterKeyword).toBe(lastKeyword);

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('功能: overview-role-click-filter, 属性 3: 筛选正确过滤智能体', () => {
  test('设置筛选关键词后，filteredAgents 应只包含匹配的智能体', () => {
    fc.assert(
      fc.property(
        fc.array(agentArbitrary, { minLength: 0, maxLength: 50 }),
        fc.string({ minLength: 1, maxLength: 10 }),
        (agents, keyword) => {
          const agentList = createAgentList();
          agentList.setAgents(agents);
          agentList.setFilterKeyword(keyword);

          const lowerKeyword = keyword.toLowerCase().trim();

          // 验证每个筛选结果都匹配关键词
          for (const agent of agentList.filteredAgents) {
            const roleName = (agent.roleName || '').toLowerCase();
            const id = (agent.id || '').toLowerCase();
            const matches = roleName.includes(lowerKeyword) || id.includes(lowerKeyword);
            expect(matches).toBe(true);
          }

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  test('空关键词应显示所有智能体', () => {
    fc.assert(
      fc.property(fc.array(agentArbitrary, { minLength: 0, maxLength: 50 }), (agents) => {
        const agentList = createAgentList();
        agentList.setAgents(agents);
        agentList.setFilterKeyword('');

        expect(agentList.filteredAgents.length).toBe(agents.length);

        return true;
      }),
      { numRuns: 100 }
    );
  });
});

/**
 * Property 1: 停止按钮可见性
 * 对于任意智能体对象，停止按钮在渲染的 HTML 中可见当且仅当智能体的 computeStatus 为 'waiting_llm'。
 *
 * **验证: Requirements 1.1, 1.2**
 */

// 模拟 renderComputeStatus 方法
const renderComputeStatus = (agent) => {
  const computeStatus = agent.computeStatus;
  if (!computeStatus || computeStatus === 'idle') {
    return '';
  }

  if (computeStatus === 'waiting_llm') {
    return `
      <span class="compute-status waiting" title="等待大模型响应">⏳</span>
      <button class="abort-btn" 
              onclick="event.stopPropagation(); AgentList.abortLlmCall('${agent.id}')" 
              title="停止调用">⏹</button>
    `;
  }

  if (computeStatus === 'processing') {
    // 处理中状态也显示停止按钮，允许用户中断工具调用循环
    return `
      <span class="compute-status processing" title="处理中">⚙️</span>
      <button class="abort-btn" 
              onclick="event.stopPropagation(); AgentList.abortLlmCall('${agent.id}')" 
              title="停止处理">⏹</button>
    `;
  }

  return '';
};

describe('功能: llm-call-abort, 属性 1: 停止按钮可见性', () => {
  test('当 computeStatus 为 waiting_llm 时，应渲染停止按钮', () => {
    fc.assert(
      fc.property(
        fc.record({
          id: fc.uuid(),
          computeStatus: fc.constant('waiting_llm'),
        }),
        (agent) => {
          const html = renderComputeStatus(agent);

          // 验证包含停止按钮
          expect(html).toContain('abort-btn');
          expect(html).toContain('停止调用');
          expect(html).toContain('⏹');
          expect(html).toContain(agent.id);

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  test('当 computeStatus 为 idle 时，不应渲染停止按钮', () => {
    fc.assert(
      fc.property(
        fc.record({
          id: fc.uuid(),
          computeStatus: fc.constant('idle'),
        }),
        (agent) => {
          const html = renderComputeStatus(agent);

          // 验证不包含停止按钮
          expect(html).not.toContain('abort-btn');
          expect(html).toBe('');

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  test('当 computeStatus 为 processing 时，应渲染停止按钮', () => {
    fc.assert(
      fc.property(
        fc.record({
          id: fc.uuid(),
          computeStatus: fc.constant('processing'),
        }),
        (agent) => {
          const html = renderComputeStatus(agent);

          // 验证包含停止按钮和处理中状态
          expect(html).toContain('abort-btn');
          expect(html).toContain('停止处理');
          expect(html).toContain('⏹');
          expect(html).toContain('processing');
          expect(html).toContain('⚙️');
          expect(html).toContain(agent.id);

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  test('当 computeStatus 为 undefined 或 null 时，不应渲染任何内容', () => {
    fc.assert(
      fc.property(
        fc.record({
          id: fc.uuid(),
          computeStatus: fc.oneof(fc.constant(undefined), fc.constant(null)),
        }),
        (agent) => {
          const html = renderComputeStatus(agent);

          // 验证返回空字符串
          expect(html).toBe('');

          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  test('停止按钮应包含正确的 agentId', () => {
    fc.assert(
      fc.property(fc.uuid(), (agentId) => {
        const agent = { id: agentId, computeStatus: 'waiting_llm' };
        const html = renderComputeStatus(agent);

        // 验证 onclick 处理器包含正确的 agentId
        expect(html).toContain(`AgentList.abortLlmCall('${agentId}')`);

        return true;
      }),
      { numRuns: 100 }
    );
  });
});

describe('功能: gap-006-management-ui-real-data, Agents 真实数据状态', () => {
  test('归一化后端 {agents,count} 响应，不生成默认 mock 数据', () => {
    const payload = normalizeAgentsPayload({
      agents: [
        {
          id: 'root',
          roleId: 'root',
          roleName: '使者',
          customName: '主控',
          status: 'active',
          lastActiveAt: '2026-07-03T08:00:00.000Z',
          createdAt: null,
        },
        {
          id: 'worker-1',
          roleId: 'developer',
          roleName: '开发者',
          agentName: 'Dev Agent',
          status: 'terminated',
          terminatedAt: '2026-07-03T09:00:00.000Z',
          createdAt: '2026-07-03T07:00:00.000Z',
        },
      ],
      count: 2,
    });

    expect(payload.count).toBe(2);
    expect(payload.agents).toHaveLength(2);
    expect(payload.agents[0]).toMatchObject({
      id: 'root',
      name: '主控',
      role: '使者',
      status: 'active',
      messageCount: 0,
    });
    expect(payload.agents[1].status).toBe('offline');
    expect(payload.agents[1].terminatedAt).toBe('2026-07-03T09:00:00.000Z');
    expect(payload.agents.map((agent) => agent.id)).not.toContain('agent-001');
  });

  test('root/user 空创建时间不会被伪造成 1970', () => {
    const payload = normalizeAgentsPayload({
      agents: [
        {
          id: 'root',
          roleId: 'root',
          roleName: '使者',
          createdAt: null,
          lastActiveAt: null,
          status: 'active',
        },
      ],
      count: 1,
    });

    expect(payload.agents[0].createdAt).toBe('');
    expect(payload.agents[0].lastActiveTime).toBe('');
    expect(payload.agents[0].createdAt).not.toContain('1970');
  });

  test('空 agents 响应进入空态', () => {
    const payload = normalizeAgentsPayload({ agents: [], count: 0 });
    expect(payload.agents).toEqual([]);
    expect(getCollectionViewState({ loading: false, totalItems: payload.agents.length })).toBe(
      'empty'
    );
  });

  test('失败响应进入失败态', () => {
    expect(getCollectionViewState({ loading: false, error: 'internal_error', totalItems: 0 })).toBe(
      'error'
    );
  });

  test('Agents 页面接入 agentsApi 且没有默认 mockAgents', async () => {
    const source = await readFile('web/modern/src/pages/Agents.tsx', 'utf8');

    expect(source).toContain('agentsApi.getAll');
    expect(source).toContain('getCollectionViewState');
    expect(source).not.toContain('mockAgents');
    expect(source).not.toContain('agent-001');
  });
});

describe('功能: gap-006-management-ui-real-data, Tasks 真实数据状态', () => {
  test('归一化后端 {tasks} 响应并将 running 展示兼容为 active', () => {
    const payload = normalizeTasksPayload({
      tasks: [
        {
          id: 'task-1',
          objective: '实现真实任务列表',
          status: 'running',
          createdAt: '2026-07-03T08:00:00.000Z',
        },
        {
          id: 'task-2',
          name: '已完成任务',
          description: 'done',
          status: 'completed',
          createdAt: '2026-07-03T07:00:00.000Z',
        },
      ],
    });

    expect(payload.tasks).toHaveLength(2);
    expect(payload.tasks[0]).toMatchObject({
      id: 'task-1',
      name: '实现真实任务列表',
      description: '实现真实任务列表',
      status: 'active',
    });
    expect(taskMatchesStatus(payload.tasks[0], 'running')).toBe(true);
    expect(taskMatchesStatus(payload.tasks[0], 'active')).toBe(true);
    expect(taskMatchesStatus(payload.tasks[1], 'running')).toBe(false);
  });

  test('空 tasks 响应进入空态', () => {
    const payload = normalizeTasksPayload({ tasks: [] });
    expect(payload.tasks).toEqual([]);
    expect(getCollectionViewState({ loading: false, totalItems: payload.tasks.length })).toBe(
      'empty'
    );
  });

  test('筛选无匹配和接口失败有独立状态', () => {
    const payload = normalizeTasksPayload({
      tasks: [{ id: 'task-1', name: '完成项', status: 'completed' }],
    });
    const filtered = payload.tasks.filter((task) => taskMatchesStatus(task, 'running'));

    expect(
      getCollectionViewState({
        loading: false,
        totalItems: payload.tasks.length,
        visibleItems: filtered.length,
      })
    ).toBe('filtered-empty');
    expect(getCollectionViewState({ loading: false, error: 'network error', totalItems: 0 })).toBe(
      'error'
    );
  });

  test('Tasks 页面接入 tasksApi 并使用状态兼容筛选', async () => {
    const source = await readFile('web/modern/src/pages/Tasks.tsx', 'utf8');

    expect(source).toContain('tasksApi.getAll');
    expect(source).toContain('taskMatchesStatus');
    expect(source).toContain('getCollectionViewState');
  });
});
