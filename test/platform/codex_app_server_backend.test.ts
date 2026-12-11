// @ts-nocheck
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CliSessionStore,
  CodexAppServerBackend,
  ProviderProcessSupervisor,
  JsonRpcError,
} from '../../src/platform/services/llm/backends/index.ts';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

class FakeCodexChild extends EventEmitter {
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
    this.threadCounter = 0;
    this.turnCounter = 0;
    this.clientRequestCounter = 1000;
    this.pendingClientRequests = new Map();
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
    if (message.id !== undefined && message.method === undefined) {
      const pending = this.pendingClientRequests.get(message.id);
      if (pending) {
        this.pendingClientRequests.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      }
      return;
    }
    if (message.id === undefined) return;
    if (message.method === 'initialize') {
      this.reply(message.id, {
        userAgent: 'codex-cli/0.148.0',
        codexHome: '/tmp/codex',
        platformFamily: 'unix',
      });
      return;
    }
    if (message.method === 'account/read') {
      this.reply(
        message.id,
        this.options.loggedOut
          ? { account: null, requiresOpenaiAuth: true }
          : {
              account: { type: 'chatgpt', email: 'local@example.test', planType: 'plus' },
              requiresOpenaiAuth: true,
            }
      );
      return;
    }
    if (message.method === 'thread/start') {
      const id = `thread-${this.pid}-${++this.threadCounter}`;
      this.reply(message.id, { thread: { id } });
      return;
    }
    if (message.method === 'thread/resume') {
      this.reply(message.id, { thread: { id: message.params.threadId } });
      return;
    }
    if (message.method === 'turn/start') {
      const turnId = `turn-${this.pid}-${++this.turnCounter}`;
      this.reply(message.id, { turn: { id: turnId, status: 'inProgress' } });
      if (!this.options.manualTurns) {
        queueMicrotask(() => this.complete(message.params.threadId, turnId, 'hello from codex'));
      }
      return;
    }
    if (message.method === 'turn/steer') {
      this.reply(message.id, { turnId: `turn-${this.pid}-${this.turnCounter}` });
      return;
    }
    if (message.method === 'turn/interrupt') {
      this.reply(message.id, {});
      queueMicrotask(() =>
        this.complete(message.params.threadId, message.params.turnId, '', 'interrupted')
      );
    }
  }

  complete(threadId, turnId, content, status = 'completed') {
    if (content) {
      this.notify('item/agentMessage/delta', {
        threadId,
        turnId,
        itemId: 'message-1',
        delta: content,
      });
    }
    this.notify('thread/tokenUsage/updated', {
      threadId,
      turnId,
      tokenUsage: {
        last: {
          inputTokens: 12,
          cachedInputTokens: 8,
          outputTokens: 4,
          reasoningOutputTokens: 1,
          totalTokens: 16,
        },
      },
    });
    this.notify('turn/completed', {
      threadId,
      turn: { id: turnId, status, items: content ? [{ type: 'agentMessage', text: content }] : [] },
    });
  }

  reply(id, result) {
    this.stdout.write(`${JSON.stringify({ id, result })}\n`);
  }

  notify(method, params) {
    this.stdout.write(`${JSON.stringify({ method, params })}\n`);
  }

  requestClient(method, params) {
    const id = ++this.clientRequestCounter;
    const result = new Promise((resolve, reject) =>
      this.pendingClientRequests.set(id, { resolve, reject })
    );
    this.stdout.write(`${JSON.stringify({ id, method, params })}\n`);
    return result;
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
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-codex-'));
  temporaryDirectories.push(dataDir);
  const children = [];
  const spawnFn = vi.fn(() => {
    const child = new FakeCodexChild(4000 + children.length, options.childOptions);
    children.push(child);
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const supervisor = new ProviderProcessSupervisor({
    serviceId: 'codex-local',
    command: 'codex',
    args: ['app-server', '--listen', 'stdio://'],
    spawnFn,
    restartBaseDelayMs: 1,
    restartMaxDelayMs: 2,
    stopTimeoutMs: 20,
  });
  const sessionStore = new CliSessionStore({ dataDir });
  const backend = new CodexAppServerBackend({
    serviceId: 'codex-local',
    dataDir,
    supervisor,
    sessionStore,
    requestTimeoutMs: 100,
    turnTimeoutMs: 1000,
    ...(options.backendOptions ?? {}),
  });
  return { backend, children, dataDir, sessionStore, spawnFn };
}

async function openAgent(backend, dataDir, agentId = 'agent-1') {
  return backend.openSession({
    agentId,
    serviceId: 'codex-local',
    workspacePath: dataDir,
    systemPrompt: `You are ${agentId}`,
  });
}

describe('CodexAppServerBackend', () => {
  it('initializes once, reuses local ChatGPT auth, and multiplexes persistent threads', async () => {
    const { backend, children, dataDir, spawnFn } = await createHarness();
    await backend.start();
    const first = await openAgent(backend, dataDir, 'agent-1');
    const second = await openAgent(backend, dataDir, 'agent-2');
    expect(first.providerSessionId).not.toBe(second.providerSessionId);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(await backend.health()).toMatchObject({
      status: 'ready',
      authenticated: true,
      accountType: 'chatgpt',
      activeSessions: 2,
    });
    expect(children[0].requests.every((request) => request.jsonrpc === undefined)).toBe(true);
    expect(children[0].requests.filter((request) => request.method === 'initialize')).toHaveLength(
      1
    );
    expect(
      children[0].requests.find((request) => request.method === 'thread/start').params.cwd
    ).toBe(path.resolve(dataDir));
    await backend.close();
  });

  it('sends only incremental input and aggregates streamed content and usage', async () => {
    const { backend, children, dataDir } = await createHarness();
    await backend.start();
    const binding = await openAgent(backend, dataDir);
    const result = await backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'codex-local',
      taskId: 'task-1',
      input: [{ type: 'text', text: 'current message only' }],
    });
    expect(result).toMatchObject({
      providerSessionId: binding.providerSessionId,
      content: 'hello from codex',
      status: 'completed',
      usage: { inputTokens: 12, cachedInputTokens: 8, outputTokens: 4, totalTokens: 16 },
    });
    const turnStart = children[0].requests.find((request) => request.method === 'turn/start');
    expect(turnStart.params.input).toEqual([
      { type: 'text', text: 'current message only', text_elements: [] },
    ]);
    expect(turnStart.params).not.toHaveProperty('messages');
    expect(
      children[0].requests.filter((request) => request.method === 'thread/start')
    ).toHaveLength(1);
    await backend.close();
  });

  it('steers and interrupts the currently active turn', async () => {
    const { backend, children, dataDir } = await createHarness({
      childOptions: { manualTurns: true },
    });
    await backend.start();
    await openAgent(backend, dataDir);
    const running = backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'codex-local',
      input: [{ type: 'text', text: 'long task' }],
    });
    await vi.waitFor(() =>
      expect(children[0].requests.some((request) => request.method === 'turn/start')).toBe(true)
    );
    await backend.steer('agent-1', [{ type: 'text', text: 'new direction' }]);
    expect(await backend.interrupt('agent-1')).toBe(true);
    await expect(running).resolves.toMatchObject({ status: 'interrupted' });
    const turnStart = children[0].requests.find((request) => request.method === 'turn/start');
    const steer = children[0].requests.find((request) => request.method === 'turn/steer');
    expect(steer.params).toMatchObject({
      threadId: turnStart.params.threadId,
      expectedTurnId: expect.stringMatching(/^turn-/u),
    });
    expect(children[0].requests.some((request) => request.method === 'turn/interrupt')).toBe(true);
    await backend.close();
  });

  it('restarts the process and resumes stored threads without creating new ones', async () => {
    const { backend, children, dataDir, spawnFn } = await createHarness();
    await backend.start();
    const binding = await openAgent(backend, dataDir);
    children[0].crash();
    await vi.waitFor(() => expect(spawnFn).toHaveBeenCalledTimes(2));
    await vi.waitFor(async () => expect((await backend.health()).status).toBe('ready'));
    const resumes = children[1].requests.filter((request) => request.method === 'thread/resume');
    expect(resumes.some((request) => request.params.threadId === binding.providerSessionId)).toBe(
      true
    );
    expect(children[1].requests.some((request) => request.method === 'thread/start')).toBe(false);
    await backend.close();
  });

  it('applies the configured service model to both new and resumed threads', async () => {
    const { backend, children, dataDir, spawnFn } = await createHarness({
      backendOptions: { model: 'gpt-configured' },
    });
    await backend.start();
    const binding = await openAgent(backend, dataDir);
    const start = children[0].requests.find((request) => request.method === 'thread/start');
    expect(start.params.model).toBe('gpt-configured');
    children[0].crash();
    await vi.waitFor(() => expect(spawnFn).toHaveBeenCalledTimes(2));
    await vi.waitFor(async () => expect((await backend.health()).status).toBe('ready'));
    const resume = children[1].requests.find(
      (request) =>
        request.method === 'thread/resume' && request.params.threadId === binding.providerSessionId
    );
    expect(resume).toBeDefined();
    expect(resume.params.model).toBe('gpt-configured');
    await backend.close();
  });

  it('fails clearly when the local Codex CLI has no reusable login', async () => {
    const { backend } = await createHarness({ childOptions: { loggedOut: true } });
    await expect(backend.start()).rejects.toThrow('codex login');
    await backend.close();
  });

  it('replaces a binding only after an explicit thread-not-found response', async () => {
    const { backend, children, dataDir, sessionStore } = await createHarness();
    await backend.start();
    const original = await openAgent(backend, dataDir);
    await sessionStore.updateState('agent-1', 'codex-local', 'failed');
    backend.resumeSession = vi.fn(async () => {
      throw new JsonRpcError('thread not found', -32004);
    });

    const replacement = await openAgent(backend, dataDir);

    expect(replacement.providerSessionId).not.toBe(original.providerSessionId);
    expect(replacement.providerSessionRootId).toBe(original.providerSessionId);
    expect(
      children[0].requests.filter((request) => request.method === 'thread/start')
    ).toHaveLength(2);
    await backend.close();
  });

  it('maps dynamic tool calls to the Society agent bound to the requesting thread', async () => {
    const toolDispatcher = {
      getCodexDynamicTools: vi.fn((agentId) => [
        {
          type: 'function',
          name: 'send_message',
          description: `send as ${agentId}`,
          inputSchema: { type: 'object', properties: {} },
        },
      ]),
      execute: vi.fn(async (agentId, name, args) => ({ agentId, name, args })),
    };
    const { backend, children, dataDir } = await createHarness({
      childOptions: { manualTurns: true },
      backendOptions: { toolDispatcher },
    });
    await backend.start();
    const first = await openAgent(backend, dataDir, 'agent-1');
    const second = await openAgent(backend, dataDir, 'agent-2');
    const starts = children[0].requests.filter((request) => request.method === 'thread/start');
    expect(starts[0].params.dynamicTools[0].description).toBe('send as agent-1');
    expect(starts[1].params.dynamicTools[0].description).toBe('send as agent-2');

    const running = backend.runTurn({
      agentId: 'agent-2',
      serviceId: 'codex-local',
      input: [{ type: 'text', text: 'use a Society tool' }],
    });
    await vi.waitFor(() =>
      expect(children[0].requests.some((request) => request.method === 'turn/start')).toBe(true)
    );
    const activeTurnId = `turn-${children[0].pid}-${children[0].turnCounter}`;
    await expect(
      children[0].requestClient('item/tool/call', {
        threadId: second.providerSessionId,
        turnId: activeTurnId,
        callId: 'call-1',
        tool: 'send_message',
        arguments: { to: 'agent-1' },
      })
    ).resolves.toEqual({
      contentItems: [
        {
          type: 'inputText',
          text: JSON.stringify({
            agentId: 'agent-2',
            name: 'send_message',
            args: { to: 'agent-1' },
          }),
        },
      ],
      success: true,
    });
    expect(toolDispatcher.execute).toHaveBeenCalledWith('agent-2', 'send_message', {
      to: 'agent-1',
    });
    children[0].complete(second.providerSessionId, activeTurnId, 'done');
    await expect(running).resolves.toMatchObject({ status: 'completed' });

    await expect(
      children[0].requestClient('item/tool/call', {
        threadId: second.providerSessionId,
        turnId: activeTurnId,
        tool: 'send_message',
        arguments: {},
      })
    ).resolves.toMatchObject({ success: false });
    expect(toolDispatcher.execute).toHaveBeenCalledTimes(1);
    expect(first.providerSessionId).not.toBe(second.providerSessionId);
    await backend.close();
  });
});
