import { afterEach, describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { messagesApi } from '../../web/modern/src/services/api.ts';
import { sortWorkspaceAgents } from '../../web/modern/src/utils/workspace.ts';

const workspacePath = 'web/modern/src/pages/Workspace.tsx';

describe('workspace default session entry', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('sorts root agent before every other session entry', () => {
    const sorted = sortWorkspaceAgents([
      { id: 'worker-b', name: 'Worker B', role: 'engineer', status: 'idle' },
      { id: 'user', name: 'User', role: 'user', status: 'active' },
      { id: 'root', name: 'Root', role: 'root', status: 'active' },
      { id: 'worker-a', name: 'Worker A', role: 'engineer', status: 'idle' },
    ]);

    expect(sorted.map((agent) => agent.id)).toEqual(['root', 'user', 'worker-a', 'worker-b']);
  });

  test('keeps root pinned and orders the rest by most recent activity', () => {
    const sorted = sortWorkspaceAgents([
      { id: 'worker-old', name: 'Old', role: 'worker', status: 'idle', lastActiveTime: '2026-09-01T00:00:00.000Z' },
      { id: 'user', name: 'User', role: 'user', status: 'active', lastActiveTime: '2026-09-02T00:00:00.000Z' },
      { id: 'worker-new', name: 'New', role: 'worker', status: 'active', lastActiveTime: '2026-09-10T00:00:00.000Z' },
      { id: 'root', name: 'Root', role: 'root', status: 'active', lastActiveTime: '2026-08-01T00:00:00.000Z' },
      { id: 'worker-none', name: 'None', role: 'worker', status: 'idle', lastActiveTime: '' },
    ]);

    expect(sorted.map((agent) => agent.id)).toEqual([
      'root',
      'worker-new',
      'user',
      'worker-old',
      'worker-none',
    ]);
  });

  test('workspace renders a chat input bound to the selected agent session', async () => {
    const source = await readFile(workspacePath, 'utf8');

    expect(source).toContain("useState('root')");
    expect(source).toContain('sortWorkspaceAgents');
    expect(source).toContain('messagesApi.send');
    expect(source).toContain('向 ${selectedAgent?.name ?? selectedAgentId} 发送消息');
    expect(source).toContain('setDraftMessage');
    expect(source).toContain('await loadMessages(selectedAgentId)');
  });

  test('message send API posts semantic chat payloads to /api/send', async () => {
    const requests = [];
    globalThis.fetch = async (url, options = {}) => {
      requests.push({ url: String(url), options });
      return new Response(
        JSON.stringify({
          ok: true,
          messageId: 'message-1',
          taskId: 'task-1',
          to: 'root',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const response = await messagesApi.send({
      to: 'root',
      content: '继续处理',
      taskId: 'task-1',
    });

    expect(response.success).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('/api/send');
    expect(requests[0].options.method).toBe('POST');
    expect(JSON.parse(String(requests[0].options.body))).toEqual({
      agentId: 'root',
      text: '继续处理',
      taskId: 'task-1',
    });
  });
});
