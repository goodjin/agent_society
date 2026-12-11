// @ts-nocheck

import { createContextRecord, ContextRecordKind } from './context_records.js';

const DEFAULT_RANGE_SIZE = 10;

function rangeKey(startIndex, endIndex) {
  return `${startIndex}-${endIndex}`;
}

function stringifyContent(value) {
  if (value === null || value === undefined) {return '';}
  if (typeof value === 'string') {return value;}
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function titleForKind(kind) {
  switch (kind) {
    case ContextRecordKind.USER_INPUT:
      return '用户输入';
    case ContextRecordKind.AGENT_INPUT:
      return '其他智能体输入';
    case ContextRecordKind.ASSISTANT_REPLY:
      return '模型回复';
    case ContextRecordKind.ASSISTANT_REASONING:
      return '模型内部过程';
    case ContextRecordKind.TOOL_EXECUTION_SUMMARY:
    case ContextRecordKind.TOOL_INTENT:
    case ContextRecordKind.TOOL_OBSERVATION:
      return '工具执行';
    case ContextRecordKind.RUNTIME_GUARDRAIL:
      return '运行时提示';
    case ContextRecordKind.CONTEXT_STATUS:
      return '上下文状态';
    default:
      return '上下文记录';
  }
}

function sortBySequence(a, b) {
  return (a.sequence ?? a.turnSequence ?? 0) - (b.sequence ?? b.turnSequence ?? 0);
}

function compressionRangeKeys(summaries = []) {
  return new Set((Array.isArray(summaries) ? summaries : [])
    .map((summary) => summary?.rangeKey ?? (
      summary?.range?.startIndex && summary?.range?.endIndex
        ? rangeKey(summary.range.startIndex, summary.range.endIndex)
        : null
    ))
    .filter(Boolean));
}

export class TurnCompressionManager {
  constructor(options = {}) {
    this._conversationManager = options.conversationManager ?? null;
    this._summarizer = options.summarizer ?? null;
    this._logger = options.logger ?? null;
    this._rangeSize = options.rangeSize ?? DEFAULT_RANGE_SIZE;
    this._idFactory = options.idFactory ?? ((prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    this._inFlightRanges = new Set();
  }

  async maybeCompress(agentId) {
    const manager = this._conversationManager;
    if (!agentId || !manager?.getConversationTurns || !manager?.getContextRecords || !manager?.getCompressionSummaries) {
      return { compressed: false, reason: 'manager_unavailable' };
    }
    if (typeof this._summarizer !== 'function') {
      return { compressed: false, reason: 'summarizer_unavailable' };
    }

    const turns = manager.getConversationTurns(agentId);
    const summaries = manager.getCompressionSummaries(agentId);
    const range = this.findNextRange(turns, summaries);
    if (!range) {
      return { compressed: false, reason: 'no_complete_uncompressed_range' };
    }
    const inFlightKey = `${agentId}:${range.key}`;
    if (this._inFlightRanges.has(inFlightKey)) {
      return { compressed: false, reason: 'compression_in_progress', range: range.key };
    }
    this._inFlightRanges.add(inFlightKey);

    try {
      const allRecords = manager.getContextRecords(agentId);
      const turnIds = new Set(range.turns.map((turn) => turn.id));
      const records = allRecords
        .filter((record) => turnIds.has(record.turnId))
        .sort(sortBySequence);
      const prompt = this.buildSummaryPrompt({ agentId, range, records });
      const summaryText = stringifyContent(await this._summarizer({
        agentId,
        range: {
          startIndex: range.startIndex,
          endIndex: range.endIndex,
          key: range.key
        },
        turns: range.turns,
        records,
        prompt
      })).trim();

      if (!summaryText) {
        return { compressed: false, reason: 'empty_summary' };
      }

      const latestSummaries = manager.getCompressionSummaries(agentId);
      if (compressionRangeKeys(latestSummaries).has(range.key)) {
        return { compressed: false, reason: 'already_compressed', range: range.key };
      }

      const now = new Date().toISOString();
      const summary = {
        id: this._idFactory('compression-summary'),
        agentId,
        rangeKey: range.key,
        range: {
          startIndex: range.startIndex,
          endIndex: range.endIndex,
          startTurnId: range.turns[0]?.id ?? null,
          endTurnId: range.turns[range.turns.length - 1]?.id ?? null,
          turnIds: range.turns.map((turn) => turn.id)
        },
        content: summaryText,
        createdAt: now,
        metadata: {
          source: 'turn_range_compression',
          rangeSize: this._rangeSize,
          recordCount: records.length
        }
      };
      const summaryRecord = createContextRecord({
        id: this._idFactory('history-summary-record'),
        agentId,
        taskId: null,
        kind: ContextRecordKind.HISTORY_SUMMARY,
        role: 'system',
        source: { type: 'runtime', id: 'turn_compression_manager' },
        sequence: allRecords.length,
        content: summaryText,
        semanticDescription: `以下内容是第 ${range.startIndex} 到第 ${range.endIndex} 个已闭合请求的处理过程摘要。`,
        references: {
          compressionSummaryId: summary.id,
          rangeKey: range.key,
          turnIds: summary.range.turnIds
        },
        metadata: {
          compressionRange: {
            startIndex: range.startIndex,
            endIndex: range.endIndex,
            key: range.key
          }
        },
        createdAt: now
      });

      manager.addCompressionSummaries?.(agentId, summary);
      manager.addContextRecords?.(agentId, summaryRecord);
      await manager.persistConversation?.(agentId);

      void this._logger?.info?.('已生成 turn 区间压缩摘要', {
        agentId,
        range: range.key,
        turnCount: range.turns.length,
        recordCount: records.length
      });

      return { compressed: true, range: range.key, summary, record: summaryRecord };
    } finally {
      this._inFlightRanges.delete(inFlightKey);
    }
  }

  findNextRange(turns = [], summaries = []) {
    if (!Array.isArray(turns) || turns.length < this._rangeSize) {
      return null;
    }
    const compressedKeys = compressionRangeKeys(summaries);

    const completeRangeCount = Math.floor(turns.length / this._rangeSize);
    for (let rangeNumber = 0; rangeNumber < completeRangeCount; rangeNumber += 1) {
      const startIndex = (rangeNumber * this._rangeSize) + 1;
      const endIndex = startIndex + this._rangeSize - 1;
      const key = rangeKey(startIndex, endIndex);
      if (compressedKeys.has(key)) {
        continue;
      }
      return {
        key,
        startIndex,
        endIndex,
        turns: turns.slice(startIndex - 1, endIndex)
      };
    }
    return null;
  }

  buildSummaryPrompt({ range, records }) {
    const lines = [
      `请总结以下 ${this._rangeSize} 个已闭合 turn 的处理过程。`,
      '',
      '只保留对后续继续处理任务有用的信息，包括：',
      '- 用户明确提出的目标、限制、偏好和修改意见',
      '- 已完成的关键操作和结果',
      '- 已形成的决策、约定、文件路径、接口、配置、错误原因',
      '- 仍未解决的问题、待办事项和风险',
      '- 其他智能体提供的有效结论',
      '',
      '可以省略对后续没有帮助的工具调用细节、重复输出、过程性闲聊和失败后已被纠正的中间尝试。',
      '如果工具调用结果对后续判断有价值，请用自然语言概括。',
      '输出应成为这 10 轮处理过程的描述，不要逐条复述原文，不要保留无意义的 tool call / result 配对格式。',
      '',
      `压缩范围：turn ${range.startIndex}-${range.endIndex}`,
      ''
    ];

    for (const turn of range.turns) {
      const turnRecords = records.filter((record) => record.turnId === turn.id).sort(sortBySequence);
      lines.push(`## turn ${turn.id}`);
      lines.push(`outcome: ${turn.outcome ?? 'unknown'}`);
      for (const record of turnRecords) {
        const content = stringifyContent(record.content).trim();
        if (!content) {continue;}
        lines.push(`- ${titleForKind(record.kind)}：${content}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }
}
