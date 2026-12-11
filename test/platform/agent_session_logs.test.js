import { describe, expect, test } from 'bun:test';
import { ConversationManager } from '../../src/platform/services/conversation/conversation_manager.ts';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

function createJsonResponseCapture() {
  const capture = {
    statusCode: null,
    headers: {},
    body: '',
  };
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

function createManagerWithSession() {
  const manager = new ConversationManager();
  manager.addConversationTurn('root', {
    id: 'turn-1',
    agentId: 'root',
    taskId: 'task-1',
    sequence: 1,
    outcome: 'replied',
    startedAt: '2026-07-04T01:00:00.000Z',
    closedAt: '2026-07-04T01:00:01.000Z',
  });
  manager.addContextRecords('root', [
    {
      id: 'record-1',
      turnId: 'turn-1',
      agentId: 'root',
      taskId: 'task-1',
      kind: 'user_input',
      role: 'user',
      source: { type: 'user' },
      sequence: 1,
      content: '用户要求拆分日志',
      metadata: { apiKey: 'sk-secret' },
      raw: { content: 'RAW_SECRET_CONTENT', token: 'secret-token' },
    },
    {
      id: 'record-2',
      turnId: 'turn-1',
      agentId: 'root',
      taskId: 'task-1',
      kind: 'assistant_reply',
      role: 'assistant',
      source: { type: 'llm' },
      sequence: 2,
      content: '已完成',
    },
  ]);
  manager.addCompressionSummaries('root', {
    id: 'summary-1',
    agentId: 'root',
    rangeKey: '1-1',
    range: { startIndex: 1, endIndex: 1, turnIds: ['turn-1'] },
    content: '第 1 轮摘要',
    metadata: { token: 'summary-token' },
  });
  return manager;
}

describe('agent session logs', () => {
  test('conversation manager exposes immutable agent session summaries and details', () => {
    const manager = createManagerWithSession();

    const duplicateTurn = manager.addConversationTurn('root', {
      id: 'turn-1',
      agentId: 'root',
      taskId: 'task-1',
      sequence: 99,
      outcome: 'failed',
    });
    const duplicateRecords = manager.addContextRecords('root', {
      id: 'record-1',
      turnId: 'turn-1',
      agentId: 'root',
      taskId: 'task-1',
      kind: 'tool_observation',
      sequence: 99,
      content: 'should not overwrite',
    });

    expect(duplicateTurn.sequence).toBe(1);
    expect(duplicateRecords).toEqual([]);
    expect(manager.getConversationTurns('root')).toHaveLength(1);
    expect(manager.getContextRecords('root')).toHaveLength(2);

    const summaries = manager.getAgentSessionLogSummaries();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      sessionId: 'root::task-1',
      agentId: 'root',
      taskId: 'task-1',
      turnCount: 1,
      recordCount: 2,
      compressionSummaryCount: 1,
      lastOutcome: 'replied',
    });

    const detail = manager.getAgentSessionLogDetail('root::task-1');
    expect(detail.turns).toHaveLength(1);
    expect(detail.records.map((record) => record.id)).toEqual(['record-1', 'record-2']);
    expect(detail.compressionSummaries).toHaveLength(1);
  });

  test('HTTP agent session log endpoints return sanitized list and detail payloads', async () => {
    const manager = createManagerWithSession();
    const server = new HTTPServer({
      society: {
        runtime: {
          _conversationManager: manager,
        },
      },
    });

    const listCapture = createJsonResponseCapture();
    await server._handleGetAgentSessionLogs(
      {
        url: '/api/logs/agent-sessions?agentId=root',
        headers: { host: 'localhost' },
      },
      listCapture.res
    );
    const listBody = JSON.parse(listCapture.capture.body);

    expect(listCapture.capture.statusCode).toBe(200);
    expect(listBody.sessions).toHaveLength(1);
    expect(listBody.sessions[0].sessionId).toBe('root::task-1');

    const detailCapture = createJsonResponseCapture();
    await server._handleGetAgentSessionLogDetail(
      {
        url: '/api/logs/agent-sessions/root%3A%3Atask-1',
        headers: { host: 'localhost' },
      },
      detailCapture.res,
      'root::task-1'
    );
    const detailBody = JSON.parse(detailCapture.capture.body);
    const serialized = JSON.stringify(detailBody);

    expect(detailCapture.capture.statusCode).toBe(200);
    expect(detailBody.turns[0].records).toHaveLength(2);
    expect(serialized).not.toContain('sk-secret');
    expect(serialized).not.toContain('RAW_SECRET_CONTENT');
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('summary-token');
    expect(detailBody.turns[0].records[0].metadata.apiKey).toBe('[redacted]');
    expect(detailBody.turns[0].records[0].raw.content).toBe('[redacted]');
  });
});
