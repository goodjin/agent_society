// @ts-nocheck

import { ContextRecordKind } from './context_records.js';

const DEFAULT_MAX_MODEL_CHARS = 48000;
const ESTIMATED_TOKEN_CHARS = 4;
const MIN_RECORD_CONTENT_CHARS = 160;

function stringifyContent(value) {
  if (value === null || value === undefined) {return '';}
  if (typeof value === 'string') {return value;}
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function estimateRecordChars(record) {
  return stringifyContent(record?.content).length + 220;
}

function normalizeBudgetOptions(options = {}) {
  const maxFromTokens = Number.isFinite(options.maxEstimatedTokens)
    ? Math.floor(options.maxEstimatedTokens * ESTIMATED_TOKEN_CHARS)
    : null;
  const maxFromChars = Number.isFinite(options.maxModelChars)
    ? Math.floor(options.maxModelChars)
    : null;
  const maxChars = Math.max(0, maxFromChars ?? maxFromTokens ?? DEFAULT_MAX_MODEL_CHARS);

  return {
    maxModelChars: maxChars,
    preserveRecentRecords: Number.isFinite(options.preserveRecentRecords) ? options.preserveRecentRecords : 6
  };
}

function recordPriority(record, index, total, options = {}) {
  const kind = record?.kind;
  const fromEnd = total - index - 1;
  const recentBoost = Math.max(0, options.preserveRecentRecords - fromEnd);
  const base = (() => {
    switch (kind) {
      case ContextRecordKind.USER_INPUT:
      case ContextRecordKind.AGENT_INPUT:
      case ContextRecordKind.RUNTIME_GUARDRAIL:
        return 1000;
      case ContextRecordKind.TOOL_EXECUTION_SUMMARY:
      case ContextRecordKind.TOOL_INTENT:
      case ContextRecordKind.TOOL_OBSERVATION:
        return 900;
      case ContextRecordKind.TASK_STATE:
      case ContextRecordKind.CONTEXT_STATUS:
        return 820;
      case ContextRecordKind.HISTORY_SUMMARY:
        return 760;
      case ContextRecordKind.ASSISTANT_REPLY:
        return 250;
      case ContextRecordKind.ASSISTANT_REASONING:
        return 120;
      default:
        return 500;
    }
  })();

  return base + recentBoost * 30 + index * 0.001;
}

function canTruncate(record) {
  return record?.kind === ContextRecordKind.ASSISTANT_REPLY
    || record?.kind === ContextRecordKind.ASSISTANT_REASONING
    || record?.kind === ContextRecordKind.HISTORY_SUMMARY;
}

function truncateRecord(record, availableChars) {
  const text = stringifyContent(record?.content);
  const limit = Math.max(MIN_RECORD_CONTENT_CHARS, Math.floor(availableChars));
  if (text.length <= limit) {
    return record;
  }

  return {
    ...record,
    content: `${text.slice(0, limit)}\n...（已按结构化预算截断；完整内容保留在原始会话记录中）`,
    metadata: {
      ...(record.metadata ?? {}),
      budgetTruncated: true,
      originalLength: text.length
    }
  };
}

export class ContextBudget {
  constructor(options = {}) {
    this._options = normalizeBudgetOptions(options);
  }

  apply(records = [], options = {}) {
    const budget = normalizeBudgetOptions({ ...this._options, ...options });
    if (!Array.isArray(records) || records.length === 0) {
      return { records, budgeted: false, removed: [], truncated: [] };
    }

    const totalChars = records.reduce((sum, record) => sum + estimateRecordChars(record), 0);
    if (totalChars <= budget.maxModelChars) {
      return { records: records.slice(), budgeted: false, removed: [], truncated: [] };
    }

    const ranked = records
      .map((record, index) => ({
        record,
        index,
        priority: recordPriority(record, index, records.length, budget),
        chars: estimateRecordChars(record)
      }))
      .sort((a, b) => {
        if (b.priority !== a.priority) {return b.priority - a.priority;}
        return b.index - a.index;
      });

    const selected = [];
    const removed = [];
    let usedChars = 0;

    for (const item of ranked) {
      if (usedChars + item.chars <= budget.maxModelChars || selected.length === 0) {
        selected.push(item);
        usedChars += item.chars;
      } else {
        removed.push(item.record);
      }
    }

    const truncated = [];
    if (usedChars > budget.maxModelChars) {
      selected.sort((a, b) => a.priority - b.priority || a.index - b.index);
      for (let i = 0; i < selected.length && usedChars > budget.maxModelChars; i++) {
        const item = selected[i];
        if (!canTruncate(item.record)) {continue;}
        const overage = usedChars - budget.maxModelChars;
        const currentText = stringifyContent(item.record.content);
        const targetLength = Math.max(MIN_RECORD_CONTENT_CHARS, currentText.length - overage - 260);
        if (targetLength >= currentText.length) {continue;}
        const nextRecord = truncateRecord(item.record, targetLength);
        const nextChars = estimateRecordChars(nextRecord);
        usedChars = usedChars - item.chars + nextChars;
        item.record = nextRecord;
        item.chars = nextChars;
        truncated.push(nextRecord);
      }
    }

    return {
      records: selected.sort((a, b) => a.index - b.index).map(item => item.record),
      budgeted: true,
      removed,
      truncated
    };
  }
}
