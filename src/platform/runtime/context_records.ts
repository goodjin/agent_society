// @ts-nocheck

/**
 * Context record helpers used by the phase-1 assembler. These records are an
 * in-memory view over the existing OpenAI-style messages; persistence comes in
 * a later phase.
 */

export const ContextRecordKind = Object.freeze({
  SYSTEM_PROMPT: 'system_prompt',
  CONTEXT_STATUS: 'context_status',
  USER_INPUT: 'user_input',
  AGENT_INPUT: 'agent_input',
  ASSISTANT_REPLY: 'assistant_reply',
  ASSISTANT_REASONING: 'assistant_reasoning',
  TOOL_INTENT: 'tool_intent',
  TOOL_OBSERVATION: 'tool_observation',
  TOOL_EXECUTION_SUMMARY: 'tool_execution_summary',
  RUNTIME_GUARDRAIL: 'runtime_guardrail',
  HISTORY_SUMMARY: 'history_summary',
  TASK_STATE: 'task_state'
});

export function createContextRecord(input = {}) {
  return {
    id: input.id ?? `record-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    turnId: input.turnId ?? null,
    agentId: input.agentId ?? null,
    taskId: input.taskId ?? null,
    kind: input.kind,
    role: input.role ?? 'user',
    source: input.source ?? { type: 'runtime', id: null },
    sequence: input.sequence ?? 0,
    turnSequence: input.turnSequence ?? input.sequence ?? 0,
    content: input.content ?? '',
    semanticDescription: input.semanticDescription ?? '',
    references: input.references ?? {},
    metadata: input.metadata ?? {},
    createdAt: input.createdAt ?? new Date().toISOString()
  };
}

export function createContextRecordsFromMessages(input = {}) {
  const {
    messages = [],
    turnId = null,
    agentId = null,
    taskId = null,
    startSequence = 0,
    source = { type: 'runtime', id: null }
  } = input;

  if (!Array.isArray(messages)) {
    return [];
  }

  const records = [];
  let sequence = startSequence;

  for (const message of messages) {
    if (!message || typeof message !== 'object') {
      continue;
    }

    const base = {
      turnId,
      agentId,
      taskId,
      references: {
        messageRole: message.role ?? null,
        toolCallId: message.tool_call_id ?? null
      }
    };

    if (message.role === 'user') {
      const userParts = _splitUserContent(_stringContent(message.content));
      if (userParts.userContent) {
        records.push(createContextRecord({
          ...base,
          kind: _detectUserRecordKind(userParts.userContent),
          role: 'user',
          source,
          sequence,
          turnSequence: sequence,
          content: userParts.userContent,
          semanticDescription: '本轮外部输入。'
        }));
        sequence += 1;
      }
      if (userParts.contextStatusContent) {
        records.push(createContextRecord({
          ...base,
          kind: ContextRecordKind.CONTEXT_STATUS,
          role: 'user',
          source: { type: 'runtime', id: null },
          sequence,
          turnSequence: sequence,
          content: userParts.contextStatusContent,
          semanticDescription: '平台注入的上下文状态提示。'
        }));
        sequence += 1;
      }
      if (userParts.userContent || userParts.contextStatusContent) {
        continue;
      }
      records.push(createContextRecord({
        ...base,
        kind: _detectUserRecordKind(message.content),
        role: 'user',
        source,
        sequence,
        turnSequence: sequence,
        content: _stringContent(message.content),
        semanticDescription: '本轮外部输入或运行时提示。'
      }));
      sequence += 1;
      continue;
    }

    if (message.role === 'assistant') {
      if (message.reasoning_content) {
        records.push(createContextRecord({
          ...base,
          kind: ContextRecordKind.ASSISTANT_REASONING,
          role: 'assistant',
          source: { type: 'llm', id: null },
          sequence,
          turnSequence: sequence,
          content: _stringContent(message.reasoning_content),
          semanticDescription: '模型在本轮生成的内部过程信息。',
          metadata: { modelRole: 'assistant' }
        }));
        sequence += 1;
      }

      if (message.content) {
        records.push(createContextRecord({
          ...base,
          kind: ContextRecordKind.ASSISTANT_REPLY,
          role: 'assistant',
          source: { type: 'llm', id: null },
          sequence,
          turnSequence: sequence,
          content: _stringContent(message.content),
          semanticDescription: '模型在本轮生成的自然语言回复。',
          metadata: { modelRole: 'assistant' }
        }));
        sequence += 1;
      }

      const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      for (const call of toolCalls) {
        records.push(createContextRecord({
          ...base,
          kind: ContextRecordKind.TOOL_INTENT,
          role: 'assistant',
          source: { type: 'llm', id: null },
          sequence,
          turnSequence: sequence,
          content: JSON.stringify({
            id: call?.id ?? null,
            type: call?.type ?? null,
            function: call?.function ?? null
          }),
          semanticDescription: '模型在本轮请求平台执行的工具调用意图。',
          references: {
            ...base.references,
            toolCallId: call?.id ?? null,
            toolName: call?.function?.name ?? null
          },
          metadata: {
            toolCallId: call?.id ?? null,
            toolName: call?.function?.name ?? null
          }
        }));
        sequence += 1;
      }
      continue;
    }

    if (message.role === 'tool') {
      records.push(createContextRecord({
        ...base,
        kind: ContextRecordKind.TOOL_OBSERVATION,
        role: 'tool',
        source: { type: 'tool', id: message.tool_call_id ?? null },
        sequence,
        turnSequence: sequence,
        content: _stringContent(message.content),
        semanticDescription: '平台执行工具后返回给模型的结构化结果。',
        references: {
          ...base.references,
          toolCallId: message.tool_call_id ?? null
        },
        metadata: {
          toolCallId: message.tool_call_id ?? null
        }
      }));
      sequence += 1;
      continue;
    }

    if (message.role === 'system') {
      records.push(createContextRecord({
        ...base,
        kind: _detectSystemRecordKind(message.content),
        role: 'system',
        source: { type: 'runtime', id: null },
        sequence,
        turnSequence: sequence,
        content: _stringContent(message.content),
        semanticDescription: '平台注入的系统、摘要或任务状态上下文。'
      }));
      sequence += 1;
    }
  }

  return records;
}

function _splitUserContent(content) {
  const marker = '\n\n【上下文状态】';
  const markerIndex = content.indexOf(marker);
  if (markerIndex === -1) {
    return { userContent: content, contextStatusContent: null };
  }

  return {
    userContent: content.slice(0, markerIndex),
    contextStatusContent: content.slice(markerIndex + 2)
  };
}

function _stringContent(content) {
  if (typeof content === 'string') {
    return content;
  }
  return JSON.stringify(content ?? '');
}

function _detectUserRecordKind(content) {
  const text = typeof content === 'string' ? content : '';
  if (text.includes('【系统提示】')) {
    return ContextRecordKind.RUNTIME_GUARDRAIL;
  }
  if (text.includes('【上下文状态】')) {
    return ContextRecordKind.CONTEXT_STATUS;
  }
  if (text.includes('【来自') && !text.includes('【来自用户')) {
    return ContextRecordKind.AGENT_INPUT;
  }
  return ContextRecordKind.USER_INPUT;
}

function _detectSystemRecordKind(content) {
  const text = typeof content === 'string' ? content : '';
  if (text.startsWith('[历史摘要]')) {
    return ContextRecordKind.HISTORY_SUMMARY;
  }
  if (text.startsWith('[当前任务]')) {
    return ContextRecordKind.TASK_STATE;
  }
  return ContextRecordKind.SYSTEM_PROMPT;
}
