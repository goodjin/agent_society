// @ts-nocheck

import { createContextRecord, ContextRecordKind } from './context_records.js';
import { ContextBudget } from './context_budget.js';

function stringifyContent(value) {
  if (value === null || value === undefined) {return '';}
  if (typeof value === 'string') {return value;}
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function compactJson(value, maxLength = 1200) {
  const text = stringifyContent(value);
  if (text.length <= maxLength) {return text;}
  return `${text.slice(0, maxLength)}\n...（内容过长，已截断；原始内容保留在内部记录中）`;
}

function stripNestedTurnMarkers(text) {
  return stringifyContent(text)
    .replace(/<\/?turn(?:\s+[^>]*)?>/gi, (match) => {
      return match.startsWith('</') ? '[turn 结束]' : '[turn 开始]';
    });
}

function rangeKey(summary) {
  if (summary?.rangeKey) {return summary.rangeKey;}
  const start = summary?.range?.startIndex;
  const end = summary?.range?.endIndex;
  return start && end ? `${start}-${end}` : null;
}

function rangeStart(summary) {
  return summary?.range?.startIndex ?? Number.parseInt(String(rangeKey(summary) ?? '').split('-')[0], 10) ?? 0;
}

function rangeEnd(summary) {
  return summary?.range?.endIndex ?? Number.parseInt(String(rangeKey(summary) ?? '').split('-')[1], 10) ?? 0;
}

function sortRecordsBySequence(a, b) {
  return (a.sequence ?? a.turnSequence ?? 0) - (b.sequence ?? b.turnSequence ?? 0);
}

function parseJsonObject(text) {
  if (typeof text !== 'string') {return text;}
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractToolCalls(message) {
  return Array.isArray(message?.tool_calls) ? message.tool_calls : [];
}

function findToolObservation(messages, startIndex, toolCallId) {
  for (let i = startIndex + 1; i < messages.length; i++) {
    const candidate = messages[i];
    if (candidate?.role === 'tool' && candidate.tool_call_id === toolCallId) {
      return { message: candidate, index: i };
    }
    if (candidate?.role === 'assistant' && extractToolCalls(candidate).length > 0) {
      break;
    }
  }
  return null;
}

function classifyUserRecord(content) {
  const text = stringifyContent(content);
  if (text.includes('【系统提示】')) {return ContextRecordKind.RUNTIME_GUARDRAIL;}
  if (text.includes('【来自用户的消息】')) {return ContextRecordKind.USER_INPUT;}
  if (text.includes('【来自 ') && text.includes('的消息】')) {return ContextRecordKind.AGENT_INPUT;}
  if (text.includes('【上下文状态】')) {return ContextRecordKind.CONTEXT_STATUS;}
  return ContextRecordKind.USER_INPUT;
}

function titleForRecord(record) {
  switch (record.kind) {
    case ContextRecordKind.USER_INPUT:
      return '用户输入';
    case ContextRecordKind.AGENT_INPUT:
      return '其他智能体输入';
    case ContextRecordKind.CONTEXT_STATUS:
      return '上下文状态';
    case ContextRecordKind.RUNTIME_GUARDRAIL:
      return '运行时纠偏提示';
    case ContextRecordKind.ASSISTANT_REPLY:
      return '模型回复';
    case ContextRecordKind.ASSISTANT_REASONING:
      return '模型内部过程';
    case ContextRecordKind.TOOL_EXECUTION_SUMMARY:
      return '工具执行过程';
    case ContextRecordKind.HISTORY_SUMMARY:
      return '历史摘要';
    case ContextRecordKind.TASK_STATE:
      return '当前任务信息';
    default:
      return '上下文片段';
  }
}

function descriptionForRecord(record) {
  if (record.semanticDescription) {return record.semanticDescription;}
  switch (record.kind) {
    case ContextRecordKind.USER_INPUT:
      return '以下内容是用户输入，代表当前目标、补充要求或纠正意见。';
    case ContextRecordKind.AGENT_INPUT:
      return '以下内容是其他智能体输入，代表协作报告、请求或处理结果，不等同于用户原始输入。';
    case ContextRecordKind.CONTEXT_STATUS:
      return '以下内容是平台注入的上下文状态提示，不是用户原始输入。';
    case ContextRecordKind.RUNTIME_GUARDRAIL:
      return '以下内容是运行时纠偏提示，用于约束模型行为，不是用户新增需求。';
    case ContextRecordKind.ASSISTANT_REPLY:
      return '以下内容是模型在前序步骤中的回复或处理意图。';
    case ContextRecordKind.ASSISTANT_REASONING:
      return '以下内容是模型内部过程信息，仅用于理解前序处理，不应当作对外承诺。';
    case ContextRecordKind.TOOL_EXECUTION_SUMMARY:
      return '以下内容是工具执行过程，描述模型请求平台调用了什么工具以及平台返回了什么结果。';
    case ContextRecordKind.HISTORY_SUMMARY:
      return '以下内容是旧历史摘要，只代表覆盖范围内对后续有用的信息。';
    case ContextRecordKind.TASK_STATE:
      return '以下内容是当前任务信息，用于锚定本轮处理目标。';
    default:
      return '以下内容是结构化上下文片段。';
  }
}

export class ContextAssembler {
  constructor(options = {}) {
    this._logger = options.logger ?? null;
    this._budget = new ContextBudget(options.budget ?? {});
  }

  assembleForModel(messages, options = {}) {
    if (!Array.isArray(messages) || messages.length === 0) {
      return messages;
    }

    const systemMessages = [];
    const bodyMessages = [];

    for (const message of messages) {
      if (message?.role === 'system') {
        systemMessages.push(message);
      } else {
        bodyMessages.push(message);
      }
    }

    if (bodyMessages.length === 0) {
      return messages;
    }

    const records = this.buildRecordsForAssembly(bodyMessages, options);
    const budgetResult = this._budget.apply(records, {
      maxModelChars: options.maxModelChars,
      maxEstimatedTokens: options.maxEstimatedTokens,
      preserveRecentRecords: options.preserveRecentRecords
    });
    if (budgetResult.budgeted) {
      void this._logger?.debug?.('已按结构化记录应用上下文预算', {
        agentId: options.agentId ?? null,
        taskId: options.taskId ?? null,
        originalRecords: records.length,
        modelRecords: budgetResult.records.length,
        removedRecords: budgetResult.removed.length,
        truncatedRecords: budgetResult.truncated.length
      });
    }
    const turnText = this.renderRecords(budgetResult.records, options);
    const userMessage = {
      role: 'user',
      content: turnText
    };

    return [...systemMessages, userMessage];
  }

  buildRecordsForAssembly(bodyMessages, options = {}) {
    const hasStructuredHistory = Array.isArray(options.turns)
      && Array.isArray(options.contextRecords)
      && (options.turns.length > 0 || options.contextRecords.length > 0);
    if (!hasStructuredHistory) {
      return this.buildRecordsFromMessages(bodyMessages, options);
    }

    const records = [];
    const summaries = Array.isArray(options.compressionSummaries) ? options.compressionSummaries : [];
    const summaryRanges = summaries
      .map((summary) => ({
        summary,
        key: rangeKey(summary),
        start: rangeStart(summary),
        end: rangeEnd(summary)
      }))
      .filter((item) => item.key && item.start > 0 && item.end >= item.start)
      .sort((a, b) => a.start - b.start);
    const turnIndexById = new Map();
    options.turns.forEach((turn, index) => {
      if (turn?.id) {
        turnIndexById.set(turn.id, index + 1);
      }
    });

    for (const range of summaryRanges) {
      records.push(createContextRecord({
        id: `summary-view-${range.key}`,
        agentId: options.agentId ?? null,
        taskId: options.taskId ?? null,
        kind: ContextRecordKind.HISTORY_SUMMARY,
        role: 'system',
        source: { type: 'runtime', id: 'turn_compression_manager' },
        sequence: records.length,
        content: range.summary.content ?? '',
        semanticDescription: `以下内容是第 ${range.start} 到第 ${range.end} 个已闭合请求的处理过程摘要。`,
        metadata: {
          renderAsTurnRange: true,
          turnIndex: range.key,
          compressionSummaryId: range.summary.id ?? null
        }
      }));
    }

    const coveredTurnIndexes = new Set();
    for (const range of summaryRanges) {
      for (let index = range.start; index <= range.end; index += 1) {
        coveredTurnIndexes.add(index);
      }
    }

    const recordsByTurnId = new Map();
    for (const record of options.contextRecords) {
      if (!record?.turnId || record.kind === ContextRecordKind.HISTORY_SUMMARY) {
        continue;
      }
      const turnIndex = turnIndexById.get(record.turnId);
      if (turnIndex && coveredTurnIndexes.has(turnIndex)) {
        continue;
      }
      const list = recordsByTurnId.get(record.turnId) ?? [];
      list.push(record);
      recordsByTurnId.set(record.turnId, list);
    }

    for (const turn of options.turns) {
      const turnRecords = (recordsByTurnId.get(turn.id) ?? []).sort(sortRecordsBySequence);
      for (const record of turnRecords) {
        records.push({
          ...record,
          sequence: records.length
        });
      }
    }

    const currentMessages = typeof options.currentTurnStartIndex === 'number'
      ? bodyMessages.slice(Math.max(0, options.currentTurnStartIndex - (options.systemMessageCount ?? 0)))
      : bodyMessages;
    const currentRecords = this.buildRecordsFromMessages(currentMessages, options)
      .map((record) => ({
        ...record,
        sequence: records.length + (record.sequence ?? 0)
      }));
    records.push(...currentRecords);
    return records;
  }

  buildRecordsFromMessages(messages, options = {}) {
    const records = [];
    const consumed = new Set();
    let sequence = 0;

    for (let i = 0; i < messages.length; i++) {
      if (consumed.has(i)) {continue;}

      const message = messages[i];
      if (!message) {continue;}

      if (message.role === 'user') {
        const kind = classifyUserRecord(message.content);
        records.push(createContextRecord({
          turnId: options.turnId ?? null,
          agentId: options.agentId ?? null,
          taskId: options.taskId ?? null,
          kind,
          role: 'user',
          source: { type: kind === ContextRecordKind.AGENT_INPUT ? 'agent' : kind === ContextRecordKind.RUNTIME_GUARDRAIL ? 'runtime' : 'user' },
          sequence: sequence++,
          content: message.content
        }));
        continue;
      }

      if (message.role === 'assistant') {
        const toolCalls = extractToolCalls(message);
        if (message.reasoning_content) {
          records.push(createContextRecord({
            turnId: options.turnId ?? null,
            agentId: options.agentId ?? null,
            taskId: options.taskId ?? null,
            kind: ContextRecordKind.ASSISTANT_REASONING,
            role: 'assistant',
            source: { type: 'llm' },
            sequence: sequence++,
            content: message.reasoning_content
          }));
        }

        if (message.content) {
          records.push(createContextRecord({
            turnId: options.turnId ?? null,
            agentId: options.agentId ?? null,
            taskId: options.taskId ?? null,
            kind: ContextRecordKind.ASSISTANT_REPLY,
            role: 'assistant',
            source: { type: 'llm' },
            sequence: sequence++,
            content: message.content
          }));
        }

        for (const call of toolCalls) {
          const observation = findToolObservation(messages, i, call.id);
          if (!observation) {
            records.push(createContextRecord({
              turnId: options.turnId ?? null,
              agentId: options.agentId ?? null,
              taskId: options.taskId ?? null,
              kind: ContextRecordKind.TOOL_EXECUTION_SUMMARY,
              role: 'assistant',
              source: { type: 'tool' },
              sequence: sequence++,
              content: this.renderToolSummary(call, null),
              references: { toolCallId: call.id },
              metadata: { hasObservation: false, call }
            }));
            continue;
          }

          consumed.add(observation.index);
          records.push(createContextRecord({
            turnId: options.turnId ?? null,
            agentId: options.agentId ?? null,
            taskId: options.taskId ?? null,
            kind: ContextRecordKind.TOOL_EXECUTION_SUMMARY,
            role: 'assistant',
            source: { type: 'tool' },
            sequence: sequence++,
            content: this.renderToolSummary(call, observation.message),
            references: { toolCallId: call.id },
            metadata: { hasObservation: true, call, observation: observation.message }
          }));
        }
        continue;
      }

      if (message.role === 'tool') {
        records.push(createContextRecord({
          turnId: options.turnId ?? null,
          agentId: options.agentId ?? null,
          taskId: options.taskId ?? null,
          kind: ContextRecordKind.TOOL_EXECUTION_SUMMARY,
          role: 'tool',
          source: { type: 'tool' },
          sequence: sequence++,
          content: `工具返回了结果：${compactJson(parseJsonObject(message.content))}`,
          references: { toolCallId: message.tool_call_id ?? null }
        }));
      }
    }

    return records;
  }

  renderToolSummary(call, observationMessage) {
    const toolName = call?.function?.name ?? 'unknown_tool';
    const args = parseJsonObject(call?.function?.arguments ?? {});
    if (!observationMessage) {
      return `调用了工具 ${toolName}，参数为 ${compactJson(args)}。尚未找到对应的工具结果。`;
    }

    const result = parseJsonObject(observationMessage.content);
    return `调用了工具 ${toolName}，参数为 ${compactJson(args)}。得到的结果为：${compactJson(result)}`;
  }

  renderTurn(records, options = {}) {
    const indexLabel = options.turnIndex ? ` index="${options.turnIndex}"` : '';
    const lines = [`<turn${indexLabel}>`];
    if (options.turnIndex) {
      lines.push(`以下内容是第 ${options.turnIndex} 个已闭合请求区间的处理过程摘要。它不是逐字记录，而是保留对后续任务仍有用的信息。`);
    } else {
      lines.push('本 turn 是一次请求的上下文视图。以下内容按发生顺序排列，内部段落均为语义说明和内容本身。');
    }

    for (const record of records) {
      const title = titleForRecord(record);
      const description = descriptionForRecord(record);
      const content = stripNestedTurnMarkers(record.content).trim();
      if (!content) {continue;}
      lines.push('');
      lines.push(`【${title}】`);
      lines.push(description);
      lines.push(content);
    }

    lines.push('</turn>');
    return lines.join('\n');
  }

  renderRecords(records, options = {}) {
    const chunks = [];
    let current = [];
    for (const record of records) {
      if (record?.metadata?.renderAsTurnRange) {
        if (current.length > 0) {
          chunks.push(this.renderTurn(current, options));
          current = [];
        }
        chunks.push(this.renderTurn([record], {
          ...options,
          turnIndex: record.metadata.turnIndex
        }));
        continue;
      }
      current.push(record);
    }
    if (current.length > 0) {
      chunks.push(this.renderTurn(current, options));
    }
    return chunks.join('\n\n');
  }
}
