import { afterEach, describe, expect, test } from 'bun:test';
import {
  hasReplyOutcome,
  isActiveSessionPhase,
  type ReplyWatch,
} from '../../web/modern/src/utils/conversationMonitor';
import { request, messagesApi } from '../../web/modern/src/services/api';
import { getTurnFailureReason } from '../../web/modern/src/components/messages/StructuredConversationHistory';
import { presentError, presentMessage } from '../../web/modern/src/utils/messagePresentation';
import type { StructuredMessagesPayload } from '../../web/modern/src/types';

const watch: ReplyWatch = {
  id: 'pending',
  agentId: 'root',
  messageId: 'sent-message',
  taskId: 'task',
  startedAt: 1000,
  baselineMessageIds: ['old'],
};
const payload = (turns: any[] = [], messages: any[] = [], available = true) =>
  ({
    structured: { available },
    turns,
    messages,
  }) as StructuredMessagesPayload;
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('continuous conversation monitoring', () => {
  test('only the submitted message outcome ends waiting, including late timeout/failure', () => {
    const turn = {
      trigger: { messageId: 'sent-message' },
      outcome: 'failed',
      endedAt: new Date(301000).toISOString(),
    };
    expect(
      hasReplyOutcome(
        watch,
        payload([{ ...turn, trigger: { messageId: 'unrelated-agent-message' } }])
      )
    ).toBe(false);
    expect(hasReplyOutcome(watch, payload([{ ...turn, outcome: undefined }]))).toBe(false);
    for (const outcome of ['replied', 'failed', 'interrupted']) {
      expect(hasReplyOutcome(watch, payload([{ ...turn, outcome }]))).toBe(true);
    }
    expect(
      hasReplyOutcome(watch, payload([{ ...turn, metadata: { fallbackInitiated: true } }]))
    ).toBe(false);
  });

  test('legacy pagination can keep the same count while a new reply arrives', () => {
    const reply = {
      id: 'new',
      from: 'root',
      to: 'user',
      taskId: 'task',
      timestamp: new Date(2000),
    };
    expect(hasReplyOutcome(watch, payload([], [reply], false))).toBe(true);
    expect(hasReplyOutcome(watch, payload([], [{ ...reply, from: 'user' }], false))).toBe(false);
    expect(hasReplyOutcome(watch, payload([], [{ ...reply, to: 'child' }], false))).toBe(false);
    expect(hasReplyOutcome(watch, payload([], [{ ...reply, id: 'old' }], false))).toBe(false);
  });

  test('a refreshed page recognizes ongoing initialization, recovery and prompting', () => {
    for (const phase of [
      'preparing',
      'initializing',
      'creating',
      'prompting',
      'awaiting_reply',
      'recovering',
    ]) {
      expect(isActiveSessionPhase(phase)).toBe(true);
    }
    expect(isActiveSessionPhase('idle')).toBe(false);
  });

  test('provider timeout and restore errors remain verbatim in history and error bubbles', () => {
    for (const error of [
      'Provider turn failed: provider_silence',
      'session_restore_failed: Invalid params: session is already active: original-id',
      'Internal error\nrequest-id: original-id',
    ]) {
      expect(presentError(error)).toBe(error);
      expect(presentMessage(JSON.stringify({ kind: 'error', message: error })).content).toBe(error);
      expect(
        getTurnFailureReason({ metadata: { errorType: 'Error', errorMessage: error } } as any)
      ).toBe(error);
    }
  });

  test('a stuck HTTP request times out and the next poll can recover', async () => {
    globalThis.fetch = ((_url: unknown, options: RequestInit) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(options.signal?.reason), {
          once: true,
        });
      })) as typeof fetch;
    expect(await request('/agent-host/status', {}, 10)).toEqual({
      success: false,
      error: 'request_timeout: GET /agent-host/status exceeded 10 ms',
    });
    globalThis.fetch = (async () => new Response(JSON.stringify({ sessions: [] }))) as typeof fetch;
    expect((await request('/agent-host/status', {}, 10)).success).toBe(true);
  });

  test('plain-text HTTP failures are displayed exactly as returned', async () => {
    const error = 'upstream_timeout\nroot provider did not respond';
    globalThis.fetch = (async () => new Response(error, { status: 504 })) as typeof fetch;
    expect(await request('/messages', {}, 50)).toEqual({ success: false, error });
  });

  test('send errors preserve original JSON diagnostic messages', async () => {
    const error = 'queue_error: root not available';
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error }), { status: 503 })) as typeof fetch;
    expect((await messagesApi.send({ to: 'root', content: '继续' })).error).toBe(error);
  });
});
