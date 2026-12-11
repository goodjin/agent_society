import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RuntimeLlm } from '../../src/platform/runtime/runtime_llm.ts';
import { ProviderAgentLoop } from '../../src/platform/services/llm/agent_loops/provider_agent_loop.ts';
import { BackendAgentLoop } from '../../src/platform/services/llm/agent_loops/backend_agent_loop.ts';

function makeDispatchHarness() {
  const executions: Record<string, ReturnType<typeof vi.fn>> = {
    provider: vi.fn(async () => undefined),
    codex: vi.fn(async () => undefined),
    grok: vi.fn(async () => undefined),
  };
  const runtime = {
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    contextBudget: {},
    taskStateManager: { touchTask: vi.fn() },
    workspaceManager: {
      getWorkspacePath: (taskId: string) => `/tmp/workspaces/${taskId}`,
    },
    _taskWorkspaces: new Map(),
    _getTaskIdForAgent: () => null,
    org: {
      getAgent: (agentId: string) =>
        agentId === 'agent-provider'
          ? {
              id: agentId,
              agentLoopId: 'provider',
              agentLoopServiceId: 'provider-a',
            }
          : null,
    },
    agentLoopRegistry: {
      resolveRootBinding: () => ({ agentLoopId: 'codex', serviceId: 'codex-a' }),
      getAdapter: (loopId: string) => ({ id: loopId, execute: executions[loopId] }),
    },
  };
  return { runtime, executions };
}

describe('Agent Loop runtime dispatch', () => {
  it('routes Root exclusively through its independent Codex/Grok binding', async () => {
    const { runtime, executions } = makeDispatchHarness();
    const runtimeLlm = new RuntimeLlm(runtime);

    await runtimeLlm.handleWithLlm(
      { agent: { id: 'root' } },
      { taskId: 'task-root', from: 'user', payload: { text: 'run' } }
    );

    expect(executions.codex).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'root',
        serviceId: 'codex-a',
        workspacePath: path.resolve('/tmp/workspaces/task-root'),
      })
    );
    expect(executions.provider).not.toHaveBeenCalled();
  });

  it('routes ordinary agents only by their immutable snapshot', async () => {
    const { runtime, executions } = makeDispatchHarness();
    const runtimeLlm = new RuntimeLlm(runtime);
    const ctx = { agent: { id: 'agent-provider' } } as any;
    const message = { taskId: 'task-a', from: 'root', payload: { text: 'work' } };

    await runtimeLlm.handleWithLlm(ctx, message);

    expect(ctx.currentMessage).toBe(message);
    expect(executions.provider).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-provider',
        serviceId: 'provider-a',
        workspacePath: path.resolve('/tmp/workspaces/task-a'),
      })
    );
    expect(executions.codex).not.toHaveBeenCalled();
  });

  it('fails closed when an ordinary agent has no persisted binding', async () => {
    const { runtime } = makeDispatchHarness();
    const runtimeLlm = new RuntimeLlm(runtime);

    await expect(
      runtimeLlm.handleWithLlm(
        { agent: { id: 'missing-agent' } },
        { taskId: 'task-a', payload: { text: 'work' } }
      )
    ).rejects.toThrow('agent_loop_binding_missing');
  });

  it('adapts Provider and backend loops behind one execute contract', async () => {
    const providerHandler = vi.fn(async () => undefined);
    const provider = new ProviderAgentLoop();
    await provider.execute({
      runtimeLlm: { handleWithRuntimeManagedProvider: providerHandler },
      ctx: { agent: { id: 'agent-a' } },
      message: { payload: { text: 'hello' } },
      agentId: 'agent-a',
      serviceId: 'provider-a',
      workspacePath: '/tmp/workspace-a',
    });
    expect(providerHandler).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'agent-a',
      'provider-a'
    );

    const backend = { serviceId: 'codex-a' };
    const backendHandler = vi.fn(async () => undefined);
    const interrupt = vi.fn(async () => true);
    const getBackendForAgent = vi.fn(async () => backend);
    const codex = new BackendAgentLoop({
      id: 'codex',
      getBackendForAgent,
      interruptBackend: interrupt,
    });
    await codex.execute({
      runtimeLlm: { handleWithProviderManagedBackend: backendHandler },
      ctx: { agent: { id: 'agent-b' } },
      message: { payload: { text: 'hello' } },
      agentId: 'agent-b',
      serviceId: 'codex-a',
      workspacePath: '/tmp/workspace-b',
    });
    expect(backendHandler).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'agent-b',
      backend,
      '/tmp/workspace-b'
    );
    expect(getBackendForAgent).toHaveBeenCalledWith('agent-b', 'codex-a');
    await expect(codex.interrupt('agent-b')).resolves.toBe(true);
    expect(interrupt).toHaveBeenCalledWith('agent-b');
  });

  it('pins Provider execution to the snapshot service client', async () => {
    const client = { id: 'provider-a' };
    const runtime = {
      log: { error: vi.fn(), info: vi.fn() },
      contextBudget: {},
      getLlmClientForService: vi.fn(() => client),
      _conversationManager: { getContextStatus: () => ({ status: 'ok', maxTokens: 1000 }) },
      _conversations: new Map(),
      _rootContextBuilder: null,
    };
    const runtimeLlm = new RuntimeLlm(runtime);
    vi.spyOn(runtimeLlm, 'buildSystemPromptForAgent').mockReturnValue('system');
    vi.spyOn(runtimeLlm, 'ensureConversation').mockReturnValue([]);
    const processTurn = vi.spyOn(runtimeLlm, 'doLlmProcessing').mockResolvedValue(undefined);

    await runtimeLlm.handleWithRuntimeManagedProvider(
      { agent: { id: 'agent-a' } },
      { payload: { text: 'hello' } },
      'agent-a',
      'provider-a'
    );

    expect(processTurn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.any(Array),
      'agent-a',
      client,
      { pinnedClient: true }
    );
  });
});
