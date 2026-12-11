// @ts-nocheck
import { describe, expect, it, vi } from 'vitest';
import { AgentBackendFactory } from '../../src/platform/services/llm/backends/backend_factory.ts';

function makeService(id, transport, extra = {}) {
  return {
    id,
    name: id,
    transport,
    weight: 100,
    executable: '/opt/dsh',
    args: ['--profile', 'acp'],
    ...extra,
  };
}

function createStubBackend(options, created) {
  const backend = {
    serviceId: options.serviceId,
    options,
    started: 0,
    closed: 0,
    sessions: [],
    async start() {
      this.started += 1;
    },
    async health() {
      return { status: 'ready', serviceId: this.serviceId };
    },
    async openSession(input) {
      this.sessions.push(input);
      return { agentId: input.agentId, serviceId: input.serviceId };
    },
    async runTurn() {
      return { agentId: '', serviceId: this.serviceId };
    },
    async interrupt() {
      return false;
    },
    async close() {
      this.closed += 1;
    },
  };
  created.push(backend);
  return backend;
}

/** 每个模型服务都记下自己被谁创建，从而验证「同一提供方只启动一个进程」。 */
function makeHarness(services) {
  const created = [];
  const factory = new AgentBackendFactory({
    runtime: {},
    dataDir: '/tmp/agent-society-factory-test',
    // 用真正依赖 this 的方法实现，确保工厂是按对象调用而不是把方法摘出来调用。
    serviceRegistry: {
      all: services,
      getServiceById(id) {
        return this.all.find((item) => item.id === id) ?? null;
      },
      getServices() {
        return this.all;
      },
    },
    createDsh: (options) => createStubBackend(options, created),
    createGrok: (options) => createStubBackend(options, created),
    createClaude: (options) => createStubBackend(options, created),
    createCodex: (options) => createStubBackend(options, created),
    mcpBridge: { start: vi.fn(async () => {}), stop: vi.fn(async () => {}), registerAgent: () => ({ mcpServer: {}, revoke() {} }) },
    dispatcher: { bindAgent: () => () => {} },
  });
  return { factory, created };
}

describe('AgentBackendFactory provider sharing', () => {
  it('starts one DSH process and routes every model Agent through it', async () => {
    const services = [
      makeService('dsh-pro', 'dsh-acp', { model: '["deepseek-official","DeepSeek-V4-Pro"]' }),
      makeService('dsh-glm', 'dsh-acp', { model: '["zai-coding-cn","GLM-5.3"]' }),
      makeService('grok-1', 'grok-acp'),
    ];
    const { factory, created } = makeHarness(services);

    const pro = await factory.getBackendForService('dsh-pro');
    const glm = await factory.getBackendForService('dsh-glm');

    // 三个 DSH 模型服务共用同一个后端对象，也就是同一个 dsh 进程。
    expect(created).toHaveLength(1);
    expect(pro).toBe(glm);
    // 该进程知道它承载哪些模型服务，模型仍在每个会话上单独确定。
    expect(pro.options.listServiceIds()).toEqual(['dsh-pro', 'dsh-glm']);
    expect(pro.options.ownsService('dsh-glm')).toBe(true);
    expect(pro.options.ownsService('grok-1')).toBe(false);

    await factory.close();
  });

  it('keeps a separate process per provider class', async () => {
    const services = [
      makeService('dsh-pro', 'dsh-acp'),
      makeService('dsh-glm', 'dsh-acp'),
      makeService('grok-1', 'grok-acp'),
    ];
    const { factory, created } = makeHarness(services);

    await factory.getBackendForService('dsh-pro');
    await factory.getBackendForService('dsh-glm');
    await factory.getBackendForService('grok-1');

    // DSH 的两个模型共用一个进程，Grok 是另一个提供方，独立进程。
    expect(created).toHaveLength(2);
    expect(created.map((backend) => backend.serviceId).sort()).toEqual(['dsh-pro', 'grok-1']);

    await factory.close();
  });

  it('binds each agent to its own model service on the shared process', async () => {
    const services = [
      makeService('dsh-pro', 'dsh-acp', { model: '["deepseek-official","DeepSeek-V4-Pro"]' }),
      makeService('dsh-glm', 'dsh-acp', { model: '["zai-coding-cn","GLM-5.3"]' }),
    ];
    const { factory, created } = makeHarness(services);

    const proBackend = await factory.getBackendForAgent('agent-pro', 'dsh-pro');
    const glmBackend = await factory.getBackendForAgent('agent-glm', 'dsh-glm');
    expect(proBackend).toBe(glmBackend);
    expect(factory.getFallbackServiceIdForAgent('agent-glm')).toBeNull();

    await proBackend.openSession({
      agentId: 'agent-glm',
      serviceId: 'dsh-glm',
      model: '["zai-coding-cn","GLM-5.3"]',
      workspacePath: '/tmp',
    });
    // 会话带的是这个 Agent 自己的模型服务与模型。
    expect(created[0].sessions[0]).toMatchObject({
      agentId: 'agent-glm',
      serviceId: 'dsh-glm',
      model: '["zai-coding-cn","GLM-5.3"]',
    });

    await factory.close();
  });
});
