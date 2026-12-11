import { describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RuntimeLlm } from '../../src/platform/runtime/runtime_llm.ts';
import { AgentBackendFactory } from '../../src/platform/services/llm/backends/backend_factory.ts';
import { AgentHostService } from '../../src/platform/services/agent_host/host_service.ts';
import { JsonRpcError } from '../../src/platform/services/llm/backends/json_rpc_peer.ts';

function createHarness(results, options = {}) {
  const agentLoopId = options.agentLoopId || 'codex';
  const agentLoopServiceId =
    options.agentLoopServiceId || (agentLoopId === 'provider' ? 'api-service' : 'codex-local');
  const records = [];
  const turns = [];
  const sent = [];
  const usage = [];
  const states = new Map([['agent-a', 'idle']]);
  const backend = {
    serviceId: 'codex-local',
    transport: 'codex-app-server',
    conversationMode: 'provider-managed',
    start: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    health: vi.fn(async () => ({
      status: 'ready',
      serviceId: 'codex-local',
      activeSessions: 0,
      activeTurns: 0,
      restartCount: 0,
    })),
    openSession: vi.fn(async () => ({ providerSessionId: 'thread-1' })),
    resumeSession: vi.fn(async () => ({ providerSessionId: 'thread-1' })),
    runTurn: vi.fn(async () => results.shift()),
    steer: vi.fn(async () => {}),
    interrupt: vi.fn(async () => false),
  };
  const revoke = vi.fn();
  const runtime = {
    log: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
    loggerRoot: { logAgentLifecycleEvent: vi.fn() },
    _conversations: new Map(),
    _agents: new Map([
      ['agent-a', { id: 'agent-a', roleName: 'worker', agentLoopId, agentLoopServiceId }],
    ]),
    _agentMetaById: new Map(),
    _agentTaskBriefs: new Map(),
    _taskWorkspaces: new Map([['task-1', '/workspace/task-1']]),
    org: {
      getAgent: vi.fn((agentId) =>
        agentId === 'agent-a'
          ? { id: agentId, roleName: 'worker', agentLoopId, agentLoopServiceId }
          : null
      ),
    },
    agentLoopRegistry: {
      getAdapter: vi.fn((loopId) => {
        if (loopId === 'provider') {
          return {
            id: 'provider',
            execute: async (input) =>
              input.runtimeLlm.handleWithRuntimeManagedProvider(
                input.ctx,
                input.message,
                input.agentId,
                input.serviceId
              ),
          };
        }
        return {
          id: loopId,
          execute: async (input) => {
            const resolvedBackend = await runtime.getAgentBackendForAgent(
              input.agentId,
              input.serviceId
            );
            if (!resolvedBackend) {
              return;
            }
            await input.runtimeLlm.handleWithProviderManagedBackend(
              input.ctx,
              input.message,
              input.agentId,
              resolvedBackend,
              input.workspacePath
            );
          },
        };
      }),
    },
    _state: {
      setAgentComputeStatus: vi.fn((agentId, status) => states.set(agentId, status)),
      getAgentComputeStatus: vi.fn((agentId) => states.get(agentId)),
    },
    _conversationManager: {
      addContextRecords: vi.fn((_agentId, items) => records.push(...items)),
      addConversationTurn: vi.fn((_agentId, turn) => turns.push(turn)),
      persistConversation: vi.fn(async () => {}),
      updateTokenUsage: vi.fn((_agentId, value) => usage.push(value)),
    },
    getAgentBackendForAgent: vi.fn(async () => backend),
    getLlmClientForAgent: vi.fn(() => {
      throw new Error('API client must not be requested');
    }),
    getLlmClientForService: vi.fn(() => null),
    bindAgentBackendContext: vi.fn(() => revoke),
    workspaceManager: { getWorkspacePath: vi.fn(() => '/workspace/task-1') },
  };
  const ctx = {
    agent: { id: 'agent-a' },
    tools: {
      sendMessage: vi.fn((value) => {
        sent.push(value);
        return { messageId: 'sent-1' };
      }),
    },
  };
  // 真实的宿主层：会话槽位、账本、绑定都走生产代码，只有协议后端是假的。
  const hostDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-host-'));
  runtime.dataDir = hostDataDir;
  runtime.agentHostService = new AgentHostService({
    runtime,
    dataDir: hostDataDir,
    logger: runtime.log,
    coalesceMs: 0,
  });
  const llm = new RuntimeLlm(runtime);
  llm.buildSystemPromptForAgent = vi.fn(() => 'system prompt');
  llm.formatMessageForLlm = vi.fn((_ctx, message) => message.payload.text);
  llm.sendErrorNotificationToParent = vi.fn(async () => {});
  return { backend, ctx, llm, records, revoke, runtime, sent, turns, usage };
}

describe('provider-managed RuntimeLlm', () => {
  test('session creation diagnostics survive the backend, host, runtime notification and history', async () => {
    const harness = createHarness([]);
    const error = Object.assign(new JsonRpcError('Internal error', -32603, {
      reason: 'provider session limit', limit: 4, traceId: 'trace-create',
    }), { method: 'session/new', requestId: 7 });
    harness.backend.openSession.mockRejectedValue(error);
    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'failed-create', from: 'root', to: 'agent-a', taskId: 'task-1', payload: { text: 'work' },
    });
    const details = harness.llm.sendErrorNotificationToParent.mock.calls[0][2].errorDetails;
    expect(details).toMatchObject({
      context: { stage: 'open_or_attach', serviceId: 'codex-local', originalMessageId: 'failed-create' },
      cause: { name: 'JsonRpcError', code: -32603, method: 'session/new', requestId: 7,
        data: { reason: 'provider session limit', traceId: 'trace-create' },
        context: { stage: 'creating', providerSessionId: null } },
    });
    expect(harness.turns[0].metadata.errorDetails).toEqual(details);
    await harness.runtime.agentHostService.close();
  });

  test('prompt RPC failure retains original data and request identity', async () => {
    const harness = createHarness([]);
    harness.backend.runTurn.mockRejectedValue(Object.assign(
      new JsonRpcError('Internal error', -32603, { reason: 'upstream unavailable' }),
      { method: 'session/prompt', requestId: 9 }
    ));
    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'failed-prompt', from: 'root', to: 'agent-a', taskId: 'task-1', payload: { text: 'work' },
    });
    const details = harness.llm.sendErrorNotificationToParent.mock.calls[0][2].errorDetails;
    expect(details).toMatchObject({ context: { stage: 'prompt' },
      cause: { code: -32603, method: 'session/prompt', requestId: 9,
        data: { reason: 'upstream unavailable' }, context: { providerSessionId: 'thread-1' } } });
    expect(harness.turns[0].metadata.errorDetails).toEqual(details);
    await harness.runtime.agentHostService.close();
  });

  test('object-valued provider errors retain their code and nested body instead of object Object', async () => {
    const providerError = { status: 429, code: 'rate_limit', error: { message: 'quota exceeded', retryAfter: 60 } };
    const harness = createHarness([{ status: 'failed', content: '', providerSessionId: 'thread-1', metadata: { error: providerError } }]);
    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'quota', from: 'root', to: 'agent-a', taskId: 'task-1', payload: { text: 'work' },
    });
    const notification = harness.llm.sendErrorNotificationToParent.mock.calls[0][2];
    expect(notification.message).not.toContain('[object Object]');
    expect(notification.errorDetails.cause).toMatchObject(providerError);
    await harness.runtime.agentHostService.close();
  });

  test('sends only incremental turn input while persisting the existing runtime projections', async () => {
    const harness = createHarness([
      {
        agentId: 'agent-a',
        serviceId: 'codex-local',
        providerSessionId: 'thread-1',
        turnId: 'turn-1',
        content: 'first reply',
        status: 'completed',
        usage: { inputTokens: 5, outputTokens: 3, totalTokens: 8 },
      },
      {
        agentId: 'agent-a',
        serviceId: 'codex-local',
        providerSessionId: 'thread-1',
        turnId: 'turn-2',
        content: 'second reply',
        status: 'completed',
      },
    ]);

    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'message-1',
      from: 'user',
      to: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'first input' },
    });
    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'message-2',
      from: 'user',
      to: 'agent-a',
      taskId: 'task-1',
      payload: {
        text: 'second input',
        attachments: [
          { type: 'image', path: '/workspace/task-1/diagram.png', mimeType: 'image/png' },
        ],
      },
    });

    expect(harness.backend.runTurn).toHaveBeenCalledTimes(2);
    expect(harness.backend.runTurn.mock.calls[0][0].input).toEqual([
      { type: 'text', text: 'first input' },
    ]);
    expect(harness.backend.runTurn.mock.calls[1][0].input).toEqual([
      { type: 'text', text: 'second input' },
      { type: 'image', path: '/workspace/task-1/diagram.png', mimeType: 'image/png' },
    ]);
    expect(harness.backend.runTurn.mock.calls[1][0]).not.toHaveProperty('messages');
    expect(harness.runtime.getLlmClientForAgent).not.toHaveBeenCalled();
    expect(harness.runtime._conversations.get('agent-a')).toEqual([
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'first input' },
      { role: 'assistant', content: 'first reply' },
      { role: 'user', content: 'second input' },
      { role: 'assistant', content: 'second reply' },
    ]);
    expect(harness.records.map((record) => record.kind)).toEqual([
      'user_input',
      'assistant_reply',
      'user_input',
      'assistant_reply',
    ]);
    expect(harness.turns.map((turn) => turn.outcome)).toEqual(['replied', 'replied']);
    expect(harness.turns[0].metadata).toMatchObject({
      transport: 'codex-app-server',
      providerSessionId: 'thread-1',
      providerTurnId: 'turn-1',
    });
    expect(harness.usage).toEqual([{ promptTokens: 5, completionTokens: 3, totalTokens: 8 }]);
    expect(harness.sent.map((item) => item.payload.text)).toEqual(['first reply', 'second reply']);
    expect(harness.revoke).toHaveBeenCalledTimes(2);
  });

  test('auto-replies to the dispatching agent instead of the user', async () => {
    const harness = createHarness([
      {
        agentId: 'agent-a',
        serviceId: 'codex-local',
        providerSessionId: 'thread-1',
        turnId: 'turn-1',
        content: 'sub-topic delivered',
        status: 'completed',
      },
      {
        agentId: 'agent-a',
        serviceId: 'codex-local',
        providerSessionId: 'thread-1',
        turnId: 'turn-2',
        content: 'reminder handled',
        status: 'completed',
      },
    ]);
    harness.runtime._agents.set('coordinator-1', { id: 'coordinator-1', roleName: 'coordinator' });
    harness.runtime._agentMetaById.set('agent-a', { parentAgentId: 'coordinator-1' });

    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'task-message',
      from: 'coordinator-1',
      to: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'research sub-topic' },
    });
    // 发送者是自己（延迟提醒）时回退到父智能体
    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'self-reminder',
      from: 'agent-a',
      to: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'reminder' },
    });

    expect(harness.sent.map((item) => item.to)).toEqual(['coordinator-1', 'coordinator-1']);
    expect(harness.sent[0]).toMatchObject({
      from: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'sub-topic delivered' },
    });
    expect(harness.llm.resolveAutoReplyTarget('root', { from: 'coordinator-1' })).toBe('user');
    expect(harness.llm.resolveAutoReplyTarget('agent-a', { from: 'user' })).toBe('user');
    expect(harness.llm.resolveAutoReplyTarget('agent-a', { from: 'ghost-agent' })).toBe('coordinator-1');
  });

  test('persists provider failures and does not publish failed output', async () => {
    const harness = createHarness([
      {
        agentId: 'agent-a',
        serviceId: 'codex-local',
        providerSessionId: 'thread-1',
        content: '',
        status: 'failed',
        metadata: { error: 'provider unavailable' },
      },
    ]);

    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'message-failed',
      from: 'user',
      to: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'try this' },
    });

    expect(harness.turns).toHaveLength(1);
    expect(harness.turns[0].outcome).toBe('failed');
    expect(harness.sent).toHaveLength(0);
    expect(harness.llm.sendErrorNotificationToParent).toHaveBeenCalledOnce();
    expect(harness.runtime._state.getAgentComputeStatus('agent-a')).toBe('idle');
  });

  test('leaves the API runtime-managed path intact when no CLI backend is selected', async () => {
    const harness = createHarness([], {
      agentLoopId: 'provider',
      agentLoopServiceId: 'api-service',
    });
    const apiClient = { chat: vi.fn() };
    harness.runtime.getLlmClientForService = vi.fn(() => apiClient);
    harness.runtime._conversationManager.getContextStatus = vi.fn(() => ({
      status: 'ok',
      usedTokens: 0,
      maxTokens: 1000,
      usagePercent: 0,
    }));
    harness.runtime._conversationManager.buildContextStatusPrompt = vi.fn(() => '');
    harness.runtime._getTaskIdForAgent = vi.fn(() => null);
    harness.llm.doLlmProcessing = vi.fn(async () => {});

    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'api-message',
      from: 'user',
      to: 'agent-a',
      payload: { text: 'api input' },
    });

    expect(harness.runtime.getLlmClientForService).toHaveBeenCalledWith('api-service');
    expect(harness.runtime.getAgentBackendForAgent).not.toHaveBeenCalled();
    expect(harness.llm.doLlmProcessing).toHaveBeenCalledOnce();
  });

  test('falls back to the configured API using only Society-projected context after a CLI turn failure', async () => {
    const harness = createHarness([]);
    const failure = new Error('provider process exited');
    harness.backend.runTurn.mockRejectedValueOnce(failure);
    const fallbackClient = { chat: vi.fn() };
    harness.runtime.getAgentBackendFallbackServiceId = vi.fn(() => 'api-fallback');
    harness.runtime.getLlmClientForService = vi.fn(() => fallbackClient);
    harness.llm.doLlmProcessing = vi.fn(async () => {});

    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'message-fallback',
      from: 'user',
      to: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'safe input' },
    });

    expect(harness.turns).toHaveLength(1);
    expect(harness.turns[0]).toMatchObject({
      outcome: 'failed',
      metadata: {
        fallbackInitiated: true,
        fallbackServiceId: 'api-fallback',
        contextBoundary: 'society-persisted-projection-only',
      },
    });
    expect(harness.llm.doLlmProcessing).toHaveBeenCalledWith(
      harness.ctx,
      expect.objectContaining({ id: 'message-fallback' }),
      [{ role: 'system', content: 'system prompt' }],
      'agent-a',
      fallbackClient,
      { pinnedClient: true }
    );
    expect(harness.llm.sendErrorNotificationToParent).not.toHaveBeenCalled();
    expect(harness.records).toEqual([]);
  });

  test('uses the configured API fallback when the CLI backend cannot start', async () => {
    const harness = createHarness([]);
    const fallbackClient = { chat: vi.fn() };
    harness.runtime.getAgentBackendForAgent = vi.fn(async () => {
      throw new Error('spawn ENOENT');
    });
    harness.runtime.getAgentBackendFallbackServiceId = vi.fn(() => 'api-fallback');
    harness.runtime.getLlmClientForService = vi.fn(() => fallbackClient);
    harness.llm.doLlmProcessing = vi.fn(async () => {});

    await harness.llm.handleWithLlm(harness.ctx, {
      id: 'message-start-fallback',
      from: 'user',
      to: 'agent-a',
      taskId: 'task-1',
      payload: { text: 'start safely' },
    });

    expect(harness.turns[0].metadata).toMatchObject({
      reason: 'provider_backend_start_failed',
      fallbackInitiated: true,
      fallbackServiceId: 'api-fallback',
      contextBoundary: 'society-persisted-projection-only',
    });
    expect(harness.llm.doLlmProcessing).toHaveBeenCalledWith(
      harness.ctx,
      expect.objectContaining({ id: 'message-start-fallback' }),
      [{ role: 'system', content: 'system prompt' }],
      'agent-a',
      fallbackClient,
      { pinnedClient: true }
    );
  });
});

describe('AgentBackendFactory lifecycle', () => {
  test('does not cache a backend whose start failed', async () => {
    const first = {
      start: vi.fn(async () => {
        throw new Error('start failed');
      }),
      close: vi.fn(async () => {}),
    };
    const second = { start: vi.fn(async () => {}), close: vi.fn(async () => {}) };
    const createCodex = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const factory = new AgentBackendFactory({
      runtime: { getLlmServiceIdForAgent: () => 'codex-local' },
      serviceRegistry: { getServiceById: () => ({ transport: 'codex-app-server' }) },
      createCodex,
    });

    await expect(factory.getBackendForAgent('agent-a')).rejects.toThrow('start failed');
    expect(first.close).toHaveBeenCalledOnce();
    await expect(factory.getBackendForAgent('agent-a')).resolves.toBe(second);
    expect(createCodex).toHaveBeenCalledTimes(2);
    expect(factory.hasBackendForAgent('agent-a')).toBe(true);
    await factory.close();
  });

  test('waits for an in-flight start and does not re-cache it during close', async () => {
    let finishStart;
    const startGate = new Promise((resolve) => {
      finishStart = resolve;
    });
    const backend = {
      start: vi.fn(() => startGate),
      close: vi.fn(async () => {}),
    };
    const factory = new AgentBackendFactory({
      runtime: { getLlmServiceIdForAgent: () => 'codex-local' },
      serviceRegistry: { getServiceById: () => ({ transport: 'codex-app-server' }) },
      createCodex: () => backend,
    });

    const lookup = factory.getBackendForAgent('agent-a');
    const closing = factory.close();
    finishStart();

    await expect(lookup).rejects.toThrow('closed while backend was starting');
    await closing;
    expect(backend.close).toHaveBeenCalledOnce();
    expect(factory.hasBackendForAgent('agent-a')).toBe(false);
    await expect(factory.getBackendForAgent('agent-a')).rejects.toThrow('is closing');
  });

  test('startService creates a backend and stopService closes it for a later restart', async () => {
    const first = {
      serviceId: 'codex-local',
      start: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      health: vi.fn(async () => ({ status: 'ready', serviceId: 'codex-local' })),
    };
    const second = {
      serviceId: 'codex-local',
      start: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      health: vi.fn(async () => ({ status: 'ready', serviceId: 'codex-local' })),
    };
    const createCodex = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const factory = new AgentBackendFactory({
      runtime: { getLlmServiceIdForAgent: () => 'codex-local' },
      serviceRegistry: { getServiceById: () => ({ transport: 'codex-app-server' }) },
      createCodex,
    });

    const started = await factory.startService('codex-local');
    expect(started).toBe(first);
    expect(await factory.getHealthForService('codex-local')).toMatchObject({ status: 'ready' });

    await factory.stopService('codex-local');
    expect(first.close).toHaveBeenCalledOnce();
    expect(await factory.getHealthForService('codex-local')).toBeNull();

    const restarted = await factory.startService('codex-local');
    expect(restarted).toBe(second);
    expect(createCodex).toHaveBeenCalledTimes(2);
    await factory.close();
  });

  test('startService rejects OpenAI-compatible transports', async () => {
    const factory = new AgentBackendFactory({
      runtime: {},
      serviceRegistry: { getServiceById: () => ({ transport: 'openai-compatible' }) },
    });
    await expect(factory.startService('api-local')).rejects.toThrow('cli_transport_required');
    await factory.close();
  });
});
