import { describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AgentHost,
  FrameRouter,
  SessionLedger,
  SessionSlot,
  applyChannelEvent,
  downgradeOnStartup,
  makeFrame,
  type AgentConnection,
  type AgentFrame,
  type PromptReply,
} from '../../src/platform/services/agent_host/index.ts';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agent-host-core-'));
}

/** 假的 Agent 连接：进程与协议都是假的，帧与绑定语义是真的。 */
class FakeConnection implements AgentConnection {
  readonly transport = 'fake-acp';
  readonly serviceId = 'svc-1';
  readonly classifier = {
    sessionIdOf: (frame: AgentFrame) => frame.sessionId ?? null,
    isHandshake: (frame: AgentFrame) => frame.method === 'initialize',
    isTextChunk: (frame: AgentFrame) =>
      frame.method === 'session/update' &&
      (frame.params as any)?.update?.sessionUpdate === 'agent_message_chunk',
  };
  ready = false;
  alive = true;
  knownSessions = new Set<string>();
  promptCalls: any[] = [];
  newSessionCalls = 0;
  resumeCalls: string[] = [];
  private handlers = new Set<(frame: AgentFrame) => void>();
  private sessionSequence = 0;
  promptBehavior: (input: any) => Promise<PromptReply> = async () => ({
    status: 'completed',
    content: 'reply',
    turnId: 'turn-1',
    usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
  });

  async start(): Promise<void> {
    this.ready = true;
    this.alive = true;
  }
  isReady(): boolean {
    return this.ready;
  }
  isProcessAlive(): boolean {
    return this.alive;
  }
  health() {
    return Promise.resolve({ status: 'ready' as const });
  }
  async newSession(): Promise<{ providerSessionId: string }> {
    this.newSessionCalls += 1;
    const providerSessionId = `native-${++this.sessionSequence}`;
    this.knownSessions.add(providerSessionId);
    return { providerSessionId };
  }
  async resumeSession(input: {
    agentId: string;
    providerSessionId: string;
  }): Promise<void> {
    this.resumeCalls.push(input.providerSessionId);
    if (!this.knownSessions.has(input.providerSessionId)) {
      throw new Error(`session not found: ${input.providerSessionId}`);
    }
  }
  async prompt(input: any): Promise<PromptReply> {
    this.promptCalls.push(input);
    return this.promptBehavior(input);
  }
  async steer(): Promise<void> {}
  async cancel(): Promise<boolean> {
    return false;
  }
  async answerRequest(): Promise<void> {}
  onFrame(handler: (frame: AgentFrame) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
  async close(): Promise<void> {
    this.ready = false;
  }

  /** 测试用：从 Agent 侧推进一帧。 */
  emit(frame: Partial<AgentFrame> & Pick<AgentFrame, 'method'>): void {
    const full = makeFrame({
      direction: 'in',
      kind: frame.kind ?? 'notification',
      method: frame.method,
      params: frame.params,
      requestId: frame.requestId,
      sessionId: frame.sessionId ?? null,
      handshake: frame.handshake,
      textChunk: frame.textChunk,
      at: frame.at,
    }) as AgentFrame;
    for (const handler of this.handlers) {
      handler(full);
    }
  }
}

describe('帧账本（ledger）', () => {
  test('序号从 1 开始、稠密；拉取游标是排他的', async () => {
    const ledger = new SessionLedger({ sessionId: 's1', dir: tmpDir(), coalesceMs: 0 });
    await ledger.load();
    for (let i = 1; i <= 3; i += 1) {
      ledger.append(makeFrame({ direction: 'in', kind: 'notification', method: `m${i}` }));
    }
    await ledger.flush();
    expect(ledger.pull(0).entries.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    // 游标 2 是排他的：从 3 开始。
    expect(ledger.pull(2).entries.map((entry) => entry.seq)).toEqual([3]);
    expect(ledger.pull(3).entries).toEqual([]);
    expect(ledger.pull(2).cursor).toBe(3);
  });

  test('新帧序号取全账本最大值 + 1，不是末行 + 1', async () => {
    const dir = tmpDir();
    // 重开过的会话：末行不是最大值。
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'ledger.jsonl'),
      [
        JSON.stringify({ seq: 1, at: 1, iso: 'x', direction: 'in', kind: 'notification', method: 'a' }),
        JSON.stringify({ seq: 3, at: 2, iso: 'x', direction: 'in', kind: 'notification', method: 'b' }),
        JSON.stringify({ seq: 2, at: 3, iso: 'x', direction: 'in', kind: 'notification', method: 'c' }),
        '',
      ].join('\n')
    );
    const ledger = new SessionLedger({ sessionId: 's2', dir, coalesceMs: 0 });
    await ledger.load();
    const entry = ledger.append(
      makeFrame({ direction: 'in', kind: 'notification', method: 'd' })
    );
    // 按末行（seq=2）推会得到 3，撞进读者游标之下；正确的是最大值 3 + 1。
    expect(entry.seq).toBe(4);
  });

  test('小块文字在 200 毫秒窗口内合并后再落盘', async () => {
    const ledger = new SessionLedger({ sessionId: 's3', dir: tmpDir() });
    await ledger.load();
    const chunk = (text: string) =>
      makeFrame({
        direction: 'in',
        kind: 'notification',
        method: 'session/update',
        params: { update: { sessionUpdate: 'agent_message_chunk', content: { text } } },
        textChunk: true,
      });
    ledger.append(chunk('你'));
    ledger.append(chunk('好'));
    ledger.append(chunk('！'));
    await ledger.flush();
    const entries = ledger.pull(0).entries;
    expect(entries).toHaveLength(1);
    expect((entries[0].params as any).text).toBe('你好！');
    expect(entries[0].merged).toBe(3);
    // 合并的三块文字只占一个序号：下一帧是 2。
    expect(
      ledger.append(makeFrame({ direction: 'in', kind: 'notification', method: 'next' })).seq
    ).toBe(2);
  });

  test('裁剪保留末行作基线，并声明缺口起点', async () => {
    const ledger = new SessionLedger({ sessionId: 's4', dir: tmpDir(), coalesceMs: 0 });
    await ledger.load();
    for (let i = 1; i <= 5; i += 1) {
      ledger.append(makeFrame({ direction: 'in', kind: 'notification', method: `m${i}` }));
    }
    await ledger.flush();
    const result = await ledger.prune(2);
    expect(result.gapStart).toBe(1);
    const pull = ledger.pull(0);
    expect(pull.entries.map((entry) => entry.seq)).toEqual([4, 5]);
    expect(pull.baselineSeq).toBe(4);
    expect(pull.gapStart).toBe(1);
    // 读者游标落在缺口之前时，缺口起点会告诉它从哪重建续传。
    expect(ledger.pull(1).gapStart).toBe(1);
  });
});

describe('帧归属（routing）', () => {
  const ownerA = { sessionId: 'a', isBoundTo: (id: string) => id === 'native-a' };
  const ownerB = { sessionId: 'b', isBoundTo: (id: string) => id === 'native-b' };

  function router(): FrameRouter {
    const router = new FrameRouter();
    router.register(ownerA);
    router.register(ownerB);
    return router;
  }

  test('规则 1：带请求号且回复归等这个号的槽位', () => {
    const r = router();
    r.expectReply(42, 'a');
    const result = r.route(
      makeFrame({ direction: 'in', kind: 'response', method: 'session/prompt', requestId: 42 })
    );
    expect(result.kind).toBe('reply');
    expect(result.owners.map((owner) => owner.sessionId)).toEqual(['a']);
  });

  test('规则 2：写了会话号且认这个号 → 归持有该号的槽位', () => {
    const result = router().route(
      makeFrame({ direction: 'in', kind: 'notification', method: 'm', sessionId: 'native-b' })
    );
    expect(result.kind).toBe('session');
    expect(result.owners.map((owner) => owner.sessionId)).toEqual(['b']);
  });

  test('规则 3：写了会话号但不认 → 丢弃并记诊断（Agent 自己开的会话）', () => {
    const r = router();
    const result = r.route(
      makeFrame({ direction: 'in', kind: 'notification', method: 'm', sessionId: 'native-x' })
    );
    expect(result.kind).toBe('dropped');
    expect(r.diagnostics.dropped).toBe(1);
    expect(r.diagnostics.lastDropped?.sessionId).toBe('native-x');
  });

  test('规则 4：没写会话号 → 广播给所有槽位', () => {
    const result = router().route(
      makeFrame({ direction: 'in', kind: 'notification', method: 'm' })
    );
    expect(result.kind).toBe('broadcast');
    expect(result.owners).toHaveLength(2);
  });

  test('握手帧不属于任何会话，永不进账本', () => {
    const result = router().route(
      makeFrame({ direction: 'out', kind: 'request', method: 'initialize', handshake: true })
    );
    expect(result.kind).toBe('handshake');
    expect(result.owners).toHaveLength(0);
  });
});

describe('通道状态', () => {
  test('只有真实的往返成功才“已开”', () => {
    let state = applyChannelEvent('disconnected', 'attach_started');
    expect(state).toBe('establishing');
    state = applyChannelEvent(state, 'round_trip_ok');
    expect(state).toBe('open');
  });

  test('宿主没回答是“重连中”，明确断开才是“断开”', () => {
    expect(applyChannelEvent('open', 'no_answer')).toBe('reconnecting');
    expect(applyChannelEvent('open', 'proven_gone')).toBe('disconnected');
  });

  test('启动降级：缓存自称“已开”也降为断开', () => {
    expect(downgradeOnStartup('open')).toBe('disconnected');
    expect(downgradeOnStartup('reconnecting')).toBe('disconnected');
    expect(downgradeOnStartup('disconnected')).toBe('disconnected');
  });
});

describe('会话槽位与宿主', () => {
  async function makeHost(connection = new FakeConnection()) {
    const host = new AgentHost({
      transport: connection.transport,
      connection,
      dataDir: tmpDir(),
      coalesceMs: 0,
      logger: null,
    });
    await host.start();
    return { host, connection };
  }

  const createInput = {
    agentId: 'agent-a',
    serviceId: 'svc-1',
    workspacePath: '/workspace/a',
  };

  test('打开新会话是“没有”：视作新会话并绑定', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    expect(opened.recovery.outcome).toBe('none');
    expect(opened.recovery.error).toBeNull();
    expect(opened.slot.isBound()).toBe(true);
    expect(connection.newSessionCalls).toBe(1);
  });

  test('第二次打开是“接着来的”；进程死了走“重建的”', async () => {
    const { host, connection } = await makeHost();
    await host.openSession(createInput);
    await host.release(`${connection.serviceId}::agent-a`, 'idle');
    // 释放后磁盘记录还在：重新打开走恢复。
    connection.alive = false;
    const reopened = await host.openSession(createInput);
    expect(reopened.recovery.outcome).toBe('rebuild');
    expect(reopened.slot.isBound()).toBe(true);

    // 槽位还在且绑定在 → 接着来的。
    const again = await host.openSession(createInput);
    expect(again.recovery.outcome).toBe('resume');
  });

  test('恢复失败显式报错，不会静默改成新会话', async () => {
    const { host, connection } = await makeHost();
    await host.openSession(createInput);
    const sessionId = `${connection.serviceId}::agent-a`;
    await host.release(sessionId, 'idle');
    // 既挂不上也建不了：必须显式报错。
    connection.resumeSession = async () => {
      throw Object.assign(new Error('boom'), { code: -32602, data: { reason: 'session is already active' } });
    };
    connection.newSession = async () => {
      throw new Error('cannot create');
    };
    const result = await host.openSession({ ...createInput, sessionId });
    expect(result.recovery.error).toMatch(/session_restore_failed|cannot create/);
    expect(result.slot.view()).toMatchObject({ phase: 'idle', lastOutcome: 'failed', lastError: result.recovery.error });
    expect(result.recovery.errorDetails).toMatchObject({
      cause: { message: 'boom', code: -32602, data: { reason: 'session is already active' } },
      context: { stage: 'recovering', providerSessionId: expect.any(String) },
    });
  });

  test('创建失败结束运行阶段；重试成功后清除上次失败', async () => {
    const { host, connection } = await makeHost();
    const newSession = connection.newSession.bind(connection);
    connection.newSession = async () => { throw new Error('Internal error'); };
    const result = await host.openSession(createInput);
    expect(result.slot.view()).toMatchObject({ phase: 'idle', lastOutcome: 'failed', lastError: 'Internal error' });
    expect(result.recovery.errorDetails).toMatchObject({ context: { stage: 'creating' } });
    connection.newSession = newSession;
    const recovered = await host.openSession(createInput);
    expect(recovered.recovery.error).toBeNull();
    expect(recovered.slot.view()).toMatchObject({ phase: 'idle', lastOutcome: null, lastError: null });
    await host.close();
  });

  test('provider silence reports the timeout threshold and affected session', async () => {
    const ledger = new SessionLedger({ sessionId: 'silent', dir: tmpDir(), coalesceMs: 0 });
    await ledger.load();
    const slot = new SessionSlot({
      sessionId: 'silent', agentId: 'agent-a', serviceId: 'svc', workspacePath: '/tmp',
      ledger, silenceMs: 10,
      hooks: {
        ensureBound: async target => { target.bind('provider-silent'); return 'none'; },
        sendPrompt: async () => {},
      },
    });
    const result = await slot.prompt({ promptId: 'prompt-silent', input: [] });
    expect(slot.view()).toMatchObject({ phase: 'idle', lastOutcome: 'failed', lastError: 'provider_silence' });
    expect(result).toMatchObject({ status: 'failed', error: 'provider_silence',
      errorDetails: { message: 'provider_silence', context: {
        stage: 'prompt', timeoutMs: 10, sessionId: 'silent', providerSessionId: 'provider-silent', promptId: 'prompt-silent',
      } },
    });
    await slot.release();
  });

  test('只有带上下文摘要才允许采纳成新绑定，并在账本里留痕', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    const sessionId = opened.sessionId;
    await expect(host.adoptSession(sessionId, { contextSummary: '' })).rejects.toThrow(
      'session_adopt_requires_context_summary'
    );
    await host.adoptSession(sessionId, { contextSummary: '前情提要……' });
    const pull = host.pullEvents(sessionId, 0);
    const methods = (pull.entries as any[]).map((entry) => entry.method);
    expect(methods).toContain('session/adopted');
  });

  test('提示受理前确认绑定；未绑定先恢复再发（自愈路径）', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    const sessionId = opened.sessionId;
    opened.slot.unbind('gone');
    connection.knownSessions.delete(opened.slot.getProviderSessionId()!);
    const result = await host.prompt(sessionId, { input: [{ type: 'text', text: 'hi' }] });
    expect(result.status).toBe('completed');
    // 未绑定 → 先重建绑定（Agent 不认旧号）→ 才发得出去。
    expect(connection.newSessionCalls).toBe(2);
    expect(connection.promptCalls).toHaveLength(1);
  });

  test('同一会话的提示串行：队列在会话对象内', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    const order: string[] = [];
    connection.promptBehavior = async (input) => {
      order.push(`start:${(input.input as any[])[0].text}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`end:${(input.input as any[])[0].text}`);
      return { status: 'completed', content: 'ok' };
    };
    await Promise.all([
      host.prompt(opened.sessionId, { input: [{ type: 'text', text: 'one' }] }),
      host.prompt(opened.sessionId, { input: [{ type: 'text', text: 'two' }] }),
    ]);
    expect(order).toEqual(['start:one', 'end:one', 'start:two', 'end:two']);
  });

  test('Agent 发来的请求不排队，把当前这一轮挂起等答复', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    const sessionId = opened.sessionId;
    let finishTurn: (() => void) | null = null;
    connection.promptBehavior = () =>
      new Promise<PromptReply>((resolve) => {
        finishTurn = () => resolve({ status: 'completed', content: 'done' });
      });
    const pending = host.prompt(sessionId, { input: [{ type: 'text', text: 'work' }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    connection.emit({
      kind: 'request',
      method: 'session/request_permission',
      requestId: 77,
      sessionId: opened.slot.getProviderSessionId()!,
      params: { sessionId: opened.slot.getProviderSessionId() },
    });
    // 请求不排队：当前这一轮被挂起等用户答复，不算 Agent 沉默。
    expect(opened.slot.getPhase()).toBe('awaiting_reply');
    expect(opened.slot.pendingRequestList().map((r) => r.requestId)).toEqual([77]);
    await host.answerRequest(sessionId, 77, { outcome: 'selected' });
    expect(opened.slot.getPhase()).toBe('prompting');
    finishTurn?.();
    await pending;
  });

  test('释放：槽位消失、账本保留；提示中断', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    const sessionId = opened.sessionId;
    connection.emit({
      method: 'session/update',
      sessionId: opened.slot.getProviderSessionId()!,
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: '部分输出' } } },
      textChunk: true,
    });
    await host.release(sessionId, 'idle');
    expect(host.state(sessionId)).toBeNull();
    expect(host.pullEvents(sessionId, 0).entries.length).toBeGreaterThan(0);
    await expect(host.prompt(sessionId, { input: [] })).rejects.toThrow('session_not_open');
  });

  test('事件的增量拉取是游标式：无长轮询等待', async () => {
    const { host, connection } = await makeHost();
    const opened = await host.openSession(createInput);
    const sessionId = opened.sessionId;
    const providerSessionId = opened.slot.getProviderSessionId()!;
    connection.emit({ method: 'session/update', sessionId: providerSessionId, params: {} });
    const first = host.pullEvents(sessionId, 0);
    expect(first.entries.length).toBeGreaterThan(0);
    // 同一个游标再拉一次立刻返回空（不等待）。
    const second = host.pullEvents(sessionId, first.cursor);
    expect(second.entries).toEqual([]);
    expect(second.cursor).toBe(first.cursor);
    connection.emit({ method: 'session/update', sessionId: providerSessionId, params: {} });
    expect(host.pullEvents(sessionId, first.cursor).entries).toHaveLength(1);
  });
});
