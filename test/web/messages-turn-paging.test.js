import { describe, expect, test } from 'bun:test';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

/**
 * 聊天区会话级分页契约：
 * GET /api/messages?view=structured&turnLimit=N&turnOffset=M
 * - 轮次窗口从最新一端向前取
 * - 附带 turnPagination {total, limit, offset, hasMore}
 * - records / compressionSummaries 只保留可见轮次相关数据
 * - 不传 turnLimit 时保持旧行为（返回全部轮次）
 */

function createJsonResponseCapture() {
  const capture = { statusCode: null, headers: {}, body: '' };
  return {
    capture,
    res: {
      setHeader(name, value) {
        capture.headers[name] = value;
      },
      writeHead(statusCode) {
        capture.statusCode = statusCode;
      },
      end(body) {
        capture.body = body;
      },
    },
  };
}

function createServerWithTurns(turnCount) {
  const turns = [];
  const records = [];
  for (let index = 1; index <= turnCount; index += 1) {
    const turnId = `turn-${String(index).padStart(3, '0')}`;
    turns.push({
      id: turnId,
      agentId: 'root',
      taskId: 'task-1',
      startedAt: new Date(Date.UTC(2026, 6, 4, 5, 0, index)).toISOString(),
      outcome: 'replied',
    });
    records.push({
      id: `record-${String(index).padStart(3, '0')}`,
      turnId,
      agentId: 'root',
      taskId: 'task-1',
      kind: 'user_input',
      role: 'user',
      source: { type: 'user', id: 'user' },
      sequence: index,
      content: `内容 ${index}`,
      payload: {},
      metadata: {},
      references: {},
      createdAt: new Date(Date.UTC(2026, 6, 4, 5, 0, index)).toISOString(),
    });
  }

  return new HTTPServer({
    society: {
      runtime: {
        _conversationManager: {
          _turns: new Map([['root', true]]),
          getConversationTurns: () => turns,
          getContextRecords: () => records,
          getCompressionSummaries: () => [
            {
              id: 'summary-all',
              agentId: 'root',
              range: {
                startIndex: 1,
                endIndex: turnCount,
                turnIds: turns.map((turn) => turn.id),
              },
              content: '全部轮次摘要',
              metadata: {},
            },
          ],
        },
      },
    },
  });
}

const requestStructured = async (server, query) => {
  const { capture, res } = createJsonResponseCapture();
  await server._handleGetMessageInspector(
    {
      url: `/api/messages?view=structured&agentId=root&${query}`,
      headers: { host: 'localhost' },
    },
    res
  );
  expect(capture.statusCode).toBe(200);
  return JSON.parse(capture.body);
};

describe('chat turn paging on /api/messages structured view', () => {
  test('turnLimit returns the latest window with pagination info', async () => {
    const server = createServerWithTurns(8);
    const body = await requestStructured(server, 'turnLimit=3');

    expect(body.turns).toHaveLength(3);
    expect(body.turns.map((turn) => turn.id)).toEqual([
      'turn-006',
      'turn-007',
      'turn-008',
    ]);
    expect(body.turnPagination).toEqual({
      total: 8,
      limit: 3,
      offset: 0,
      hasMore: true,
    });
    // records 只保留可见轮次的数据
    expect(body.records.map((record) => record.turnId)).toEqual([
      'turn-006',
      'turn-007',
      'turn-008',
    ]);
    // 摘要按可见轮次过滤（此处范围覆盖全部轮次，仍有交集，保留）
    expect(body.compressionSummaries).toHaveLength(1);
  });

  test('turnOffset walks backwards for load-more without overlap', async () => {
    const server = createServerWithTurns(8);
    const firstPage = await requestStructured(server, 'turnLimit=3');
    const secondPage = await requestStructured(server, 'turnLimit=3&turnOffset=3');
    const lastPage = await requestStructured(server, 'turnLimit=3&turnOffset=6');

    expect(secondPage.turns.map((turn) => turn.id)).toEqual([
      'turn-003',
      'turn-004',
      'turn-005',
    ]);
    expect(secondPage.turnPagination).toEqual({
      total: 8,
      limit: 3,
      offset: 3,
      hasMore: true,
    });
    expect(lastPage.turns.map((turn) => turn.id)).toEqual([
      'turn-001',
      'turn-002',
    ]);
    expect(lastPage.turnPagination).toEqual({
      total: 8,
      limit: 3,
      offset: 6,
      hasMore: false,
    });

    const seen = new Set();
    for (const page of [firstPage, secondPage, lastPage]) {
      for (const turn of page.turns) {
        expect(seen.has(turn.id)).toBe(false);
        seen.add(turn.id);
      }
    }
    expect(seen.size).toBe(8);
  });

  test('oversized offset yields empty window and hasMore=false', async () => {
    const server = createServerWithTurns(4);
    const body = await requestStructured(server, 'turnLimit=3&turnOffset=10');

    expect(body.turns).toHaveLength(0);
    expect(body.records).toHaveLength(0);
    expect(body.turnPagination).toEqual({
      total: 4,
      limit: 3,
      offset: 10,
      hasMore: false,
    });
  });

  test('without turnLimit the legacy behaviour returns all turns', async () => {
    const server = createServerWithTurns(5);
    const body = await requestStructured(server, 'taskId=task-1');

    expect(body.turns).toHaveLength(5);
    expect(body.turnPagination).toBeUndefined();
  });
});
