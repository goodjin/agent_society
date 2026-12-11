import React, { useMemo, useRef } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  History,
  Loader2,
} from 'lucide-react';
import type {
  CompressionSummary,
  StructuredContextRecord,
  StructuredConversationTurn,
} from '../../types';
import { MessageBubble } from './MessageBubble';
import type { BubbleMetaField, BubbleTone } from './MessageBubble';
import { VirtualItemWindow } from './VirtualItemWindow';
import { extractRecordDisplayText } from '../../utils/turnWindow';
import { presentMessage } from '../../utils/messagePresentation';

type TimelineItem =
  | { type: 'summary'; key: string; summary: CompressionSummary }
  | {
      type: 'turn';
      key: string;
      index: number;
      turn: StructuredConversationTurn;
    };

interface StructuredConversationHistoryProps {
  turns: StructuredConversationTurn[];
  compressionSummaries?: CompressionSummary[];
  isLoading?: boolean;
  /** 是否还有更早的历史可以加载 */
  hasMoreTurns?: boolean;
  /** 正在加载更早的历史 */
  isLoadingMore?: boolean;
  /** 点击“加载更多”回调 */
  onLoadMore?: () => void;
  /**
   * 滚动容器引用（由页面持有以便贴底滚动）。
   * 提供后组件不再自建滚动容器（embedded 模式）。
   */
  scrollRootRef?: React.RefObject<HTMLElement | null>;
}

const rightAlignedKinds = new Set(['user_input', 'agent_input']);

/**
 * 默认直接展示的对话内容记录：用户/智能体输入与模型回复（含历史摘要）。
 * 其余记录（工具调用、推理过程、注入的上下文状态、系统提示等）属于过程元信息，
 * 收进每轮的折叠开关里，展开仍可查看。
 */
const CONTENT_RECORD_KINDS = new Set([
  'user_input',
  'agent_input',
  'assistant_reply',
  'history_summary',
]);

const splitTurnRecords = (records: StructuredContextRecord[]) => {
  const content: StructuredContextRecord[] = [];
  const process: StructuredContextRecord[] = [];
  for (const record of records) {
    if (CONTENT_RECORD_KINDS.has(record.kind)) {
      content.push(record);
    } else {
      process.push(record);
    }
  }
  return { content, process };
};

/** 轮次结果的展示文案 */
const TURN_OUTCOME_LABELS: Record<string, string> = {
  replied: '已回复',
  failed: '处理失败',
  interrupted: '已打断',
};

const getTurnOutcomeLabel = (outcome: string) =>
  TURN_OUTCOME_LABELS[outcome] ?? outcome;

const getTurnOutcomeClass = (outcome: string) =>
  outcome === 'failed'
    ? 'is-failed'
    : outcome === 'interrupted'
      ? 'is-interrupted'
      : '';

/** 失败轮次的原因（写入轮次 metadata 的 errorType/errorMessage/reason） */
export const getTurnFailureReason = (
  turn: StructuredConversationTurn
): string => {
  const meta = (turn.metadata ?? {}) as Record<string, unknown>;
  const readString = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value : '';
  const errorType = readString(meta.errorType);
  const detail =
    readString(meta.errorMessage) ||
    readString(meta.error) ||
    readString(meta.reason);
  return detail || errorType || '未知原因';
};

export const getContextRecordAlignment = (kind: string) =>
  rightAlignedKinds.has(kind) ? 'right' : 'left';

export const getContextRecordTitle = (kind: string) => {
  const titles: Record<string, string> = {
    user_input: '用户输入',
    agent_input: '其他智能体输入',
    assistant_reply: '模型回复',
    assistant_reasoning: '模型推理过程',
    tool_intent: '工具执行过程',
    tool_observation: '工具执行过程',
    tool_execution_summary: '工具执行过程',
    history_summary: '历史摘要',
    context_status: '上下文状态',
    runtime_guardrail: '运行时提示',
    system_prompt: '系统提示',
    task_state: '任务状态',
  };
  return titles[kind] || '上下文记录';
};

export const getRecordDisplayContent = (record: StructuredContextRecord) => {
  if (
    record.kind === 'tool_execution_summary' ||
    record.kind === 'tool_intent' ||
    record.kind === 'tool_observation'
  ) {
    return record.semanticDescription || record.content || '工具执行记录';
  }
  // 记录里存的是模型上下文用的完整内容（root 会带 from/to/taskId 信封），
  // 展示时只取正文部分；完整内容仍可在“查看详情”里看到。
  const text = extractRecordDisplayText(
    record.content || record.semanticDescription || ''
  );
  return record.kind === 'assistant_reply' || record.kind === 'agent_input'
    ? presentMessage(text).content
    : text;
};

const recordTones: Record<string, BubbleTone> = {
  user_input: 'user',
  agent_input: 'user',
  assistant_reply: 'agent',
  assistant_reasoning: 'agent',
  tool_intent: 'tool',
  tool_observation: 'tool',
  tool_execution_summary: 'tool',
  history_summary: 'summary',
  context_status: 'system',
  runtime_guardrail: 'system',
  system_prompt: 'system',
  task_state: 'system',
};

const getContextRecordTone = (kind: string): BubbleTone =>
  recordTones[kind] || 'agent';

const formatTime = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatFullTime = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN');
};

const buildTimeline = (
  turns: StructuredConversationTurn[],
  summaries: CompressionSummary[]
): TimelineItem[] => {
  const summariesByStart = new Map<number, CompressionSummary[]>();
  const coveredIndexes = new Set<number>();

  for (const summary of summaries) {
    const start = summary.range?.startIndex;
    const end = summary.range?.endIndex;
    if (!start || !end) continue;
    const list = summariesByStart.get(start) ?? [];
    list.push(summary);
    summariesByStart.set(start, list);
    for (let index = start; index <= end; index += 1) {
      coveredIndexes.add(index);
    }
  }

  const items: TimelineItem[] = [];
  turns.forEach((turn, turnIndex) => {
    const index = turnIndex + 1;
    for (const summary of summariesByStart.get(index) ?? []) {
      items.push({
        type: 'summary',
        key: `summary-${summary.id}`,
        summary,
      });
    }
    if (!coveredIndexes.has(index)) {
      items.push({ type: 'turn', key: turn.id, index, turn });
    }
  });

  for (const summary of summaries) {
    const start = summary.range?.startIndex;
    if (!start || start > turns.length) {
      items.push({
        type: 'summary',
        key: `summary-${summary.id}`,
        summary,
      });
    }
  }

  return items;
};

/** 从结构化记录构造详情模态框的元信息字段 */
const buildRecordDetailFields = (
  record: StructuredContextRecord,
  title: string
): BubbleMetaField[] => [
  { label: '类型', value: title },
  { label: '记录 ID', value: record.id, mono: true },
  { label: '所属轮次', value: record.turnId ?? '-', mono: true },
  { label: '智能体', value: record.agentId ?? '-', mono: true },
  { label: '任务', value: record.taskId ?? '-', mono: true },
  { label: '角色', value: record.role ?? '-' },
  {
    label: '来源',
    value: record.source
      ? `${record.source.type ?? 'unknown'}${record.source.id ? ` · ${record.source.id}` : ''}`
      : '-',
    mono: true,
  },
  { label: '序列号', value: String(record.sequence ?? '-') },
  { label: '时间', value: formatFullTime(record.createdAt) || '-' },
];

const recordToBubble = (record: StructuredContextRecord) => {
  const title = getContextRecordTitle(record.kind);
  const presentation =
    record.kind === 'assistant_reply' || record.kind === 'agent_input'
      ? presentMessage(
          extractRecordDisplayText(
            record.content || record.semanticDescription || ''
          )
        )
      : {
          content: getRecordDisplayContent(record),
          reasoning: '',
          isError: false,
        };
  return (
    <MessageBubble
      key={record.id}
      align={getContextRecordAlignment(record.kind)}
      tone={presentation.isError ? 'error' : getContextRecordTone(record.kind)}
      content={
        record.kind === 'assistant_reasoning' ? '' : presentation.content
      }
      reasoning={
        record.kind === 'assistant_reasoning'
          ? presentation.content
          : presentation.reasoning
      }
      detailTitle={title}
      detailFields={buildRecordDetailFields(record, title)}
      detailRaw={record.raw ?? record}
      testId={`record-${record.kind}`}
    />
  );
};

const summaryToBubble = (summary: CompressionSummary) => {
  const start = summary.range?.startIndex;
  const end = summary.range?.endIndex;
  const title = start && end ? `第 ${start}-${end} 轮摘要` : '历史摘要';
  const record: StructuredContextRecord = {
    id: summary.id,
    turnId: null,
    agentId: summary.agentId,
    taskId: null,
    kind: 'history_summary',
    role: 'system',
    source: { type: 'runtime', id: 'turn_compression_manager' },
    sequence: start ?? 0,
    content: summary.content,
    semanticDescription: title,
    raw: summary,
    metadata: summary.metadata ?? {},
    references: { turnIds: summary.range?.turnIds ?? [] },
    createdAt: summary.createdAt,
  };
  return (
    <MessageBubble
      key={`summary-bubble-${summary.id}`}
      tone="summary"
      content={summary.content}
      detailTitle={title}
      detailFields={buildRecordDetailFields(record, title)}
      detailRaw={summary}
      testId="record-history_summary"
    />
  );
};

const estimateItemHeight = (item: TimelineItem): number => {
  if (item.type === 'summary') return 140;
  // 折叠后每轮 = 轮次分隔 + 内容记录（过程记录只占一行开关高度）
  const { content, process } = splitTurnRecords(item.turn.records ?? []);
  return 48 + content.length * 102 + (process.length > 0 ? 36 : 0);
};

/** 顶部“加载更多”按钮：滚动到顶部即可见 */
export const LoadMoreTurnsButton: React.FC<{
  hasMore: boolean;
  loading: boolean;
  onClick: () => void;
}> = ({ hasMore, loading, onClick }) => {
  if (!hasMore) return null;
  return (
    <div className="flex justify-center py-3" data-testid="load-more-turns">
      <button
        type="button"
        onClick={onClick}
        disabled={loading}
        className="ws-load-more"
        data-action="load-more"
      >
        {loading ? (
          <>
            <Loader2 size={14} className="animate-spin" />
            正在加载更早的会话...
          </>
        ) : (
          <>
            <History size={14} />
            加载更早的会话
            <ChevronDown size={14} className="opacity-60" />
          </>
        )}
      </button>
    </div>
  );
};

export const StructuredConversationHistory: React.FC<
  StructuredConversationHistoryProps
> = ({
  turns,
  compressionSummaries = [],
  isLoading = false,
  hasMoreTurns = false,
  isLoadingMore = false,
  onLoadMore,
  scrollRootRef,
}) => {
  const internalScrollRef = useRef<HTMLDivElement | null>(null);
  const rootRef = scrollRootRef ?? internalScrollRef;
  const timeline = useMemo(
    () => buildTimeline(turns, compressionSummaries),
    [turns, compressionSummaries]
  );

  const body =
    timeline.length === 0 ? null : (
      <div className="pb-2">
        <LoadMoreTurnsButton
          hasMore={hasMoreTurns}
          loading={isLoadingMore}
          onClick={() => onLoadMore?.()}
        />
        <VirtualItemWindow
          items={timeline}
          getItemKey={item => item.key}
          estimateHeight={estimateItemHeight}
          scrollRootRef={rootRef}
          renderItem={item => {
            if (item.type === 'summary') {
              return summaryToBubble(item.summary);
            }
            const { content, process } = splitTurnRecords(item.turn.records);
            const outcome = item.turn.outcome ?? '';
            return (
              <section className="py-1" data-turn-id={item.turn.id}>
                <div className="ws-turn-divider">
                  <span className="ws-turn-badge">第 {item.index} 轮</span>
                  {outcome && (
                    <span
                      className={`ws-turn-outcome ${getTurnOutcomeClass(outcome)}`}
                      data-outcome={outcome}
                    >
                      {getTurnOutcomeLabel(outcome)}
                    </span>
                  )}
                  {item.turn.startedAt && (
                    <span className="ws-turn-time">
                      {formatTime(item.turn.startedAt)}
                    </span>
                  )}
                </div>
                {outcome === 'failed' && (
                  <div className="ws-turn-failure" data-testid="turn-failure">
                    <AlertCircle size={13} className="mt-0.5 shrink-0" />
                    <div className="min-w-0 whitespace-pre-wrap break-words">
                      {getTurnFailureReason(item.turn)}
                    </div>
                  </div>
                )}
                <div className="pt-2">
                  {content.map(record => recordToBubble(record))}
                  {process.length > 0 && (
                    <details
                      className="ws-process-toggle"
                      data-testid="process-records"
                      data-process-count={process.length}
                    >
                      <summary>
                        <ChevronRight
                          size={12}
                          className="ws-process-chevron"
                        />
                        过程记录 · {process.length} 条（工具调用 / 推理 /
                        系统上下文）
                      </summary>
                      <div className="pt-2">
                        {process.map(record => recordToBubble(record))}
                      </div>
                    </details>
                  )}
                </div>
              </section>
            );
          }}
        />
      </div>
    );

  if (scrollRootRef) {
    // embedded：滚动容器由页面持有
    return (
      <div className="px-4 py-3" data-testid="structured-history">
        {isLoading && turns.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-500 dark:text-gray-400">
            加载消息中...
          </div>
        ) : timeline.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-500 dark:text-gray-400">
            暂无结构化会话历史
          </div>
        ) : (
          body
        )}
      </div>
    );
  }

  // standalone：自建滚动容器
  return (
    <div
      ref={internalScrollRef}
      className="ws-scroll flex-1 overflow-y-auto px-4 py-3"
    >
      {isLoading && turns.length === 0 ? (
        <div className="flex h-full items-center justify-center text-sm text-gray-500 dark:text-gray-400">
          加载消息中...
        </div>
      ) : timeline.length === 0 ? (
        <div className="flex h-full items-center justify-center text-sm text-gray-500 dark:text-gray-400">
          暂无结构化会话历史
        </div>
      ) : (
        body
      )}
    </div>
  );
};
