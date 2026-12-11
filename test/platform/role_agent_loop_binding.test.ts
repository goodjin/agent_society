import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { OrgPrimitives } from '../../src/platform/core/org_primitives.ts';
import { AgentLoopRegistry } from '../../src/platform/services/llm/agent_loops/agent_loop_registry.ts';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';
import { ToolExecutor } from '../../src/platform/runtime/tool_executor.ts';
import { Runtime } from '../../src/platform/core/runtime.ts';

const tempDirs: string[] = [];

async function makeRuntimeDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'agent-society-loop-binding-'));
  tempDirs.push(directory);
  return directory;
}

function makeRegistryWith(codexServiceId = 'codex-a') {
  const services = [
    { id: 'provider-a', transport: 'openai-compatible', weight: 100, name: 'Provider A' },
    { id: 'provider-b', transport: 'openai-compatible', weight: 100, name: 'Provider B' },
    { id: 'codex-a', transport: 'codex-app-server', weight: 100, name: 'Codex A' },
    { id: 'codex-b', transport: 'codex-app-server', weight: 100, name: 'Codex B' },
    { id: 'grok-a', transport: 'grok-acp', weight: 100, name: 'Grok' },
    { id: 'dsh-flash', transport: 'dsh-acp', weight: 100, name: 'DSH Flash', model: '["deepseek-official","Deepseek-Flash"]' },
    { id: 'dsh-pro', transport: 'dsh-acp', weight: 100, name: 'DSH Pro', model: '["deepseek-official","DeepSeek-V4-Pro"]' },
  ];
  const serviceRegistry = {
    getServices: () => services,
    getServiceById: (serviceId: string) =>
      services.find((service) => service.id === serviceId) ?? null,
  };
  const agentSettings = { root: null as string | null };
  const registry = new AgentLoopRegistry({
    serviceRegistry,
    getSettings: () => ({
      root: 'codex',
      services: { codex: codexServiceId, grok: 'grok-a', dsh: null },
    }),
    getAgentSettings: () => agentSettings,
  });
  return { registry, serviceRegistry, agentSettings };
}

function makeRegistry(codexServiceId = 'codex-a') {
  return makeRegistryWith(codexServiceId).registry;
}

async function makeOrg() {
  const { registry } = makeRegistryWith();
  const org = new OrgPrimitives({
    runtimeDir: await makeRuntimeDir(),
    resolveAgentLoopBinding: (role) =>
      registry.resolveRoleBinding(role.agentLoopId, role.llmServiceId),
  });
  return { org, registry };
}

async function invokeJsonHandler(
  server: HTTPServer,
  method:
    | '_handleCreateRole'
    | '_handleUpdateRoleAgentLoop'
    | '_handleSaveRootAgentLoop'
    | '_handleSaveRootAgent'
    | '_handleUpdateAgent',
  body: Record<string, unknown>,
  roleId?: string
): Promise<{ status: number; payload: any }> {
  return await new Promise((resolve) => {
    (server as any)._readJsonBody = (_req: unknown, callback: Function) => callback(null, body);
    (server as any)._sendJson = (_res: unknown, status: number, payload: unknown) =>
      resolve({ status, payload });
    if (
      method === '_handleCreateRole'
      || method === '_handleSaveRootAgentLoop'
      || method === '_handleSaveRootAgent'
      || method === '_handleUpdateAgent'
    ) {
      (server as any)[method]({}, {});
    } else {
      (server as any)[method]({}, roleId, {});
    }
  });
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('role Agent Loop binding', () => {
  it('offers the live Agent catalog to the model in the create_role contract', () => {
    const executor = new ToolExecutor({
      scheduledTaskService: null,
      agentLoopRegistry: {
        listAgents: () => [
          {
            agentId: 'dsh-zai-coding-cn-glm-5-3',
            name: 'DSH GLM-5.3',
            provider: 'zai-coding-cn',
            description: '擅长中文编码与长上下文。',
            capabilityTags: ['编码'],
            enabled: true,
          },
        ],
      },
    });
    const createRole = executor
      .getToolDefinitions()
      .find((tool: any) => tool.function.name === 'create_role');

    // 模型要能自己挑 Agent：能力说明写进工具描述，agentId 成为可选参数。
    expect(createRole?.function.description).toContain('dsh-zai-coding-cn-glm-5-3');
    expect(createRole?.function.description).toContain('擅长中文编码与长上下文。');
    expect(createRole?.function.parameters.properties.agentId).toBeTruthy();
    expect(createRole?.function.parameters.properties.agentLoopId.enum).toEqual([
      'provider',
      'codex',
      'grok',
      'claude',
      'dsh',
    ]);
  });

  it('persists the provider resolved by create_role instead of a floating default', async () => {
    const { org, registry } = await makeOrg();
    const executor = new ToolExecutor({
      org,
      agentLoopRegistry: registry,
      modelSelector: null,
      serviceRegistry: { hasServices: () => true },
      _rootTaskRoleByTaskId: new Map(),
      log: {},
    });
    const result = await (executor as any)._executeCreateRole(
      {
        agent: { id: 'root' },
        currentMessage: null,
        tools: {
          findRoleByName: (name: string) => org.findRoleByName(name),
          createRole: (input: any) => org.createRole(input),
        },
      },
      {
        name: 'provider-tool-role',
        rolePrompt: 'use provider',
        agentLoopId: 'provider',
      }
    );

    expect(result).toMatchObject({ agentLoopId: 'provider', llmServiceId: 'provider-a' });
  });

  it('pins the DSH model a role asked for instead of leaving a floating default', async () => {
    const { org, registry } = await makeOrg();
    const executor = new ToolExecutor({
      org,
      agentLoopRegistry: registry,
      modelSelector: null,
      serviceRegistry: { hasServices: () => true },
      _rootTaskRoleByTaskId: new Map(),
      log: {},
    });
    const result = await (executor as any)._executeCreateRole(
      {
        agent: { id: 'root' },
        currentMessage: null,
        tools: {
          findRoleByName: (name: string) => org.findRoleByName(name),
          createRole: (input: any) => org.createRole(input),
        },
      },
      {
        name: 'dsh-tool-role',
        rolePrompt: 'use the pro DSH model',
        agentLoopId: 'dsh',
        llmServiceId: 'dsh-pro',
      }
    );

    // 角色和随后创建的智能体都必须锁定同一个 DSH 模型，不会退回其他模型。
    expect(result).toMatchObject({ agentLoopId: 'dsh', llmServiceId: 'dsh-pro' });
    const agent = await org.createAgent({ roleId: result.id, parentAgentId: 'root' });
    expect(org.getAgent(agent.id)).toMatchObject({
      agentLoopId: 'dsh',
      agentLoopServiceId: 'dsh-pro',
    });
  });

  it('snapshots the role binding when an agent is created', async () => {
    const { org } = await makeOrg();
    const role = await org.createRole({
      name: 'developer',
      rolePrompt: 'build',
      agentLoopId: 'provider',
      llmServiceId: 'provider-a',
    });

    const first = await org.createAgent({ roleId: role.id, parentAgentId: 'root' });
    await org.updateRole(role.id, { agentLoopId: 'codex', llmServiceId: null });
    const second = await org.createAgent({ roleId: role.id, parentAgentId: 'root' });

    expect(first).toMatchObject({ agentLoopId: 'provider', agentLoopServiceId: 'provider-a' });
    expect(org.getAgent(first.id)).toMatchObject({
      agentLoopId: 'provider',
      agentLoopServiceId: 'provider-a',
    });
    expect(second).toMatchObject({ agentLoopId: 'codex', agentLoopServiceId: 'codex-a' });
  });

  it('persists explicit snapshots and restores them without consulting the changed role', async () => {
    const { org, registry } = await makeOrg();
    const role = await org.createRole({
      name: 'researcher',
      rolePrompt: 'research',
      agentLoopId: 'provider',
      llmServiceId: 'provider-a',
    });
    const agent = await org.createAgent({ roleId: role.id, parentAgentId: 'root' });
    await org.updateRole(role.id, { llmServiceId: 'provider-b' });

    const restored = new OrgPrimitives({
      runtimeDir: (org as any).runtimeDir,
      resolveAgentLoopBinding: (loadedRole) =>
        registry.resolveRoleBinding(loadedRole.agentLoopId, loadedRole.llmServiceId),
    });
    await restored.loadIfExists();

    expect(restored.getRole(role.id)?.llmServiceId).toBe('provider-b');
    expect(restored.getAgent(agent.id)).toMatchObject({
      agentLoopId: 'provider',
      agentLoopServiceId: 'provider-a',
    });
  });

  it('migrates legacy CLI roles and agents after service transports are known', async () => {
    const runtimeDir = await makeRuntimeDir();
    await writeFile(
      path.join(runtimeDir, 'org.json'),
      JSON.stringify({
        roles: [
          {
            id: 'legacy-role',
            name: 'legacy',
            rolePrompt: 'legacy prompt',
            createdBy: 'root',
            createdAt: '2026-01-01T00:00:00.000+08:00',
            status: 'active',
            llmServiceId: 'codex-a',
            toolGroups: null,
          },
        ],
        agents: [
          {
            id: 'legacy-agent',
            roleId: 'legacy-role',
            parentAgentId: 'root',
            createdAt: '2026-01-01T00:00:00.000+08:00',
            lastActiveAt: '2026-01-01T00:00:00.000+08:00',
            status: 'active',
          },
        ],
        terminations: [],
        contactRegistries: {},
      }),
      'utf8'
    );

    const registry = makeRegistry('codex-b');
    const org = new OrgPrimitives({ runtimeDir });
    await org.loadIfExists();
    const result = await org.migrateAgentLoopBindings({
      inferLoopIdForService: (serviceId) => registry.inferLoopIdForService(serviceId),
      resolveRoleBinding: (loopId, providerId) => registry.resolveRoleBinding(loopId, providerId),
    });

    expect(result).toEqual({ migratedRoles: 1, migratedAgents: 1 });
    expect(org.getRole('legacy-role')).toMatchObject({ agentLoopId: 'codex', llmServiceId: null });
    expect(org.getAgent('legacy-agent')).toMatchObject({
      agentLoopId: 'codex',
      agentLoopServiceId: 'codex-a',
    });
    const persisted = JSON.parse(await readFile(path.join(runtimeDir, 'org.json'), 'utf8'));
    expect(persisted.agents[0].agentLoopServiceId).toBe('codex-a');
  });

  it('enforces loop selection at the HTTP role boundary and exposes no agent mutation', async () => {
    const { org, registry } = await makeOrg();
    const server = new HTTPServer({ society: { runtime: { org, agentLoopRegistry: registry } } });

    const missingLoop = await invokeJsonHandler(server, '_handleCreateRole', {
      name: 'invalid',
      rolePrompt: 'missing loop',
      llmServiceId: 'provider-a',
    });
    expect(missingLoop).toMatchObject({ status: 400, payload: { error: 'invalid_agent_loop' } });

    const created = await invokeJsonHandler(server, '_handleCreateRole', {
      name: 'valid',
      rolePrompt: 'valid role',
      agentLoopId: 'provider',
      llmServiceId: 'provider-a',
      createdBy: 'spoofed-agent',
    });
    expect(created.status).toBe(201);
    expect(created.payload.role.createdBy).toBe('root');
    const originalAgent = await org.createAgent({
      roleId: created.payload.role.id,
      parentAgentId: 'root',
    });
    const updated = await invokeJsonHandler(
      server,
      '_handleUpdateRoleAgentLoop',
      { agentLoopId: 'grok' },
      created.payload.role.id
    );

    expect(updated).toMatchObject({ status: 200, payload: { role: { agentLoopId: 'grok' } } });
    expect(org.getAgent(originalAgent.id)).toMatchObject({
      agentLoopId: 'provider',
      agentLoopServiceId: 'provider-a',
    });
    expect((server as any)._handleUpdateAgentLoop).toBeUndefined();
  });


  it('lists every Agent, splits DSH per model and marks the current root', async () => {
    const { registry } = makeRegistryWith();
    const server = new HTTPServer({ society: { runtime: { org: null, agentLoopRegistry: registry } } });
    const listed = await new Promise((resolve) => {
      (server as any)._sendJson = (_res: unknown, _status: number, payload: unknown) =>
        resolve(payload);
      (server as any)._handleGetConfigAgents({});
    });

    // 每个服务即一个 Agent，DSH 的两个模型是两项。
    expect((listed as any).agents.map((agent: any) => agent.agentId)).toEqual([
      'provider-a',
      'provider-b',
      'codex-a',
      'codex-b',
      'grok-a',
      'dsh-flash',
      'dsh-pro',
    ]);
    const dshAgents = (listed as any).agents.filter((agent: any) => agent.loopId === 'dsh');
    expect(dshAgents).toHaveLength(2);
    expect(dshAgents.every((agent: any) => agent.enabled && agent.cli)).toBe(true);
    expect((listed as any).rootAgentId).toBe('codex-a');
    expect((listed as any).agents.filter((agent: any) => agent.isRoot)).toHaveLength(1);
    // 设置页的 Agent 清单不能和会话页的智能体列表共用一个处理方法
    expect((server as any)._handleGetConfigAgents).not.toBe((server as any)._handleGetAgents);
  });


  it('updates only the requested Agent fields and keeps the rest of the record', async () => {
    const { serviceRegistry } = makeRegistryWith();
    const service = {
      ...serviceRegistry.getServiceById('dsh-pro'),
      name: 'DSH Pro',
      description: '更强推理。',
      capabilityTags: ['推理'],
      weight: 100,
    };
    const registryWithService = new AgentLoopRegistry({
      serviceRegistry: { ...serviceRegistry, getServiceById: (id: string) => (id === 'dsh-pro' ? service : null) },
      getSettings: () => ({ root: 'dsh', services: { dsh: 'dsh-pro' } }),
    });
    const updates: any[] = [];
    const server = new HTTPServer({
      society: { runtime: { org: null, agentLoopRegistry: registryWithService } },
    });
    (server as any)._configService = {
      updateService: async (_id: string, next: any) => {
        updates.push(next);
        return next;
      },
    };
    (server as any).society.runtime.serviceRegistry = {
      getServiceById: (id: string) => (id === 'dsh-pro' ? service : null),
      reloadServices: async () => {},
    };

    const result = await invokeJsonHandler(server, '_handleUpdateAgent', {
      agentId: 'dsh-pro',
      description: '更强的编程智能体与复杂推理。',
    });

    expect(result.status).toBe(200);
    // 只改能力说明，模型名、启动参数等原样带回，不会被清空。
    expect(updates[0]).toMatchObject({
      name: 'DSH Pro',
      model: '["deepseek-official","DeepSeek-V4-Pro"]',
      description: '更强的编程智能体与复杂推理。',
      weight: 100,
    });
  });

  it('saves the root Agent and refuses a disabled or unknown one', async () => {
    const { registry, agentSettings } = makeRegistryWith();
    const server = new HTTPServer({
      society: {
        runtime: {
          org: null,
          agentLoopRegistry: registry,
          config: { agents: agentSettings },
        },
      },
    });
    (server as any)._configService = {
      saveAgents: async (next: any) => {
        agentSettings.root = next.root;
        return next;
      },
    };

    const saved = await invokeJsonHandler(server, '_handleSaveRootAgent', { agentId: 'dsh-pro' });
    expect(saved).toMatchObject({
      status: 200,
      payload: { binding: { agentLoopId: 'dsh', serviceId: 'dsh-pro' } },
    });
    expect(agentSettings.root).toBe('dsh-pro');
    expect(registry.getRootLoopId()).toBe('dsh');
    expect(registry.resolveRootBinding().serviceId).toBe('dsh-pro');

    const unknown = await invokeJsonHandler(server, '_handleSaveRootAgent', { agentId: 'nope' });
    expect(unknown).toMatchObject({ status: 400, payload: { error: 'agent_unavailable' } });
  });


  it('refuses to disable the Agent that Root is currently using', async () => {
    const { registry, agentSettings, serviceRegistry } = makeRegistryWith();
    agentSettings.root = 'dsh-pro';
    const server = new HTTPServer({
      society: {
        runtime: {
          org: null,
          agentLoopRegistry: registry,
          config: { agents: agentSettings },
          serviceRegistry: { ...serviceRegistry, reloadServices: async () => {} },
        },
      },
    });
    (server as any)._configService = {
      updateService: async () => {
        throw new Error('不应该到这里');
      },
    };

    const blocked = await invokeJsonHandler(server, '_handleUpdateAgent', {
      agentId: 'dsh-pro',
      enabled: false,
    });
    expect(blocked).toMatchObject({ status: 400, payload: { error: 'root_agent_in_use' } });
  });

  it('creates a role from an Agent id and keeps that Agent on the agent snapshot', async () => {
    const { org, registry } = await makeOrg();
    const server = new HTTPServer({ society: { runtime: { org, agentLoopRegistry: registry } } });

    const created = await invokeJsonHandler(server, '_handleCreateRole', {
      name: 'researcher',
      rolePrompt: 'research with the pro DSH model',
      agentId: 'dsh-pro',
    });
    expect(created.status).toBe(201);
    expect(created.payload.role).toMatchObject({
      agentId: 'dsh-pro',
      agentLoopId: 'dsh',
      llmServiceId: 'dsh-pro',
    });

    const agent = await org.createAgent({
      roleId: created.payload.role.id,
      parentAgentId: 'root',
    });
    expect(org.getAgent(agent.id)).toMatchObject({
      agentLoopId: 'dsh',
      agentLoopServiceId: 'dsh-pro',
    });

    // 换成另一个 DSH 模型：角色改绑，已有智能体快照不动。
    const updated = await invokeJsonHandler(
      server,
      '_handleUpdateRoleAgentLoop',
      { agentId: 'dsh-flash' },
      created.payload.role.id
    );
    expect(updated).toMatchObject({ status: 200, payload: { role: { agentId: 'dsh-flash' } } });
    expect(org.getAgent(agent.id)).toMatchObject({ agentLoopServiceId: 'dsh-pro' });
  });

  it('rejects a role that asks for an Agent which is disabled', async () => {
    const { org, registry } = await makeOrg();
    const server = new HTTPServer({ society: { runtime: { org, agentLoopRegistry: registry } } });
    (registry.serviceRegistry as any).getServices = () => [
      { id: 'dsh-off', transport: 'dsh-acp', weight: 0, name: 'DSH off' },
    ];
    (registry.serviceRegistry as any).getServiceById = () => null;

    const created = await invokeJsonHandler(server, '_handleCreateRole', {
      name: 'off-role',
      rolePrompt: 'use a disabled agent',
      agentId: 'dsh-off',
    });
    expect(created).toMatchObject({ status: 400, payload: { error: 'agent_unavailable' } });
  });

  it('binds one DSH model per role so each DSH model acts as its own Agent', async () => {
    const { org, registry } = await makeOrg();
    const server = new HTTPServer({ society: { runtime: { org, agentLoopRegistry: registry } } });

    const created = await invokeJsonHandler(server, '_handleCreateRole', {
      name: 'dsh-writer',
      rolePrompt: 'write with the fast DSH model',
      agentLoopId: 'dsh',
      llmServiceId: 'dsh-flash',
    });

    expect(created.status).toBe(201);
    expect(created.payload.role).toMatchObject({
      agentLoopId: 'dsh',
      llmServiceId: 'dsh-flash',
    });
    const agent = await org.createAgent({
      roleId: created.payload.role.id,
      parentAgentId: 'root',
    });
    expect(org.getAgent(agent.id)).toMatchObject({
      agentLoopId: 'dsh',
      agentLoopServiceId: 'dsh-flash',
    });

    const rejected = await invokeJsonHandler(server, '_handleCreateRole', {
      name: 'dsh-mismatch',
      rolePrompt: 'provider model under dsh loop',
      agentLoopId: 'dsh',
      llmServiceId: 'provider-a',
    });
    expect(rejected).toMatchObject({
      status: 400,
      payload: { error: 'invalid_agent_loop_binding' },
    });
  });

  it('saves the selected DSH model together with the Root loop', async () => {
    const { org, registry } = await makeOrg();
    const runtime = {
      org,
      agentLoopRegistry: registry,
      config: {
        agentLoops: {
          root: 'codex',
          services: { codex: 'codex-a', grok: 'grok-a', dsh: null },
        },
      },
    };
    const saveAgentLoops = vi.fn(async (settings) => settings);
    const server = new HTTPServer({ society: { runtime }, configService: { saveAgentLoops } });

    const saved = await invokeJsonHandler(server, '_handleSaveRootAgentLoop', {
      agentLoopId: 'dsh',
      serviceId: 'dsh-pro',
    });

    expect(saved).toMatchObject({
      status: 200,
      payload: {
        agentLoops: { root: 'dsh', services: { dsh: 'dsh-pro' } },
        binding: { agentLoopId: 'dsh', serviceId: 'dsh-pro' },
      },
    });
    expect(saveAgentLoops).toHaveBeenCalledOnce();
  });

  it('allows Root to save only an available Codex or Grok loop', async () => {    const { org, registry } = await makeOrg();
    const runtime = {
      org,
      agentLoopRegistry: registry,
      config: { agentLoops: { root: 'codex', services: { codex: 'codex-a', grok: 'grok-a' } } },
    };
    const saveAgentLoops = vi.fn(async (settings) => settings);
    const server = new HTTPServer({
      society: { runtime },
      configService: { saveAgentLoops },
    });

    const invalid = await invokeJsonHandler(server, '_handleSaveRootAgentLoop', {
      agentLoopId: 'provider',
    });
    expect(invalid).toMatchObject({ status: 400, payload: { error: 'invalid_agent_loop' } });

    const saved = await invokeJsonHandler(server, '_handleSaveRootAgentLoop', {
      agentLoopId: 'grok',
    });
    expect(saved).toMatchObject({
      status: 200,
      payload: { agentLoops: { root: 'grok' }, binding: { serviceId: 'grok-a' } },
    });
    expect(runtime.config.agentLoops.root).toBe('grok');
    expect(saveAgentLoops).toHaveBeenCalledOnce();
  });

  it('routes provider execution by the immutable agent snapshot', async () => {
    const selected: string[] = [];
    const runtime = Object.create(Runtime.prototype) as any;
    runtime.org = {
      getAgent: () => ({ agentLoopId: 'provider', agentLoopServiceId: 'provider-a' }),
      getRole: () => ({ agentLoopId: 'provider', llmServiceId: 'provider-b' }),
    };
    runtime.serviceRegistry = {
      getServiceById: (serviceId: string) => ({ id: serviceId, transport: 'openai-compatible' }),
    };
    runtime.getLlmClientForService = (serviceId: string) => ({ serviceId });
    runtime.modelSelector = {
      selectService: async () => {
        selected.push('called');
        return { serviceId: 'provider-b' };
      },
    };

    await expect(runtime.getLlmClientForAgent('agent-a')).resolves.toEqual({
      serviceId: 'provider-a',
    });
    expect(runtime.getLlmServiceIdForAgent('agent-a')).toBe('provider-a');
    expect(selected).toEqual([]);
  });
});
