import { describe, expect, test } from 'bun:test';
import { RuntimeLlm } from '../../src/platform/runtime/runtime_llm.ts';
import { ConversationManager } from '../../src/platform/services/conversation/conversation_manager.ts';

function seedClosedTurn(manager, agentId, index) {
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
    content: `历史请求 ${index}`,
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

describe('RuntimeLlm structured context assembly', () => {
  test('sends assembled turn messages to the LLM while preserving original conversation', async () => {
    let capturedMessages = null;
    const persistedTurns = [];
    const persistedRecords = [];
    const runtime = {
      log: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {},
      },
      loggerRoot: {
        logAgentLifecycleEvent: () => {},
      },
      maxToolRounds: 3,
      _conversationManager: {
        contextLimit: { maxTokens: 128000 },
        buildContextStatusPrompt: () => '',
        checkAndWarn: () => ({ warning: false }),
        updateTokenUsage: () => {},
        getContextStatus: () => ({ usagePercent: 0, status: 'normal' }),
        addContextRecords: (_agentId, records) => persistedRecords.push(...records),
        addConversationTurn: (_agentId, turn) => persistedTurns.push(turn),
        persistConversation: () => {},
      },
      _state: {
        setAgentComputeStatus: () => {},
        getAgentComputeStatus: () => 'processing',
      },
      getToolDefinitionsForAgent: () => [],
      callLlmWithFallback: async (_agentId, callFn) => {
        return callFn({
          chat: async (input) => {
            capturedMessages = input.messages;
            return {
              role: 'assistant',
              content: '完成',
              tool_calls: null,
              _usage: { promptTokens: 10, completionTokens: 1, totalTokens: 11 },
            };
          },
        });
      },
      _agentMetaById: new Map(),
      _agents: new Map(),
    };

    const handler = new RuntimeLlm(runtime);
    const conv = [{ role: 'system', content: 'System prompt' }];
    const ctx = {
      agent: { id: 'agent-1' },
      currentMessage: { taskId: 'task-1' },
      tools: {
        sendMessage: () => ({ messageId: 'sent-1' }),
      },
    };
    const message = {
      id: 'msg-1',
      from: 'user',
      taskId: 'task-1',
      payload: { text: '请处理这个任务' },
    };

    handler.formatMessageForLlm = () => '【来自用户的消息】\n请处理这个任务';
    handler._recordExperience = async () => {};

    await handler.doLlmProcessing(ctx, message, conv, 'agent-1', {});

    expect(conv).toHaveLength(3);
    expect(conv[1]).toMatchObject({ role: 'user' });
    expect(conv[2]).toMatchObject({ role: 'assistant', content: '完成' });
    expect(capturedMessages).toHaveLength(2);
    expect(capturedMessages[0]).toEqual({ role: 'system', content: 'System prompt' });
    expect(capturedMessages[1].role).toBe('user');
    expect(capturedMessages[1].content).toContain('<turn>');
    expect(capturedMessages[1].content).toContain('【用户输入】');
    expect(capturedMessages[1].content).toContain('</turn>');
    expect(persistedTurns).toHaveLength(1);
    expect(persistedTurns[0]).toMatchObject({
      agentId: 'agent-1',
      taskId: 'task-1',
      outcome: 'replied',
    });
    expect(persistedRecords.map((record) => record.kind)).toEqual([
      'user_input',
      'assistant_reply',
    ]);
    expect(persistedRecords.every((record) => record.turnId === persistedTurns[0].id)).toBe(true);
  });

  test('persists the triggering user record when the LLM call fails and the message is removed from conversation', async () => {
    const persistedTurns = [];
    const persistedRecords = [];
    const runtime = {
      log: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {},
      },
      maxToolRounds: 3,
      _conversationManager: {
        contextLimit: { maxTokens: 128000 },
        buildContextStatusPrompt: () => '',
        checkAndWarn: () => ({ warning: false }),
        addContextRecords: (_agentId, records) => persistedRecords.push(...records),
        addConversationTurn: (_agentId, turn) => persistedTurns.push(turn),
        persistConversation: () => {},
      },
      _state: {
        setAgentComputeStatus: () => {},
        getAgentComputeStatus: () => 'processing',
      },
      getToolDefinitionsForAgent: () => [],
      callLlmWithFallback: async () => {
        throw new Error('provider unavailable');
      },
      _emitError: () => {},
      _storeErrorMessageCallback: () => {},
      _agentMetaById: new Map(),
      _agents: new Map(),
    };

    const handler = new RuntimeLlm(runtime);
    const conv = [{ role: 'system', content: 'System prompt' }];
    const ctx = {
      agent: { id: 'agent-1' },
      currentMessage: { taskId: 'task-1' },
      tools: {
        sendMessage: () => ({ messageId: 'sent-1' }),
      },
    };
    const message = {
      id: 'msg-fail',
      from: 'user',
      taskId: 'task-1',
      payload: { text: '失败时也要留下结构化输入' },
    };

    handler.formatMessageForLlm = () => '失败时也要留下结构化输入';
    handler._recordExperience = async () => {};

    await handler.doLlmProcessing(ctx, message, conv, 'agent-1', {});

    expect(conv).toEqual([{ role: 'system', content: 'System prompt' }]);
    expect(persistedTurns).toHaveLength(1);
    expect(persistedTurns[0]).toMatchObject({
      agentId: 'agent-1',
      taskId: 'task-1',
      outcome: 'failed',
      recordCount: 1,
    });
    expect(persistedRecords).toHaveLength(1);
    expect(persistedRecords[0]).toMatchObject({
      kind: 'user_input',
      role: 'user',
      content: '失败时也要留下结构化输入',
    });
  });

  test('passes structured budget options before sending messages to the LLM', async () => {
    let capturedMessages = null;
    const runtime = {
      log: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {},
      },
      loggerRoot: {
        logAgentLifecycleEvent: () => {},
      },
      contextBudget: {
        maxModelChars: 1400,
        preserveRecentRecords: 4,
      },
      maxToolRounds: 1,
      _conversationManager: {
        contextLimit: { maxTokens: 128000 },
        buildContextStatusPrompt: () => '',
        checkAndWarn: () => ({ warning: false }),
        updateTokenUsage: () => {},
        getContextStatus: () => ({ usagePercent: 0, status: 'normal' }),
        addContextRecords: () => {},
        addConversationTurn: () => {},
        persistConversation: () => {},
      },
      _state: {
        setAgentComputeStatus: () => {},
        getAgentComputeStatus: () => 'processing',
      },
      getToolDefinitionsForAgent: () => [],
      callLlmWithFallback: async (_agentId, callFn) => {
        return callFn({
          chat: async (input) => {
            capturedMessages = input.messages;
            return {
              role: 'assistant',
              content: '完成',
              tool_calls: null,
              _usage: { promptTokens: 10, completionTokens: 1, totalTokens: 11 },
            };
          },
        });
      },
      _agentMetaById: new Map(),
      _agents: new Map(),
    };

    const handler = new RuntimeLlm(runtime);
    const conv = [
      { role: 'system', content: 'System prompt' },
      {
        role: 'assistant',
        content: '低相关旧回复 '.repeat(120),
        reasoning_content: '低相关旧 reasoning '.repeat(120),
      },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call-runtime-budget',
            type: 'function',
            function: {
              name: 'read_file',
              arguments: JSON.stringify({ path: 'src/platform/runtime/runtime_llm.ts' }),
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call-runtime-budget',
        content: JSON.stringify({ ok: true, content: 'runtime llm source' }),
      },
    ];
    const ctx = {
      agent: { id: 'agent-1' },
      currentMessage: { taskId: 'task-1' },
      tools: {
        sendMessage: () => ({ messageId: 'sent-1' }),
      },
    };
    const message = {
      id: 'msg-budget',
      from: 'user',
      taskId: 'task-1',
      payload: { text: '当前输入保留' },
    };

    handler.formatMessageForLlm = () => '【来自用户的消息】\n当前输入保留';
    handler._recordExperience = async () => {};

    await handler.doLlmProcessing(ctx, message, conv, 'agent-1', {});

    expect(capturedMessages).toHaveLength(2);
    expect(capturedMessages[0]).toEqual({ role: 'system', content: 'System prompt' });
    expect(capturedMessages[1].content).toContain('当前输入保留');
    expect(capturedMessages[1].content).toContain('调用了工具 read_file');
    expect(capturedMessages[1].content).not.toContain('低相关旧 reasoning');
    expect(
      conv.some((item) => item.role === 'tool' && item.tool_call_id === 'call-runtime-budget')
    ).toBe(true);
  });

  test('turn range summary runs internally after closed turn persistence without appending a business turn', async () => {
    const conversationManager = new ConversationManager();
    const agentId = 'agent-compress-runtime';
    for (let index = 1; index <= 9; index += 1) {
      seedClosedTurn(conversationManager, agentId, index);
    }
    let summaryCalls = 0;
    const runtime = {
      log: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {},
      },
      loggerRoot: {
        logAgentLifecycleEvent: () => {},
      },
      maxToolRounds: 1,
      turnCompressionSummarizer: async ({ range }) => {
        summaryCalls += 1;
        return `内部摘要 ${range.key}`;
      },
      _conversationManager: conversationManager,
      _state: {
        setAgentComputeStatus: () => {},
        getAgentComputeStatus: () => 'processing',
      },
      getToolDefinitionsForAgent: () => [],
      callLlmWithFallback: async (_agentId, callFn) => {
        return callFn({
          chat: async () => ({
            role: 'assistant',
            content: '第十轮完成',
            tool_calls: null,
            _usage: { promptTokens: 10, completionTokens: 1, totalTokens: 11 },
          }),
        });
      },
      _agentMetaById: new Map(),
      _agents: new Map(),
    };

    const handler = new RuntimeLlm(runtime);
    const conv = conversationManager.ensureConversation(agentId, 'System prompt');
    const ctx = {
      agent: { id: agentId },
      currentMessage: { taskId: 'task-1' },
      tools: {
        sendMessage: () => ({ messageId: 'sent-1' }),
      },
    };
    const message = {
      id: 'msg-10',
      from: 'user',
      taskId: 'task-1',
      payload: { text: '第十轮请求' },
    };

    handler.formatMessageForLlm = () => '【来自用户的消息】\n第十轮请求';
    handler._recordExperience = async () => {};

    await handler.doLlmProcessing(ctx, message, conv, agentId, {});

    expect(summaryCalls).toBe(1);
    expect(conversationManager.getConversationTurns(agentId)).toHaveLength(10);
    expect(conversationManager.getCompressionSummaries(agentId)).toHaveLength(1);
    expect(conversationManager.getCompressionSummaries(agentId)[0]).toMatchObject({
      rangeKey: '1-10',
      content: '内部摘要 1-10',
    });
    expect(
      conversationManager
        .getContextRecords(agentId)
        .filter((record) => record.kind === 'history_summary')
    ).toHaveLength(1);
    expect(conv.map((item) => item.role)).toEqual(['system', 'user', 'assistant']);
  });
});
