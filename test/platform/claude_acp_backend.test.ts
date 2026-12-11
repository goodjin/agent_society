// @ts-nocheck
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ClaudeAcpBackend,
  CliSessionStore,
  LLM_TRANSPORTS,
  ProviderProcessSupervisor,
} from '../../src/platform/services/llm/backends/index.ts';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

/**
 * 模拟 @agentclientprotocol/claude-agent-acp：
 * - initialize 只提供 terminal 类型登录方式，不实现 `authenticate`；
 * - 登录身份通过 `_auth/status_update` 通知回推；
 * - 工具调用前通过 `session/request_permission` 请求客户端裁决；
 * - 支持 `_session/steering`。
 */
class FakeClaudeChild extends EventEmitter {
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
    this.requestCounter = 0;
    this.pendingPrompts = new Map();
    this.permissionResponses = [];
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
    if (message.method === undefined && message.id !== undefined) {
      // 客户端对我们发出的请求（如 request_permission）的应答
      this.permissionResponses.push(message);
      return;
    }
    this.requests.push(message);
    if (message.method === 'initialize') {
      this.reply(message.id, {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } },
        agentInfo: { name: '@agentclientprotocol/claude-agent-acp', version: '0.76.0' },
        authMethods: [
          { id: 'claude-ai-login', type: 'terminal', args: ['--cli', 'auth', 'login'] },
        ],
        _meta: { steering: { supported: true } },
      });
      queueMicrotask(() =>
        this.notify('_auth/status_update', {
          authStatus: this.options.loggedOut
            ? { kind: 'none', label: 'Not logged in' }
            : {
                kind: 'account',
                label: 'Claude Max',
                account: { plan: 'max', email: 'u@example.test' },
              },
        })
      );
      return;
    }
    if (message.method === 'authenticate') {
      this.replyError(message.id, -32601, 'Method not implemented.');
      return;
    }
    if (message.method === 'session/new') {
      this.reply(message.id, { sessionId: `claude-${this.pid}-${++this.sessionCounter}` });
      return;
    }
    if (message.method === 'session/resume' || message.method === 'session/load') {
      this.reply(message.id, {});
      return;
    }
    if (message.method === 'session/prompt') {
      this.pendingPrompts.set(message.params.sessionId, message.id);
      if (this.options.askPermission) {
        this.request('session/request_permission', {
          sessionId: message.params.sessionId,
          toolCall: { toolCallId: 'tool-1', title: 'Bash: ls' },
          options: [
            { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
            { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
          ],
        });
      }
      if (!this.options.manualPrompts) this.complete(message.params.sessionId, 'hello from claude');
      return;
    }
    if (message.method === '_session/steering') {
      this.reply(message.id, {});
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
          content: { type: 'text', text: content },
        },
      });
    }
    this.notify('session/update', {
      sessionId,
      update: { sessionUpdate: 'usage_update', used: 12000, size: 200000 },
    });
    this.reply(id, { stopReason });
    this.pendingPrompts.delete(sessionId);
  }

  reply(id, result) {
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
  }

  replyError(id, code, message) {
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
  }

  request(method, params) {
    const id = `agent-${++this.requestCounter}`;
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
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
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-claude-'));
  temporaryDirectories.push(dataDir);
  const children = [];
  const spawnFn = vi.fn(() => {
    const child = new FakeClaudeChild(6000 + children.length, options.childOptions);
    children.push(child);
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const supervisor = new ProviderProcessSupervisor({
    serviceId: 'claude-local',
    command: 'claude-agent-acp',
    args: [],
    spawnFn,
    restartBaseDelayMs: 1,
    restartMaxDelayMs: 2,
    stopTimeoutMs: 20,
  });
  const sessionStore = new CliSessionStore({ dataDir });
  const backend = new ClaudeAcpBackend({
    serviceId: 'claude-local',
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
    serviceId: 'claude-local',
    workspacePath: dataDir,
    systemPrompt: `You are ${agentId}`,
  });
}

describe('ClaudeAcpBackend', () => {
  it('reuses the local claude login without calling authenticate and reports the account', async () => {
    const { backend, children, dataDir, sessionStore, spawnFn } = await createHarness();
    await backend.start();
    const first = await openAgent(backend, dataDir, 'agent-1');
    const second = await openAgent(backend, dataDir, 'agent-2');
    expect(first.transport).toBe(LLM_TRANSPORTS.CLAUDE_ACP);
    expect(first.providerSessionId).not.toBe(second.providerSessionId);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(children[0].requests.some((request) => request.method === 'authenticate')).toBe(false);
    await vi.waitFor(async () =>
      expect(await backend.health()).toMatchObject({
        status: 'ready',
        transport: 'claude-acp',
        authenticated: true,
        accountType: 'max',
        cliVersion: '0.76.0',
        activeSessions: 2,
      })
    );
    expect(await readFile(sessionStore.filePath, 'utf8')).not.toContain('u@example.test');
    await backend.close();
  });

  it('passes role instructions through session/new _meta.systemPrompt instead of the prompt', async () => {
    const { backend, children, dataDir } = await createHarness();
    await backend.start();
    await openAgent(backend, dataDir);
    const result = await backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'claude-local',
      input: [{ type: 'text', text: 'current message' }],
    });
    expect(result).toMatchObject({
      content: 'hello from claude',
      status: 'completed',
      metadata: { contextUsage: { used: 12000, size: 200000 } },
    });
    const session = children[0].requests.find((request) => request.method === 'session/new');
    expect(session.params.cwd).toBe(path.resolve(dataDir));
    expect(session.params._meta.systemPrompt).toEqual({ append: 'You are agent-1' });
    const prompt = children[0].requests.find((request) => request.method === 'session/prompt');
    expect(prompt.params.prompt).toEqual([{ type: 'text', text: 'current message' }]);
    await backend.close();
  });

  it('auto-approves tool permission requests and supports in-turn steering', async () => {
    const { backend, children, dataDir } = await createHarness({
      childOptions: { askPermission: true, manualPrompts: true },
    });
    await backend.start();
    await openAgent(backend, dataDir);
    const running = backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'claude-local',
      input: [{ type: 'text', text: 'run ls' }],
    });
    await vi.waitFor(() => expect(children[0].permissionResponses).toHaveLength(1));
    expect(children[0].permissionResponses[0].result).toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-always' },
    });
    await backend.steer('agent-1', [{ type: 'text', text: 'also list hidden files' }]);
    const steer = children[0].requests.find((request) => request.method === '_session/steering');
    expect(steer.params.prompt).toEqual([{ type: 'text', text: 'also list hidden files' }]);
    children[0].complete(steer.params.sessionId, 'done');
    await expect(running).resolves.toMatchObject({ status: 'completed', content: 'done' });
    await backend.close();
  });

  it('rejects tool permission requests when the service is untrusted', async () => {
    const { backend, children, dataDir } = await createHarness({
      childOptions: { askPermission: true },
      backendOptions: { permissionPolicy: 'deny' },
    });
    await backend.start();
    await openAgent(backend, dataDir);
    await backend.runTurn({
      agentId: 'agent-1',
      serviceId: 'claude-local',
      input: [{ type: 'text', text: 'run ls' }],
    });
    await vi.waitFor(() => expect(children[0].permissionResponses).toHaveLength(1));
    expect(children[0].permissionResponses[0].result.outcome.optionId).toBe('reject');
    await backend.close();
  });

  it('marks the backend unauthenticated when claude reports it is logged out', async () => {
    const { backend, dataDir } = await createHarness({ childOptions: { loggedOut: true } });
    await backend.start();
    await openAgent(backend, dataDir);
    await vi.waitFor(async () =>
      expect(await backend.health()).toMatchObject({
        authenticated: false,
        status: 'starting',
        lastError: expect.stringContaining('claude /login'),
      })
    );
    await backend.close();
  });

  it('restarts and resumes stored sessions without creating new ones', async () => {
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
});
