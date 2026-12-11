// @ts-nocheck
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CliSessionStore,
  JsonRpcPeer,
  LLM_TRANSPORTS,
  ProviderProcessSupervisor,
  isProviderManagedTransport,
  normalizeLlmTransport,
} from '../../src/platform/services/llm/backends/index.ts';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

function createPeer(options = {}) {
  const incoming = new PassThrough();
  const outgoing = new PassThrough();
  const output = [];
  outgoing.on('data', (chunk) => output.push(chunk.toString('utf8')));
  const peer = new JsonRpcPeer({
    readable: incoming,
    writable: outgoing,
    requestTimeoutMs: 50,
    ...options,
  });
  return { peer, incoming, outgoing, output };
}

function nextTick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

class FakeChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.stdin = new PassThrough();
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.exitCode = null;
    this.killed = false;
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

describe('Agent backend contract', () => {
  it('keeps old configurations API-compatible and identifies persistent transports', () => {
    expect(normalizeLlmTransport(undefined)).toBe(LLM_TRANSPORTS.OPENAI_COMPATIBLE);
    expect(normalizeLlmTransport('unknown')).toBe(LLM_TRANSPORTS.OPENAI_COMPATIBLE);
    expect(isProviderManagedTransport(LLM_TRANSPORTS.CODEX_APP_SERVER)).toBe(true);
    expect(isProviderManagedTransport(LLM_TRANSPORTS.GROK_ACP)).toBe(true);
    expect(isProviderManagedTransport(LLM_TRANSPORTS.CLAUDE_ACP)).toBe(true);
    expect(normalizeLlmTransport('claude-acp')).toBe(LLM_TRANSPORTS.CLAUDE_ACP);
    expect(isProviderManagedTransport(LLM_TRANSPORTS.OPENAI_COMPATIBLE)).toBe(false);
  });
});

describe('JsonRpcPeer', () => {
  it('correlates concurrent responses and writes protocol-specific envelopes', async () => {
    const { peer, incoming, output } = createPeer({ includeJsonRpcVersion: true });
    const first = peer.request('one', { value: 1 });
    const second = peer.request('two', { value: 2 });
    await nextTick();
    const sent = output.join('').trim().split('\n').map(JSON.parse);
    expect(sent).toEqual([
      { jsonrpc: '2.0', id: 1, method: 'one', params: { value: 1 } },
      { jsonrpc: '2.0', id: 2, method: 'two', params: { value: 2 } },
    ]);
    incoming.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, result: 'second' })}\n`);
    incoming.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, result: 'first' })}\n`);
    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    expect(peer.pendingRequestCount).toBe(0);
    peer.close();
  });

  it('dispatches notifications and answers reverse requests', async () => {
    const { peer, incoming, output } = createPeer();
    const notification = vi.fn();
    peer.onNotification('turn/completed', notification);
    peer.onRequest('item/tool/call', async (params) => ({ echoed: params }));

    incoming.write(`${JSON.stringify({ method: 'turn/completed', params: { turnId: 't1' } })}\n`);
    incoming.write(
      `${JSON.stringify({ id: 77, method: 'item/tool/call', params: { tool: 'send_message' } })}\n`
    );
    await nextTick();
    expect(notification).toHaveBeenCalledWith({ turnId: 't1' }, expect.any(Object));
    expect(output.join('')).toContain(
      JSON.stringify({ id: 77, result: { echoed: { tool: 'send_message' } } })
    );
    peer.close();
  });

  it('rejects timed-out and closed requests without leaking pending entries', async () => {
    const { peer } = createPeer();
    await expect(peer.request('never', {}, { timeoutMs: 5 })).rejects.toThrow('timed out');
    expect(peer.pendingRequestCount).toBe(0);
    const pending = peer.request('close-me');
    peer.close();
    await expect(pending).rejects.toThrow('closed');
  });

  it('reports invalid and oversized lines without crashing the stream', async () => {
    const { peer, incoming } = createPeer({ maxLineBytes: 40 });
    const errors = [];
    peer.on('protocolError', (error) => errors.push(error));
    incoming.write('{invalid}\n');
    incoming.write(`${'x'.repeat(80)}\n`);
    await nextTick();
    expect(errors).toHaveLength(2);
    peer.close();
  });
});

describe('ProviderProcessSupervisor', () => {
  it('reuses a live child and never enables a shell', async () => {
    const children = [];
    const spawnFn = vi.fn((_command, _args, options) => {
      expect(options.shell).toBe(false);
      const child = new FakeChild(1000 + children.length);
      children.push(child);
      queueMicrotask(() => child.emit('spawn'));
      return child;
    });
    const supervisor = new ProviderProcessSupervisor({
      serviceId: 'codex-local',
      command: '/usr/local/bin/codex',
      args: ['app-server'],
      spawnFn,
      autoRestart: false,
      stopTimeoutMs: 20,
    });
    const first = await supervisor.start();
    const second = await supervisor.ensureStarted();
    expect(first).toBe(second);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(supervisor.getStats()).toMatchObject({ pid: 1000, running: true, restartCount: 0 });
    await supervisor.stop();
    expect(supervisor.running).toBe(false);
  });

  it('restarts an unexpectedly exited process with bounded backoff', async () => {
    const children = [];
    const spawnFn = vi.fn(() => {
      const child = new FakeChild(2000 + children.length);
      children.push(child);
      queueMicrotask(() => child.emit('spawn'));
      return child;
    });
    const supervisor = new ProviderProcessSupervisor({
      serviceId: 'grok-local',
      command: 'grok',
      args: ['agent', 'stdio'],
      spawnFn,
      restartBaseDelayMs: 1,
      restartMaxDelayMs: 2,
      maxRestarts: 2,
      stopTimeoutMs: 20,
    });
    await supervisor.start();
    children[0].crash();
    await new Promise((resolve) => supervisor.once('started', resolve));
    expect(spawnFn).toHaveBeenCalledTimes(2);
    expect(supervisor.restartCount).toBe(1);
    expect(supervisor.pid).toBe(2001);
    await supervisor.stop();
  });

  it('does not leak a process when stopped while spawn is still pending', async () => {
    const child = new FakeChild(3000);
    const supervisor = new ProviderProcessSupervisor({
      serviceId: 'codex-local',
      command: 'codex',
      spawnFn: () => child,
      autoRestart: false,
      stopTimeoutMs: 20,
    });
    const starting = supervisor.start();
    const stopping = supervisor.stop();
    queueMicrotask(() => child.emit('spawn'));
    await starting;
    await stopping;
    expect(child.killed).toBe(true);
    expect(supervisor.running).toBe(false);
  });
});

describe('CliSessionStore', () => {
  it('atomically persists only the binding allowlist and restores it', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-cli-store-'));
    temporaryDirectories.push(dataDir);
    const store = new CliSessionStore({ dataDir });
    await store.upsert({
      agentId: 'agent-1',
      serviceId: 'codex-local',
      transport: LLM_TRANSPORTS.CODEX_APP_SERVER,
      providerSessionId: 'thread-1',
      workspacePath: path.join(dataDir, 'workspace'),
      state: 'ready',
      createdAt: '2026-08-24T00:00:00.000Z',
      updatedAt: '2026-08-24T00:00:00.000Z',
      apiKey: 'must-not-persist',
      authToken: 'must-not-persist',
    });

    const raw = await readFile(store.filePath, 'utf8');
    expect(raw).not.toContain('must-not-persist');
    expect(raw).not.toContain('apiKey');
    expect(raw).not.toContain('authToken');
    expect(raw).toContain('thread-1');

    const restored = new CliSessionStore({ dataDir });
    await restored.load();
    expect(restored.get('agent-1', 'codex-local')).toMatchObject({
      providerSessionId: 'thread-1',
      state: 'ready',
    });
    await restored.updateState('agent-1', 'codex-local', 'running', { lastTurnId: 'turn-1' });
    expect(restored.get('agent-1', 'codex-local')).toMatchObject({
      state: 'running',
      lastTurnId: 'turn-1',
    });
    expect(await restored.remove('agent-1', 'codex-local')).toBe(true);
    expect(restored.get('agent-1', 'codex-local')).toBeNull();
  });

  it('serializes concurrent writes without losing bindings', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-cli-store-'));
    temporaryDirectories.push(dataDir);
    const store = new CliSessionStore({ dataDir });
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        store.upsert({
          agentId: `agent-${index}`,
          serviceId: 'grok-local',
          transport: LLM_TRANSPORTS.GROK_ACP,
          providerSessionId: `session-${index}`,
          workspacePath: dataDir,
          state: 'ready',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      )
    );
    const restored = new CliSessionStore({ dataDir });
    expect(await restored.load()).toHaveLength(8);
  });
});
