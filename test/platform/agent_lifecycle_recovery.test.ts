import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Agent } from '../../src/agents/agent.ts';
import { MessageBus } from '../../src/platform/core/message_bus.ts';
import { AgentManager } from '../../src/platform/runtime/agent_manager.ts';
import { RuntimeMessaging } from '../../src/platform/runtime/runtime_messaging.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function createTempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'agent-lifecycle-'));
  tempDirs.push(dir);
  return dir;
}

function createRuntimeHarness(options: { persistencePath?: string } = {}) {
  const roles = new Map([
    ['engineer', { id: 'engineer', name: 'Engineer', rolePrompt: 'Build things' }],
  ]);
  const orgAgents = new Map<string, Record<string, unknown>>();
  const computeStatuses = new Map<string, string>();
  const processed: unknown[] = [];
  const bus = new MessageBus();

  const runtime: any = {
    config: {
      agent: {
        lifecycle: {
          persistenceEnabled: true,
          persistencePath: options.persistencePath,
          idleTimeout: 1000,
        },
      },
    },
    idleWarningMs: 1000,
    _agents: new Map<string, Agent>(),
    _agentMetaById: new Map<string, Record<string, unknown>>(),
    _agentLastActivityTime: new Map<string, number>(),
    maxSteps: 20,
    _conversations: new Map<string, unknown[]>(),
    _activeProcessingAgents: new Set<string>(),
    _behaviorRegistry: new Map([
      [
        'Engineer',
        () => async (_ctx: unknown, msg: unknown) => {
          processed.push(msg);
        },
      ],
    ]),
    _buildAgentContext: () => ({}),
    _handleWithLlm: async () => {},
    _updateAgentActivity: (agentId: string) => {
      runtime._agentLastActivityTime.set(agentId, Date.now());
    },
    _sendErrorNotificationToParent: async () => {},
    log: {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    },
    loggerRoot: { logAgentLifecycleEvent: () => {} },
    _state: {
      getAgentComputeStatus: (agentId: string) => computeStatuses.get(agentId) ?? 'idle',
      setAgentComputeStatus: (agentId: string, status: string) => {
        computeStatuses.set(agentId, status);
      },
      isAgentActivelyProcessing: (agentId: string) => runtime._activeProcessingAgents.has(agentId),
    },
    getAgentComputeStatus: (agentId: string) => computeStatuses.get(agentId) ?? 'idle',
    org: {
      getAgent: (agentId: string) => orgAgents.get(agentId) ?? null,
      getRole: (roleId: string) => roles.get(roleId) ?? null,
      listAgents: () => Array.from(orgAgents.values()),
      persist: async () => {},
    },
    bus,
  };

  runtime._agentManager = new AgentManager(runtime);

  function addAgent({
    id = 'agent-1',
    loaded = true,
    status = 'active',
    roleId = 'engineer',
    taskId = 'task-1',
    parentAgentId = 'root',
    agentName = 'Ada',
    lastActivity = Date.now() - 5000,
  } = {}) {
    const meta = {
      id,
      roleId,
      parentAgentId,
      taskId,
      agentName,
      status,
      createdAt: '2026-07-04T00:00:00.000Z',
      lastActiveAt: '2026-07-04T00:00:00.000Z',
    };
    orgAgents.set(id, meta);
    runtime._agentMetaById.set(id, {
      id,
      roleId,
      parentAgentId,
      taskId,
      agentName,
    });
    runtime._agentLastActivityTime.set(id, lastActivity);
    if (loaded) {
      runtime._agents.set(
        id,
        new Agent({
          id,
          roleId,
          roleName: 'Engineer',
          rolePrompt: 'Build things',
          agentName,
          behavior: async (_ctx: unknown, msg: unknown) => {
            processed.push(msg);
          },
        })
      );
    }
    return meta;
  }

  return {
    runtime,
    manager: runtime._agentManager as AgentManager,
    messaging: new RuntimeMessaging(runtime),
    bus,
    processed,
    roles,
    orgAgents,
    computeStatuses,
    addAgent,
  };
}

describe('M2-001 agent lifecycle recovery', () => {
  test('status view separates lifecycle, compute and loaded state for unloaded agents', () => {
    const { manager, addAgent } = createRuntimeHarness();
    addAgent({ loaded: false });

    expect(manager.getAgentStatus('agent-1')).toMatchObject({
      id: 'agent-1',
      roleId: 'engineer',
      lifecycleStatus: 'active',
      computeStatus: 'idle',
      loaded: false,
      recoverable: true,
      recoveryStatus: 'state_missing',
      taskId: 'task-1',
      parentAgentId: 'root',
      agentName: 'Ada',
    });
  });

  test('unloads only idle non-system agents without pending work', async () => {
    const dir = await createTempDir();
    const { runtime, manager, addAgent, computeStatuses, bus } = createRuntimeHarness({
      persistencePath: dir,
    });

    addAgent({ id: 'idle-agent', loaded: true, lastActivity: Date.now() - 10_000 });
    addAgent({ id: 'queued-agent', loaded: true, lastActivity: Date.now() - 10_000 });
    addAgent({
      id: 'paused-agent',
      loaded: true,
      status: 'paused',
      lastActivity: Date.now() - 10_000,
    });
    addAgent({ id: 'llm-agent', loaded: true, lastActivity: Date.now() - 10_000 });
    runtime._agents.set(
      'root',
      new Agent({
        id: 'root',
        roleId: 'root',
        roleName: 'Root',
        rolePrompt: '',
        behavior: async () => {},
      })
    );
    runtime._agentLastActivityTime.set('root', Date.now() - 10_000);

    bus.send({ to: 'queued-agent', from: 'user', payload: 'keep queued' });
    computeStatuses.set('paused-agent', 'paused');
    computeStatuses.set('llm-agent', 'waiting_llm');

    const result = await manager.unloadIdleAgents({ idleMs: 1000 });

    expect(result.unloaded).toEqual(['idle-agent']);
    expect(runtime._agents.has('idle-agent')).toBe(false);
    expect(runtime._agents.has('queued-agent')).toBe(true);
    expect(runtime._agents.has('paused-agent')).toBe(true);
    expect(runtime._agents.has('llm-agent')).toBe(true);
    expect(runtime._agents.has('root')).toBe(true);
    expect(manager.getAgentStatus('idle-agent')).toMatchObject({
      loaded: false,
      recoverable: true,
    });
  });

  test('getAgentOrLoad restores unloaded agents with task, parent and name metadata', async () => {
    const { runtime, manager, addAgent } = createRuntimeHarness();
    addAgent({ loaded: false, taskId: 'task-42', parentAgentId: 'parent-1', agentName: 'Grace' });

    const agent = await manager.getAgentOrLoad('agent-1');

    expect(agent).toMatchObject({
      id: 'agent-1',
      roleId: 'engineer',
      roleName: 'Engineer',
      agentName: 'Grace',
    });
    expect(runtime._agentMetaById.get('agent-1')).toMatchObject({
      taskId: 'task-42',
      parentAgentId: 'parent-1',
      agentName: 'Grace',
    });
    expect(manager.getAgentStatus('agent-1')).toMatchObject({
      loaded: true,
      recoveryStatus: 'loaded',
      taskId: 'task-42',
    });
  });

  test('queued message triggers on-demand load before processing', async () => {
    const { runtime, messaging, bus, processed, addAgent } = createRuntimeHarness();
    addAgent({ loaded: false, taskId: 'task-msg', agentName: 'Lin' });
    bus.send({ to: 'agent-1', from: 'user', taskId: 'task-msg', payload: 'resume work' });

    const scheduled = await messaging._scheduleMessageProcessing(10);
    for (let i = 0; i < 20 && runtime._activeProcessingAgents.size > 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }

    expect(scheduled).toBe(true);
    expect(runtime._agents.has('agent-1')).toBe(true);
    expect(processed).toHaveLength(1);
    expect(bus.getQueueDepth('agent-1')).toBe(0);
  });

  test('terminated, missing role and corrupt state are explicit unrecoverable states', async () => {
    const dir = await createTempDir();
    const { manager, roles, addAgent } = createRuntimeHarness({ persistencePath: dir });

    addAgent({ id: 'terminated-agent', loaded: false, status: 'terminated' });
    addAgent({ id: 'missing-role-agent', loaded: false, roleId: 'missing-role' });
    addAgent({ id: 'corrupt-agent', loaded: false });
    roles.delete('missing-role');
    await writeFile(path.join(dir, 'corrupt-agent.json'), '{ broken json', 'utf8');

    expect(manager.getAgentStatus('terminated-agent')).toMatchObject({
      lifecycleStatus: 'terminated',
      recoverable: false,
      recoveryStatus: 'terminated',
    });
    expect(manager.getAgentStatus('missing-role-agent')).toMatchObject({
      recoverable: false,
      recoveryStatus: 'role_missing',
    });
    expect(manager.getAgentStatus('corrupt-agent')).toMatchObject({
      recoverable: false,
      recoveryStatus: 'state_corrupt',
    });
    expect(await manager.getAgentOrLoad('terminated-agent')).toBeNull();
    expect(await manager.getAgentOrLoad('missing-role-agent')).toBeNull();
    expect(await manager.getAgentOrLoad('corrupt-agent')).toBeNull();
  });

  test('unrecoverable queued messages are blocked instead of looping forever', async () => {
    const { runtime, messaging, bus, processed, addAgent } = createRuntimeHarness();
    addAgent({ id: 'terminated-agent', loaded: false, status: 'terminated' });
    bus.send({
      to: 'terminated-agent',
      from: 'user',
      taskId: 'task-dead',
      payload: 'SECRET_PAYLOAD_SHOULD_NOT_BE_RECORDED',
    });

    await Promise.race([
      messaging.run(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('run timed out')), 250)),
    ]);

    expect(processed).toHaveLength(0);
    expect(bus.getQueueDepth('terminated-agent')).toBe(0);
    expect(bus.hasPending()).toBe(false);
    expect(runtime._blockedMessageDeliveries.get('terminated-agent')).toMatchObject({
      agentId: 'terminated-agent',
      reason: 'not_recoverable',
      recoveryStatus: 'terminated',
      blockedCount: 1,
      messages: [
        {
          from: 'user',
          taskId: 'task-dead',
          payloadType: 'string',
        },
      ],
    });
    expect(JSON.stringify(runtime._blockedMessageDeliveries.get('terminated-agent'))).not.toContain(
      'SECRET_PAYLOAD_SHOULD_NOT_BE_RECORDED'
    );
  });
});
