/**
 * 会话页左侧的智能体列表（GET /api/agents）与设置页的 Agent 清单
 * （GET /api/config/agents）是两份不同的数据，返回结构也不同。
 *
 * 这里锁住两者的返回结构，避免再次被同一个处理方法覆盖：
 * - /api/agents 返回会话对象（id / roleName / count），前端据此渲染会话列表；
 * - /api/config/agents 返回模型 Agent 目录（rootAgentId / agentId），前端设置页使用。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

function makeSociety() {
  return {
    onUserMessage: () => {},
    runtime: {
      org: {
        listAgents: () => [
          {
            id: 'agent-1',
            roleId: 'role-1',
            status: 'active',
            createdAt: null,
            parentAgentId: null,
          },
        ],
        listRoles: () => [{ id: 'role-1', name: '工程师' }],
        getAgent: (agentId: string) =>
          agentId === 'agent-1'
            ? { id: 'agent-1', roleId: 'role-1', status: 'active' }
            : null,
      },
      agentLoopRegistry: {
        listAgents: () => [
          {
            agentId: 'svc-1',
            name: '模型甲',
            loopId: 'dsh',
            transport: 'dsh-acp',
            serviceId: 'svc-1',
            model: 'provider/model-a',
            provider: null,
            description: '',
            capabilityTags: [],
            enabled: true,
            cli: false,
            backendKey: 'svc-1',
          },
        ],
        getRootAgentId: () => 'svc-1',
      },
      _agentMetaById: new Map(),
    },
  };
}

describe('HTTPServer - 会话智能体列表与设置 Agent 列表', () => {
  let server: InstanceType<typeof HTTPServer>;
  let port: number;

  beforeEach(async () => {
    port = 30000 + Math.floor(Math.random() * 10000);
    server = new HTTPServer({ port });
    server.setSociety(makeSociety() as any);
    await server.start();
  });

  afterEach(async () => {
    if (server && server.isRunning()) {
      await server.stop();
    }
  });

  it('GET /api/agents 返回会话用智能体（每个都有 id 与角色名）', async () => {
    const response = await fetch(`http://localhost:${port}/api/agents`);
    expect(response.status).toBe(200);
    const data = await response.json();

    expect(typeof data.count).toBe('number');
    const ids = data.agents.map((agent: any) => agent.id);
    expect(ids).toContain('root');
    expect(ids).toContain('user');
    expect(ids).toContain('agent-1');
    // 每一项都要有可用的 id 与角色名，否则前端只能显示 unknown-agent · unknown
    for (const agent of data.agents) {
      expect(typeof agent.id).toBe('string');
      expect(agent.id.length).toBeGreaterThan(0);
      expect(typeof agent.roleName).toBe('string');
      expect(agent.roleName.length).toBeGreaterThan(0);
    }
  });

  it('GET /api/config/agents 返回设置用 Agent 目录（agentId + rootAgentId）', async () => {
    const response = await fetch(`http://localhost:${port}/api/config/agents`);
    expect(response.status).toBe(200);
    const data = await response.json();

    expect(data).toHaveProperty('rootAgentId');
    expect(data.rootAgentId).toBe('svc-1');
    expect(Array.isArray(data.agents)).toBe(true);
    expect(data.agents[0].agentId).toBe('svc-1');
    expect(data.agents[0].isRoot).toBe(true);
  });
});
