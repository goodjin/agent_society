import { afterEach, describe, expect, test, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { JsonRpcPeer, JsonRpcError } from '../../src/platform/services/llm/backends/json_rpc_peer.ts';
import { serializeErrorDetails, normalizeErrorNotification } from '../../src/platform/utils/error_details.ts';
import { formatMessageForAgent } from '../../src/platform/utils/message/message_formatter.ts';
import { RuntimeLlm } from '../../src/platform/runtime/runtime_llm.ts';
import { LlmHandler } from '../../src/platform/runtime/llm_handler.ts';

afterEach(() => vi.useRealTimers());

describe('model-facing error diagnostics', () => {
  test('preserves provider code/data and the originating RPC request', async () => {
    const readable = new PassThrough();
    const peer = new JsonRpcPeer({ readable, writable: new PassThrough() });
    const result = peer.request('session/new').catch(error => error);
    readable.write(JSON.stringify({ id: 1, error: {
      code: -32603, message: 'Internal error', data: { reason: 'session_limit', limit: 4, requestId: 'provider-id' },
    } }) + '\n');
    const details = serializeErrorDetails(await result);
    expect(details).toMatchObject({ name: 'JsonRpcError', message: 'Internal error', code: -32603,
      method: 'session/new', requestId: 1, data: { reason: 'session_limit', limit: 4, requestId: 'provider-id' } });
    expect(details.stack).toContain('Internal error');
    peer.close();
  });

  test('RPC timeouts preserve their method, request ID and actual timeout', async () => {
    vi.useFakeTimers();
    const peer = new JsonRpcPeer({ readable: new PassThrough(), writable: new PassThrough() });
    const result = peer.request('session/prompt', {}, { timeoutMs: 500 }).catch(error => error);
    await vi.advanceTimersByTimeAsync(500);
    expect(serializeErrorDetails(await result)).toMatchObject({ code: -32001,
      method: 'session/prompt', requestId: 1, data: { method: 'session/prompt', timeoutMs: 500 } });
    peer.close();
  });

  test('Error causes survive JSON serialization and cycles cannot break notification delivery', () => {
    const provider = new JsonRpcError('Internal error', -32603, { reason: 'model unavailable', apiKey: 'secret-key' });
    const wrapper = new Error('session_restore_failed', { cause: provider });
    (provider as any).loop = wrapper;
    const details = JSON.parse(JSON.stringify(serializeErrorDetails(wrapper, { stage: 'recovering' })));
    expect(details.cause).toMatchObject({ code: -32603, data: { reason: 'model unavailable', apiKey: '[redacted]' }, loop: '[Circular]' });
    expect(details.context.stage).toBe('recovering');
    expect(details.stack).toContain('session_restore_failed');
  });

  test('root and worker model prompts keep diagnostics even if an error also has a text field', () => {
    const payload = { kind: 'error', text: 'Internal error', ...normalizeErrorNotification({
      message: 'Internal error', error: new JsonRpcError('Internal error', -32603, { reason: 'session_limit' }),
    }) };
    const message = { from: 'child', to: 'root', taskId: 'task', payload };
    const llm = new RuntimeLlm({});
    for (const content of [
      formatMessageForAgent(message, { role: 'worker' }),
      llm.formatMessageForLlm({ agent: { id: 'root' } }, message),
    ]) {
      expect(content).toContain('session_limit');
      expect(content).toContain('-32603');
      expect(content).toContain('errorDetails');
    }
  });

  test.each([RuntimeLlm, LlmHandler])('both notification paths deliver serializable details to the parent and chat history', Handler => {
    const stored: any[] = [], sent: any[] = [];
    const runtime = {
      _agentMetaById: new Map([['child', { parentAgentId: 'parent' }]]),
      _agents: new Map([['parent', {}]]), _emitError: vi.fn(),
      _storeErrorMessageCallback: (message: any) => stored.push(message),
      bus: { send: (message: any) => sent.push(message) },
      log: { info: vi.fn(), debug: vi.fn(), error: vi.fn() },
    };
    // The notification method needs no initialized inference machinery.
    Handler.prototype.sendErrorNotificationToParent.call({ runtime }, 'child', { id: 'original', taskId: 'task' }, {
      errorType: 'llm_call_failed', message: 'failed',
      error: new JsonRpcError('Internal error', -32603, { reason: 'session_limit' }),
    });
    expect(sent).toHaveLength(1);
    expect(stored[0].payload).toEqual(sent[0].payload);
    expect(JSON.parse(JSON.stringify(sent[0].payload))).toMatchObject({
      originalMessageId: 'original', taskId: 'task',
      errorDetails: { name: 'JsonRpcError', code: -32603, data: { reason: 'session_limit' } },
    });
  });
});
