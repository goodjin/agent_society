import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ConversationManager } from '../../src/platform/services/conversation/conversation_manager.ts';

describe('Structured conversation store', () => {
  let tempDir;

  beforeEach(async () => {
    tempDir = path.resolve(process.cwd(), `test/.tmp/structured_conv_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  test('persists and restores messages with turns, contextRecords, and compressionSummaries', async () => {
    const manager = new ConversationManager({ conversationsDir: tempDir });
    const agentId = 'agent-structured';
    const conv = manager.ensureConversation(agentId, 'system prompt');
    conv.push({ role: 'user', content: 'hello' });
    manager.updateTokenUsage(agentId, { promptTokens: 12, completionTokens: 3, totalTokens: 15 });
    manager.addContextRecords(agentId, [
      {
        id: 'record-1',
        turnId: 'turn-1',
        agentId,
        taskId: 'task-1',
        kind: 'user_input',
        source: { type: 'user', id: 'user' },
        content: 'hello'
      }
    ]);
    manager.addConversationTurn(agentId, {
      id: 'turn-1',
      agentId,
      taskId: 'task-1',
      outcome: 'replied',
      recordIds: ['record-1']
    });
    manager.addCompressionSummaries(agentId, {
      id: 'summary-1',
      agentId,
      range: { startTurnId: 'turn-1', endTurnId: 'turn-1' },
      content: 'summary'
    });

    const saveResult = await manager.persistConversationNow(agentId);
    expect(saveResult.ok).toBe(true);

    const raw = JSON.parse(await readFile(path.join(tempDir, `${agentId}.json`), 'utf8'));
    expect(raw.messages).toHaveLength(2);
    expect(raw.turns).toHaveLength(1);
    expect(raw.contextRecords).toHaveLength(1);
    expect(raw.compressionSummaries).toHaveLength(1);
    expect(raw.tokenUsage.totalTokens).toBe(15);

    const loaded = new ConversationManager({ conversationsDir: tempDir });
    const loadResult = await loaded.loadAllConversations();
    expect(loadResult).toMatchObject({ loaded: 1, errors: [] });
    expect(loaded.getConversation(agentId)).toHaveLength(2);
    expect(loaded.getConversationTurns(agentId)).toHaveLength(1);
    expect(loaded.getContextRecords(agentId)).toHaveLength(1);
    expect(loaded.getCompressionSummaries(agentId)).toHaveLength(1);
  });

  test('loads legacy message-only files with empty structured fields', async () => {
    const agentId = 'legacy-agent';
    await writeFile(
      path.join(tempDir, `${agentId}.json`),
      JSON.stringify({
        agentId,
        messages: [
          { role: 'system', content: 'system prompt' },
          { role: 'user', content: 'legacy hello' }
        ],
        updatedAt: new Date().toISOString()
      }, null, 2),
      'utf8'
    );

    const manager = new ConversationManager({ conversationsDir: tempDir });
    const loadResult = await manager.loadAllConversations();

    expect(loadResult.loaded).toBe(1);
    expect(loadResult.errors).toEqual([]);
    expect(manager.getConversation(agentId)).toHaveLength(2);
    expect(manager.getConversationTurns(agentId)).toEqual([]);
    expect(manager.getContextRecords(agentId)).toEqual([]);
    expect(manager.getCompressionSummaries(agentId)).toEqual([]);
  });

  test('filters context records by kind, turnId, taskId, and source.type', () => {
    const manager = new ConversationManager();
    const agentId = 'agent-filter';
    manager.addContextRecords(agentId, [
      {
        id: 'record-user',
        turnId: 'turn-1',
        taskId: 'task-1',
        kind: 'user_input',
        source: { type: 'user', id: 'user' },
        content: 'user'
      },
      {
        id: 'record-tool',
        turnId: 'turn-1',
        taskId: 'task-1',
        kind: 'tool_observation',
        source: { type: 'agent', id: 'agent-a' },
        content: 'tool'
      },
      {
        id: 'record-agent',
        turnId: 'turn-2',
        taskId: 'task-2',
        kind: 'agent_input',
        source: { type: 'agent', id: 'agent-b' },
        content: 'agent'
      }
    ]);

    expect(manager.getContextRecords(agentId, { kind: 'user_input' }).map(record => record.id)).toEqual(['record-user']);
    expect(manager.getContextRecords(agentId, { turnId: 'turn-1' }).map(record => record.id)).toEqual(['record-user', 'record-tool']);
    expect(manager.getContextRecords(agentId, { taskId: 'task-2' }).map(record => record.id)).toEqual(['record-agent']);
    expect(manager.getContextRecords(agentId, { sourceType: 'agent' }).map(record => record.id)).toEqual(['record-tool', 'record-agent']);
    expect(manager.getContextRecords(agentId, { source: { type: 'user' } }).map(record => record.id)).toEqual(['record-user']);
  });
});
