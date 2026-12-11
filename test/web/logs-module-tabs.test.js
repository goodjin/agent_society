import { afterEach, describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import {
  logsApi,
  normalizeAgentSessionLogDetail,
  normalizeAgentSessionLogsPayload,
} from '../../web/modern/src/services/api.ts';

const pagePath = 'web/modern/src/pages/MonitoringPage.tsx';
const hookPath = 'web/modern/src/hooks/useDashboard.ts';

describe('logs module tabs and API contract', () => {
  afterEach(() => {
    delete globalThis.fetch;
  });

  test('monitoring logs page exposes agent session and system log tabs', async () => {
    const page = await readFile(pagePath, 'utf8');
    const hooks = await readFile(hookPath, 'utf8');

    expect(page).toContain('智能体会话日志');
    expect(page).toContain('系统日志流');
    expect(page).toContain("setActiveTab('agent-session')");
    expect(page).toContain("setActiveTab('system')");
    expect(page).toContain('<StructuredConversationHistory');
    expect(hooks).toContain('useAgentSessionLogs');
    expect(hooks).toContain('useAgentSessionLogDetail');
    expect(hooks).toContain('/api/system/logs?limit=');
  });

  test('agent session log API helpers call split log endpoints', async () => {
    const requested = [];
    globalThis.fetch = async (url) => {
      requested.push(String(url));
      const body = String(url).includes('/logs/agent-sessions/root%3A%3Atask-1')
        ? {
            session: { sessionId: 'root::task-1', agentId: 'root', turnCount: 1 },
            turns: [{ id: 'turn-1', records: [] }],
            records: [],
            compressionSummaries: [],
          }
        : {
            sessions: [
              {
                sessionId: 'root::task-1',
                agentId: 'root',
                taskId: 'task-1',
                turnCount: 1,
                recordCount: 2,
                compressionSummaryCount: 0,
              },
            ],
            count: 1,
            total: 1,
          };
      return {
        ok: true,
        json: async () => body,
      };
    };

    const list = await logsApi.getAgentSessions({ search: 'root' });
    const detail = await logsApi.getAgentSessionDetail('root::task-1');

    expect(list.success).toBe(true);
    expect(list.data.sessions[0].sessionId).toBe('root::task-1');
    expect(detail.success).toBe(true);
    expect(detail.data.session.agentId).toBe('root');
    expect(requested[0]).toContain('/logs/agent-sessions?search=root');
    expect(requested[1]).toContain('/logs/agent-sessions/root%3A%3Atask-1');
  });

  test('agent session log normalizers preserve structured detail fields', () => {
    const list = normalizeAgentSessionLogsPayload({
      sessions: [{ sessionId: 'agent-a', agentId: 'agent-a', turnCount: 2 }],
    });
    const detail = normalizeAgentSessionLogDetail({
      session: { sessionId: 'agent-a', agentId: 'agent-a', turnCount: 2 },
      turns: [
        {
          id: 'turn-a',
          records: [
            {
              id: 'record-a',
              kind: 'tool_execution_summary',
              content: '调用了工具 read_file，得到结果。',
              raw: { ok: true },
            },
          ],
        },
      ],
      compressionSummaries: [{ id: 'summary-a', agentId: 'agent-a', content: '摘要' }],
    });

    expect(list.sessions[0].turnCount).toBe(2);
    expect(detail.turns[0].records[0].raw).toMatchObject({ ok: true });
    expect(detail.compressionSummaries[0].content).toBe('摘要');
  });
});
