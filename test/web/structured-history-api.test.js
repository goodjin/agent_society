import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';
import { normalizeStructuredMessagesPayload } from '../../web/modern/src/services/api.ts';
import {
  getContextRecordAlignment,
  getContextRecordTitle,
  getRecordDisplayContent,
} from '../../web/modern/src/components/messages/StructuredConversationHistory.tsx';

const componentPath = 'web/modern/src/components/messages/StructuredConversationHistory.tsx';
const bubblePath = 'web/modern/src/components/messages/MessageBubble.tsx';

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

describe('sch-004 structured history API and web contract', () => {
  test('structured message endpoint keeps legacy messages and returns turns with records', async () => {
    const server = new HTTPServer({
      society: {
        runtime: {
          _conversationManager: {
            _turns: new Map([['root', true]]),
            getConversationTurns: (agentId) =>
              agentId === 'root'
                ? [
                    {
                      id: 'turn-1',
                      agentId: 'root',
                      taskId: 'task-1',
                      startedAt: '2026-07-04T05:00:00.000Z',
                      endedAt: '2026-07-04T05:00:01.000Z',
                      outcome: 'replied',
                      recordIds: ['record-1'],
                    },
                  ]
                : [],
            getContextRecords: (agentId) =>
              agentId === 'root'
                ? [
                    {
                      id: 'record-1',
                      turnId: 'turn-1',
                      agentId: 'root',
                      taskId: 'task-1',
                      kind: 'user_input',
                      role: 'user',
                      source: { type: 'user', id: 'user' },
                      sequence: 1,
                      content: '生成计划',
                      payload: { kind: 'user_message', text: '生成计划' },
                      metadata: { channel: 'web', apiKey: 'sk-test-secret' },
                      references: { messageId: 'message-1' },
                    },
                  ]
                : [],
            getCompressionSummaries: () => [],
          },
        },
      },
    });
    server._messagesByTaskId.set('task-1', [
      {
        id: 'message-1',
        from: 'user',
        to: 'root',
        taskId: 'task-1',
        payload: { content: '生成计划' },
        timestamp: '2026-07-04T05:00:00.000Z',
      },
    ]);

    const { capture, res } = createJsonResponseCapture();
    await server._handleGetMessageInspector(
      {
        url: '/api/messages?view=structured&agentId=root&taskId=task-1',
        headers: { host: 'localhost' },
      },
      res
    );
    const body = JSON.parse(capture.body);

    expect(capture.statusCode).toBe(200);
    expect(body.messages).toHaveLength(1);
    expect(body.structured).toMatchObject({
      available: true,
      source: 'conversation_manager',
    });
    expect(body.turns).toHaveLength(1);
    expect(body.turns[0].records).toHaveLength(1);
    expect(body.turns[0].records[0]).toMatchObject({
      id: 'record-1',
      kind: 'user_input',
      payload: { kind: 'user_message', text: '[redacted]' },
      metadata: { channel: 'web', apiKey: '[redacted]' },
      references: { messageId: 'message-1' },
    });
    expect(body.turns[0].records[0].raw).toMatchObject({
      id: 'record-1',
      content: '[redacted]',
    });
    expect(JSON.stringify(body)).not.toContain('sk-test-secret');
    expect(JSON.stringify(body)).not.toContain('"text":"生成计划"');
  });

  test('structured message endpoint sanitizes raw payload artifact bodies and secrets', async () => {
    const server = new HTTPServer({
      society: {
        runtime: {
          _conversationManager: {
            _turns: new Map([['root', true]]),
            getConversationTurns: () => [
              {
                id: 'turn-raw',
                agentId: 'root',
                taskId: 'task-raw',
                startedAt: '2026-07-04T05:00:00.000Z',
              },
            ],
            getContextRecords: () => [
              {
                id: 'record-raw',
                turnId: 'turn-raw',
                agentId: 'root',
                taskId: 'task-raw',
                kind: 'tool_observation',
                role: 'tool',
                source: { type: 'tool', id: 'call-1' },
                sequence: 1,
                content: '工具返回摘要',
                payload: {
                  artifact: {
                    id: 'artifact-1',
                    body: 'FULL_ARTIFACT_BODY',
                  },
                  authorization: 'Bearer real-token',
                  safeName: 'read_file',
                },
                raw: {
                  content: 'RAW_RECORD_CONTENT',
                  apiKey: 'sk-real-secret',
                },
              },
            ],
            getCompressionSummaries: () => [
              {
                id: 'summary-raw',
                agentId: 'root',
                range: { startIndex: 1, endIndex: 1, turnIds: ['turn-raw'] },
                content: '历史摘要',
                metadata: { token: 'summary-token', rangeType: 'closed' },
              },
            ],
          },
        },
      },
    });

    const { capture, res } = createJsonResponseCapture();
    await server._handleGetMessageInspector(
      {
        url: '/api/messages?view=structured&agentId=root&taskId=task-raw',
        headers: { host: 'localhost' },
      },
      res
    );
    const body = JSON.parse(capture.body);
    const serialized = JSON.stringify(body);

    expect(serialized).not.toContain('FULL_ARTIFACT_BODY');
    expect(serialized).not.toContain('Bearer real-token');
    expect(serialized).not.toContain('sk-real-secret');
    expect(serialized).not.toContain('summary-token');
    expect(body.turns[0].records[0].payload).toMatchObject({
      artifact: { id: 'artifact-1', body: '[redacted]' },
      authorization: '[redacted]',
      safeName: 'read_file',
    });
    expect(body.turns[0].records[0].raw).toMatchObject({
      content: '[redacted]',
      apiKey: '[redacted]',
    });
    expect(body.compressionSummaries[0].metadata).toMatchObject({
      token: '[redacted]',
      rangeType: 'closed',
    });
  });

  test('frontend normalization preserves payload and raw structured record data', () => {
    const payload = normalizeStructuredMessagesPayload({
      messages: [],
      structured: { available: true, source: 'conversation_manager' },
      turns: [
        {
          id: 'turn-1',
          records: [
            {
              id: 'record-1',
              kind: 'tool_execution_summary',
              content: '{"ok":true}',
              semanticDescription: '调用 read_file 读取计划文档。',
              payload: { name: 'read_file' },
              raw: { original: true },
              metadata: { toolName: 'read_file' },
              references: { toolCallId: 'call-1' },
            },
          ],
        },
      ],
    });

    const record = payload.turns[0].records[0];
    expect(record.payload).toMatchObject({ name: 'read_file' });
    expect(record.raw).toMatchObject({ original: true });
    expect(record.metadata.toolName).toBe('read_file');
    expect(record.references.toolCallId).toBe('call-1');
  });

  test('alignment and display rules map user and agent right, model tool system history left', () => {
    expect(getContextRecordAlignment('user_input')).toBe('right');
    expect(getContextRecordAlignment('agent_input')).toBe('right');
    for (const kind of [
      'assistant_reply',
      'assistant_reasoning',
      'tool_execution_summary',
      'history_summary',
      'context_status',
      'runtime_guardrail',
      'system_prompt',
      'task_state',
    ]) {
      expect(getContextRecordAlignment(kind)).toBe('left');
    }

    expect(getContextRecordTitle('user_input')).toBe('用户输入');
    expect(getContextRecordTitle('tool_execution_summary')).toBe('工具执行过程');
    expect(
      getRecordDisplayContent({
        kind: 'tool_execution_summary',
        semanticDescription: '调用工具完成读取。',
        content: '{"raw":true}',
      })
    ).toBe('调用工具完成读取。');
  });

  test('record bubbles expose copy and detail controls with bounded overflow content', async () => {
    const source = await readFile(componentPath, 'utf8');
    const bubbleSource = await readFile(bubblePath, 'utf8');

    // 气泡右上角悬浮操作：复制 + 查看详情（详情在气泡内容里切换展示）
    expect(bubbleSource).toContain('data-action="copy"');
    expect(bubbleSource).toContain('data-action="detail"');
    expect(bubbleSource).toContain('data-testid="bubble-detail"');
    // 内容区域有滚动上限，避免超长内容撑爆气泡
    expect(bubbleSource).toContain('ws-bubble-content ws-scroll');
    // 摘要轮次标题仍然保留
    expect(source).toContain('第 ${start}-${end} 轮摘要');
  });
});
