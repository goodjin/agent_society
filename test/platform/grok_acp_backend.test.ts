// @ts-nocheck
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CliSessionStore,
  GrokAcpBackend,
  ProviderProcessSupervisor,
  JsonRpcError,
} from '../../src/platform/services/llm/backends/index.ts';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

class FakeGrokChild extends EventEmitter {
  constructor(pid, options = {}) {
    super();
    this.pid = pid;
    this.stdin = new PassThrough();
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.exitCode = null;
    this.killed = false;
    this.options = options;
    this.requests = [];
    this.sessionCounter = 0;
    this.pendingPrompts = new Map();
    this.buffer = '';
    this.stdin.on('data', (chunk) => this.consume(chunk.toString('utf8')));
  }

  consume(chunk) {
    this.buffer += chunk;
    while (this.buffer.includes('\n')) {
      const index = this.buffer.indexOf('\n');
      const line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (line.trim()) this.handle(JSON.parse(line));
    }
  }

  handle(message) {
    this.requests.push(message);
    if (message.method === 'initialize') {
      this.reply(message.id, {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: this.options.noResume ? {} : { resume: {} },
        },
        authMethods: this.options.noCachedToken
          ? [{ id: 'grok.com' }]
          : [{ id: 'cached_token' }, { id: 'grok.com' }],
        _meta: { agentVersion: '1.0.5' },
      });
      return;
    }
    if (message.method === 'authenticate') {
      this.reply(message.id, {
        _meta: { auth_mode: 'Oidc', subscription_tier: 'supergrok_heavy' },
      });
      this.notify('_x.ai/mcp/servers_updated', {
        mcpServers: [{ name: 'must-not-persist', env: [{ name: 'TOKEN', value: 'secret-value' }] }],
      });
      return;
    }
    if (message.method === 'session/new') {
      this.reply(message.id, { sessionId: `session-${this.pid}-${++this.sessionCounter}` });
      return;
    }
    if (message.method === 'session/resume' || message.method === 'session/load') {
      this.reply(message.id, {});
      return;
    }
    if (message.method === 'session/prompt') {
      this.pendingPrompts.set(message.params.sessionId, message.id);
      if (!this.options.manualPrompts) this.complete(message.params.sessionId, 'hello from grok');
      return;
    }
    if (message.method === 'session/cancel') {
      this.complete(message.params.sessionId, '', 'cancelled');
    }
  }

  complete(sessionId, content, stopReason = 'end_turn') {
    const id = this.pendingPrompts.get(sessionId);
    if (content) {
      this.notify('session/update', {
        sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          messageId: 'message-1',
          content: { type: 'text', text: content },
        },
      });
    }
    this.notify('session/update', {
      sessionId,
      update: { sessionUpdate: 'usage_update', used: 3200, size: 500000 },
    });
    this.reply(id, { stopReason });
    this.pendingPrompts.delete(sessionId);
  }

  reply(id, result) {
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
  }

  notify(method, params) {
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  kill(signal = 'SIGTERM') {
    this.killed = true;
    this.exitCode = signal === 'SIGKILL' ? 137 : 0;
    queueMicrotask(() => this.emit('exit', this.exitCode, signal));
    return true;
  }

  crash() {
    this.exitCode = 1;
    this.emit('exit', 1, null);
  }
}

async function createHarness(options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-grok-'));
  temporaryDirectories.push(dataDir);
  const children = [];
  const spawnFn = vi.fn(() => {
    const child = new FakeGrokChild(5000 + children.length, options.childOptions);
    children.push(child);
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const supervisor = new ProviderProcessSupervisor({
    serviceId: 'grok-local',
    command: 'grok',
    args: ['--no-auto-update', 'agent', 'stdio'],
    spawnFn,
    restartBaseDelayMs: 1,
    restartMaxDelayMs: 2,
    stopTimeoutMs: 20,
  });
  const sessionStore = new CliSessionStore({ dataDir });
  const backend = new GrokAcpBackend({
    serviceId: 'grok-local',
    dataDir,
    supervisor,
    sessionStore,
    requestTimeoutMs: 100,
    turnTimeoutMs: 1000,
  });
  return { backend, children, dataDir, sessionStore, spawnFn };
}

async function openAgent(backend, dataDir, agentId = 'agent-1') {
  return backend.openSession({
    agentId,
    serviceId: 'grok-local',
    workspacePath: dataDir,
    systemPrompt: `You are ${agentId}`,
  });
}

describe('GrokAcpBackend', () => {
  it('authenticates with cached_token and multiplexes persistent sessions', async () => {
    const { backend, children, dataDir, sessionStore, spawnFn } = await createHarness();
    await backend.start();
    const first = await openAgent(backend, dataDir, 'agent-1');
    const second = await openAgent(backend, dataDir, 'agent-2');
    expect(first.providerSessionId).not.toBe(second.providerSessionId);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(await backend.health()).toMatchObject({
      status: 'ready',
      authenticated: true,
      accountType: 'supergrok_heavy',
      activeSessions: 2,
    });
    expect(children[0].requests.every((request) => request.jsonrpc === '2.0')).toBe(true);
    expect(
      children[0].requests.find((request) => request.method === 'authenticate').params.methodId
    ).toBe('cached_token');
    expect(
      children[0].requests.find((request) => request.method === 'session/new').params.cwd
    ).toBe(path.resolve(dataDir));
    expect(await readFile(sessionStore.filePath, 'utf8')).not.toContain('secret-value');
    await backend.close();
  });

  it('sends incremental prompts, applies role instructions once, and aggregates streamed output', async () => {
    const { backend, children, dataDir } = await createHarness();
    await backend.start();
    const binding = await openAgent(backend, dataDir);
    const first = await backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'grok-local',
      input: [{ type: 'text', text: 'current message' }],
    });
    const second = await backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'grok-local',
      input: [{ type: 'text', text: 'follow up' }],
    });
    expect(first).toMatchObject({
      providerSessionId: binding.providerSessionId,
      content: 'hello from grok',
      status: 'completed',
      metadata: { contextUsage: { used: 3200, size: 500000 } },
    });
    expect(second.content).toBe('hello from grok');
    const prompts = children[0].requests.filter((request) => request.method === 'session/prompt');
    expect(prompts[0].params.prompt[0].text).toContain('<agent_instructions>');
    expect(prompts[0].params.prompt.at(-1)).toEqual({ type: 'text', text: 'current message' });
    expect(prompts[1].params.prompt).toEqual([{ type: 'text', text: 'follow up' }]);
    expect(prompts[1].params).not.toHaveProperty('messages');
    await backend.close();
  });

  it('cancels the current ACP prompt using a notification', async () => {
    const { backend, children, dataDir } = await createHarness({
      childOptions: { manualPrompts: true },
    });
    await backend.start();
    await openAgent(backend, dataDir);
    const running = backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'grok-local',
      input: [{ type: 'text', text: 'long task' }],
    });
    await vi.waitFor(() =>
      expect(children[0].requests.some((request) => request.method === 'session/prompt')).toBe(true)
    );
    expect(await backend.interrupt('agent-1')).toBe(true);
    await expect(running).resolves.toMatchObject({ status: 'interrupted' });
    const cancel = children[0].requests.find((request) => request.method === 'session/cancel');
    expect(cancel.id).toBeUndefined();
    await backend.close();
  });

  it('restarts and resumes sessions without replay when ACP resume is supported', async () => {
    const { backend, children, dataDir, spawnFn } = await createHarness();
    await backend.start();
    const binding = await openAgent(backend, dataDir);
    children[0].crash();
    await vi.waitFor(() => expect(spawnFn).toHaveBeenCalledTimes(2));
    await vi.waitFor(async () => expect((await backend.health()).status).toBe('ready'));
    const resume = children[1].requests.find((request) => request.method === 'session/resume');
    expect(resume.params.sessionId).toBe(binding.providerSessionId);
    expect(children[1].requests.some((request) => request.method === 'session/new')).toBe(false);
    await backend.close();
  });

  it('falls back to session/load and fails clearly without cached login', async () => {
    const loadHarness = await createHarness({ childOptions: { noResume: true } });
    await loadHarness.backend.start();
    const binding = await openAgent(loadHarness.backend, loadHarness.dataDir);
    loadHarness.children[0].crash();
    await vi.waitFor(() => expect(loadHarness.children).toHaveLength(2));
    await vi.waitFor(() => expect(
      loadHarness.children[1].requests.some((request) => request.method === 'session/load')
    ).toBe(true));
    await loadHarness.backend.resumeSession({ ...binding, state: 'recovering' });
    expect(
      loadHarness.children[1].requests.filter((request) => request.method === 'session/load')
    ).toHaveLength(1);
    await loadHarness.backend.close();

    const authHarness = await createHarness({ childOptions: { noCachedToken: true } });
    await expect(authHarness.backend.start()).rejects.toThrow('grok login');
    await authHarness.backend.close();
  });

  it('reuses sessions already attached to the live provider after host restoration or turn failure', async () => {
    const { backend, children, dataDir, sessionStore } = await createHarness();
    await backend.start();
    const binding = await openAgent(backend, dataDir);
    await backend.resumeSession({ ...binding, state: 'starting' });
    await sessionStore.updateState(binding.agentId, binding.serviceId, 'failed');
    await backend.resumeSession({ ...binding, state: 'recovering' });
    expect(children[0].requests.filter(request =>
      request.method === 'session/load' || request.method === 'session/resume'
    )).toHaveLength(0);
    expect((await backend.runTurn({
      agentId: binding.agentId,
      serviceId: binding.serviceId,
      input: [{ type: 'text', text: '继续' }],
    })).content).toBe('hello from grok');
    await backend.close();
  });

  it('replaces a binding only after an explicit session-not-found response', async () => {
    const { backend, children, dataDir, sessionStore } = await createHarness();
    await backend.start();
    const original = await openAgent(backend, dataDir);
    await sessionStore.updateState('agent-1', 'grok-local', 'failed');
    backend.resumeSession = vi.fn(async () => {
      throw new JsonRpcError('session not found', -32004);
    });

    const replacement = await openAgent(backend, dataDir);

    expect(replacement.providerSessionId).not.toBe(original.providerSessionId);
    expect(replacement.providerSessionRootId).toBe(original.providerSessionId);
    expect(children[0].requests.filter((request) => request.method === 'session/new')).toHaveLength(
      2
    );
    await backend.close();
  });
});
