import { afterEach, describe, expect, test } from 'bun:test';
import { agentsApi } from '../../web/modern/src/services/api.ts';
import {
  compressAgentContextPanel,
  getContextPanelViewState,
  loadAgentContextPanel,
} from '../../web/modern/src/components/agents/AgentDetailModal.tsx';

const originalFetch = globalThis.fetch;

const createPanel = (overrides = {}) => ({
  ok: true,
  agentId: 'agent-1',
  context: {
    usedTokens: 820,
    maxTokens: 1000,
    usagePercent: 0.82,
    usagePercentDisplay: 82,
    status: 'warning',
    recommendCompression: true,
    thresholds: {
      warning: 0.7,
      critical: 0.9,
      hardLimit: 0.95,
    },
    tokenUsage: {
      promptTokens: 700,
      completionTokens: 120,
      totalTokens: 820,
      updatedAt: 1783126800000,
    },
  },
  history: {
    messageCount: 6,
    messagesByRole: { user: 3, assistant: 3 },
    hasToolCalls: false,
    firstMessageTime: '2026-07-04T01:00:00.000Z',
    lastMessageTime: '2026-07-04T01:10:00.000Z',
    summaries: [],
  },
  memory: {
    available: true,
    entries: [
      {
        id: 'projects.md',
        title: 'projects',
        filename: 'projects.md',
        size: 128,
        updatedAt: '2026-07-04T01:00:00.000Z',
      },
    ],
  },
  ...overrides,
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('M1-005 context memory panel web behavior', () => {
  test('API service calls context panel and compression endpoints with encoded agent id', async () => {
    const calls = [];
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify(createPanel()), { status: 200 });
    };

    await agentsApi.getContextPanel('agent/with space');
    await agentsApi.compressContext('agent/with space', {
      summary: 'safe summary',
      keepRecentCount: 5,
    });

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toEndWith('/agent/agent%2Fwith%20space/context');
    expect(calls[0].options.method).toBeUndefined();
    expect(calls[1].url).toEndWith('/agent/agent%2Fwith%20space/context/compress');
    expect(calls[1].options.method).toBe('POST');
    expect(JSON.parse(calls[1].options.body)).toEqual({
      summary: 'safe summary',
      keepRecentCount: 5,
    });
  });

  test('view state helper covers loading, error, success, and empty panel states', () => {
    expect(getContextPanelViewState(true, null, null)).toBe('loading');
    expect(getContextPanelViewState(false, 'failed', null)).toBe('error');
    expect(getContextPanelViewState(false, null, createPanel())).toBe('success');
    expect(getContextPanelViewState(false, null, null)).toBe('empty');
  });

  test('load helper returns panel on success and error message on failed API response', async () => {
    const panel = createPanel();
    const success = await loadAgentContextPanel('agent-1', {
      getContextPanel: async () => ({ success: true, data: panel }),
      compressContext: async () => {
        throw new Error('not used');
      },
    });
    expect(success).toEqual({ panel, error: null });

    const failed = await loadAgentContextPanel('agent-1', {
      getContextPanel: async () => ({ success: false, error: 'network_down' }),
      compressContext: async () => {
        throw new Error('not used');
      },
    });
    expect(failed).toEqual({ panel: null, error: 'network_down' });
  });

  test('compress helper posts safe summary, returns completion message, and refreshes panel', async () => {
    const refreshedPanel = createPanel({
      context: {
        ...createPanel().context,
        usedTokens: 220,
        usagePercent: 0.22,
        usagePercentDisplay: 22,
        status: 'normal',
        recommendCompression: false,
      },
    });
    const payloads = [];
    const result = await compressAgentContextPanel(
      'agent-1',
      {
        compressContext: async (_agentId, payload) => {
          payloads.push(payload);
          return {
            success: true,
            data: {
              agentId: 'agent-1',
              compressed: true,
              originalCount: 6,
              newCount: 3,
              keepRecentCount: 10,
              message: '上下文压缩完成',
            },
          };
        },
        getContextPanel: async () => ({
          success: true,
          data: refreshedPanel,
        }),
      },
      () => new Date('2026-07-04T02:00:00.000Z')
    );

    expect(payloads).toEqual([
      {
        summary: '用户于 2026-07-04T02:00:00.000Z 手动压缩历史上下文，保留最近消息和关键管理摘要。',
        keepRecentCount: 10,
      },
    ]);
    expect(result).toEqual({
      panel: refreshedPanel,
      message: '上下文压缩完成',
      error: null,
    });
  });

  test('compress helper surfaces API errors without refreshing context panel', async () => {
    let refreshCount = 0;
    const result = await compressAgentContextPanel('agent-1', {
      compressContext: async () => ({
        success: false,
        error: 'invalid_summary',
      }),
      getContextPanel: async () => {
        refreshCount += 1;
        return { success: true, data: createPanel() };
      },
    });

    expect(result).toEqual({
      panel: null,
      message: null,
      error: 'invalid_summary',
    });
    expect(refreshCount).toBe(0);
  });
});
