import { describe, expect, test } from 'bun:test';
import { TurnCompressionManager } from '../../src/platform/runtime/turn_compression_manager.ts';
import { ConversationManager } from '../../src/platform/services/conversation/conversation_manager.ts';

function seedTurn(manager, agentId, index) {
  const turnId = `turn-${index}`;
  const recordId = `record-${index}`;
  manager.addContextRecords(agentId, {
    id: recordId,
    turnId,
    agentId,
    kind: 'user_input',
    role: 'user',
    source: { type: 'user', id: 'user' },
    sequence: index,
    content: `用户请求 ${index}`,
  });
  manager.addConversationTurn(agentId, {
    id: turnId,
    agentId,
    taskId: 'task-1',
    outcome: 'replied',
    recordIds: [recordId],
    recordCount: 1,
  });
}

function seedTurnWithOutcome(manager, agentId, index, outcome) {
  const turnId = `turn-${index}`;
  const recordId = `record-${index}`;
  manager.addContextRecords(agentId, {
    id: recordId,
    turnId,
    agentId,
    kind: 'user_input',
    role: 'user',
    source: { type: 'user', id: 'user' },
    sequence: index,
    content: `用户请求 ${index}`,
  });
  manager.addConversationTurn(agentId, {
    id: turnId,
    agentId,
    taskId: 'task-1',
    outcome,
    recordIds: [recordId],
    recordCount: 1,
  });
}

function seedTurns(manager, agentId, count, start = 1) {
  for (let index = start; index < start + count; index += 1) {
    seedTurn(manager, agentId, index);
  }
}

describe('TurnCompressionManager', () => {
  test('does not compress 9 turns, compresses 1-10 at 10 turns and 11-20 at 20 turns', async () => {
    const manager = new ConversationManager();
    const agentId = 'agent-compress';
    const calls = [];
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async ({ range, prompt }) => {
        calls.push({ range, prompt });
        return `摘要 ${range.key}`;
      },
      idFactory: (prefix) => `${prefix}-${calls.length + 1}`,
    });

    seedTurns(manager, agentId, 9);
    expect(await compression.maybeCompress(agentId)).toMatchObject({
      compressed: false,
      reason: 'no_complete_uncompressed_range',
    });
    expect(calls).toHaveLength(0);

    seedTurn(manager, agentId, 10);
    const first = await compression.maybeCompress(agentId);
    expect(first).toMatchObject({ compressed: true, range: '1-10' });
    expect(calls).toHaveLength(1);
    expect(calls[0].range).toMatchObject({ startIndex: 1, endIndex: 10, key: '1-10' });
    expect(calls[0].prompt).toContain('压缩范围：turn 1-10');

    seedTurns(manager, agentId, 10, 11);
    const second = await compression.maybeCompress(agentId);
    expect(second).toMatchObject({ compressed: true, range: '11-20' });
    expect(calls).toHaveLength(2);
    expect(calls[1].range).toMatchObject({ startIndex: 11, endIndex: 20, key: '11-20' });
  });

  test('does not regenerate an existing compressed range', async () => {
    const manager = new ConversationManager();
    const agentId = 'agent-dedupe';
    seedTurns(manager, agentId, 10);
    manager.addCompressionSummaries(agentId, {
      id: 'existing-summary',
      agentId,
      rangeKey: '1-10',
      range: { startIndex: 1, endIndex: 10, startTurnId: 'turn-1', endTurnId: 'turn-10' },
      content: '已存在摘要',
    });
    let called = false;
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async () => {
        called = true;
        return '不应生成';
      },
    });

    const result = await compression.maybeCompress(agentId);
    expect(result).toMatchObject({
      compressed: false,
      reason: 'no_complete_uncompressed_range',
    });
    expect(called).toBe(false);
    expect(manager.getCompressionSummaries(agentId)).toHaveLength(1);
  });

  test('writes compression summary and history_summary record without deleting original turns or records', async () => {
    const manager = new ConversationManager();
    const agentId = 'agent-store';
    seedTurns(manager, agentId, 10);
    const originalTurns = manager.getConversationTurns(agentId);
    const originalRecords = manager.getContextRecords(agentId);
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async () => '这 10 轮里确认了任务边界和实现结果。',
      idFactory: (prefix) => `${prefix}-fixed`,
    });

    const result = await compression.maybeCompress(agentId);
    expect(result.compressed).toBe(true);

    const summaries = manager.getCompressionSummaries(agentId);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      rangeKey: '1-10',
      content: '这 10 轮里确认了任务边界和实现结果。',
    });
    expect(summaries[0].range.turnIds).toEqual(originalTurns.map((turn) => turn.id));

    const records = manager.getContextRecords(agentId);
    expect(records).toHaveLength(originalRecords.length + 1);
    expect(records.slice(0, originalRecords.length)).toEqual(originalRecords);
    expect(records.at(-1)).toMatchObject({
      kind: 'history_summary',
      content: '这 10 轮里确认了任务边界和实现结果。',
      references: {
        compressionSummaryId: 'compression-summary-fixed',
        rangeKey: '1-10',
      },
    });
    expect(manager.getConversationTurns(agentId)).toEqual(originalTurns);
  });

  test('deduplicates concurrent compression attempts for the same range', async () => {
    const manager = new ConversationManager();
    const agentId = 'agent-concurrent';
    seedTurns(manager, agentId, 10);

    let releaseSummary;
    let summaryCalls = 0;
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async ({ range }) => {
        summaryCalls += 1;
        await new Promise((resolve) => {
          releaseSummary = resolve;
        });
        return `并发摘要 ${range.key}`;
      },
    });

    const first = compression.maybeCompress(agentId);
    const second = compression.maybeCompress(agentId);
    releaseSummary();

    await expect(first).resolves.toMatchObject({ compressed: true, range: '1-10' });
    await expect(second).resolves.toMatchObject({
      compressed: false,
      reason: 'compression_in_progress',
      range: '1-10',
    });
    expect(summaryCalls).toBe(1);
    expect(manager.getCompressionSummaries(agentId)).toHaveLength(1);
    expect(
      manager.getContextRecords(agentId).filter((record) => record.kind === 'history_summary')
    ).toHaveLength(1);
  });

  test('keeps business turns intact when summarizer fails', async () => {
    const manager = new ConversationManager();
    const agentId = 'agent-summary-fail';
    seedTurns(manager, agentId, 10);
    const originalTurns = manager.getConversationTurns(agentId);
    const originalRecords = manager.getContextRecords(agentId);
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async () => {
        throw new Error('summary unavailable');
      },
    });

    await expect(compression.maybeCompress(agentId)).rejects.toThrow('summary unavailable');
    expect(manager.getConversationTurns(agentId)).toEqual(originalTurns);
    expect(manager.getContextRecords(agentId)).toEqual(originalRecords);
    expect(manager.getCompressionSummaries(agentId)).toEqual([]);
  });

  test('counts failed and interrupted closed turns in fixed ten-turn ranges', async () => {
    const manager = new ConversationManager();
    const agentId = 'agent-outcomes';
    const outcomes = [
      'replied',
      'failed',
      'interrupted',
      'tool_completed',
      'replied',
      'failed',
      'interrupted',
      'tool_completed',
      'replied',
      'failed',
    ];
    outcomes.forEach((outcome, index) => {
      seedTurnWithOutcome(manager, agentId, index + 1, outcome);
    });
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async ({ prompt }) => prompt,
    });

    const result = await compression.maybeCompress(agentId);

    expect(result).toMatchObject({ compressed: true, range: '1-10' });
    expect(result.summary.range.turnIds).toEqual(outcomes.map((_, index) => `turn-${index + 1}`));
    expect(result.summary.content).toContain('outcome: failed');
    expect(result.summary.content).toContain('outcome: interrupted');
  });

  test('isolates compression state by agent', async () => {
    const manager = new ConversationManager();
    seedTurns(manager, 'agent-a', 10);
    seedTurns(manager, 'agent-b', 9);
    const compression = new TurnCompressionManager({
      conversationManager: manager,
      summarizer: async ({ agentId, range }) => `${agentId} ${range.key}`,
    });

    expect(await compression.maybeCompress('agent-a')).toMatchObject({
      compressed: true,
      range: '1-10',
    });
    expect(await compression.maybeCompress('agent-b')).toMatchObject({
      compressed: false,
      reason: 'no_complete_uncompressed_range',
    });
    expect(manager.getCompressionSummaries('agent-a')).toHaveLength(1);
    expect(manager.getCompressionSummaries('agent-b')).toHaveLength(0);
    expect(manager.getConversationTurns('agent-b')).toHaveLength(9);
  });
});
