/**
 * 会话（turn）窗口工具
 *
 * 聊天区只加载有限的会话历史：从服务端按“从最新一端向前”的窗口取一批轮次，
 * “加载更多”时向更早方向扩展。这里集中放置窗口合并、排序与高度估算的纯函数，
 * 方便单元测试与复用。
 */

import type {
  CompressionSummary,
  StructuredConversationTurn,
  TurnPagination,
} from '../types';

const turnSortTime = (turn: StructuredConversationTurn) =>
  new Date(turn.startedAt || 0).getTime();

/** 按 id 去重合并两批轮次，并按开始时间升序排列（旧 → 新） */
export const mergeTurnsById = (
  existing: StructuredConversationTurn[],
  incoming: StructuredConversationTurn[]
): StructuredConversationTurn[] => {
  const byId = new Map<string, StructuredConversationTurn>();
  for (const turn of existing) {
    if (turn?.id) byId.set(turn.id, turn);
  }
  for (const turn of incoming) {
    if (turn?.id) byId.set(turn.id, turn);
  }
  return [...byId.values()].sort((a, b) => {
    const delta = turnSortTime(a) - turnSortTime(b);
    if (delta !== 0) return delta;
    return String(a.id).localeCompare(String(b.id));
  });
};

/** 按时间去重合并压缩摘要（旧 → 新） */
export const mergeSummaries = (
  existing: CompressionSummary[],
  incoming: CompressionSummary[]
): CompressionSummary[] => {
  const byId = new Map<string, CompressionSummary>();
  for (const summary of existing) {
    if (summary?.id) byId.set(summary.id, summary);
  }
  for (const summary of incoming) {
    if (summary?.id) byId.set(summary.id, summary);
  }
  return [...byId.values()].sort((a, b) => {
    const aTime = new Date(a.createdAt || 0).getTime();
    const bTime = new Date(b.createdAt || 0).getTime();
    if (aTime !== bTime) return aTime - bTime;
    return String(a.id).localeCompare(String(b.id));
  });
};

/**
 * 计算是否还有更早的历史可加载。
 * 优先使用服务端返回的 turnPagination.hasMore；服务端未开启分页时退化为启发式：
 * 本批拉满 limit 且服务端确认总数未知时按“可能还有”处理。
 */
export const resolveHasMoreTurns = (
  pagination: TurnPagination | undefined,
  fetchedCount: number,
  batchLimit: number
): boolean => {
  if (pagination) {
    return pagination.hasMore;
  }
  return fetchedCount >= batchLimit;
};

/** 单轮展示高度的粗略估算（像素），用于未渲染占位 */
export const estimateTurnHeight = (turn: StructuredConversationTurn): number => {
  const records = turn.records?.length ?? turn.recordCount ?? 1;
  // 每条记录约 88px（含间距），轮次头部约 36px，轮次间距 24px。
  return 36 + records * 88 + 24;
};

/** 压缩摘要块的估算高度 */
export const estimateSummaryHeight = (): number => 140;

/** 窗口内记录总数（用于“N 条新消息”提示） */
export const countWindowRecords = (
  turns: StructuredConversationTurn[]
): number =>
  turns.reduce((sum, turn) => sum + (turn.records?.length ?? 0), 0);

/**
 * root 智能体的信封格式（模型上下文需要 from/to/taskId，记录里存的是完整信封）：
 * from=…\nto=…\ntaskId=…\npayload=<正文>
 */
const ROOT_ENVELOPE_RE = /^from=[^\n]*\nto=[^\n]*\ntaskId=[^\n]*\npayload=/;

/** 非 root 智能体收到的用户消息表头 */
const USER_HEADER_RE = /^【来自用户的消息】\r?\n/;

/**
 * 从记录内容中提取“要展示的正文”：
 * - root 信封格式 → 只取 payload 部分（from/to/taskId 属于元信息）；
 * - 【来自用户的消息】表头 → 去掉表头行；
 * - 其余原样返回。
 */
export const extractRecordDisplayText = (content: string): string => {
  const text = content ?? '';
  const envelope = ROOT_ENVELOPE_RE.exec(text);
  if (envelope) {
    return text.slice(envelope[0].length);
  }
  return text.replace(USER_HEADER_RE, '');
};

/** 提取正文并归一化（去首尾空白），用于占位吸收的比较 */
export const comparableRecordText = (content: string): string =>
  extractRecordDisplayText(content ?? '').trim();
