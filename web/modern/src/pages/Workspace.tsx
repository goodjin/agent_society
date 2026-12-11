import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Bot,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Check,
  ArrowDown,
} from 'lucide-react';
import type { Agent } from '../types/agent';
import type {
  CompressionSummary,
  Message,
  StructuredConversationTurn,
  StructuredMessagesPayload,
  TurnPagination,
} from '../types';
import {
  messagesApi,
  agentsApi,
  agentHostApi,
  type AgentHostSessionState,
} from '../services/api';
import { StructuredConversationHistory } from '../components/messages/StructuredConversationHistory';
import { MessageList } from '../components/messages/MessageList';
import { MessageBubble } from '../components/messages/MessageBubble';
import {
  hasReplyOutcome,
  sessionPhaseLabel,
  REPLY_WARNING_MS,
  type ReplyWatch,
} from '../utils/conversationMonitor';
import { sortWorkspaceAgents } from '../utils/workspace';
import {
  mergeSummaries,
  mergeTurnsById,
  comparableRecordText,
} from '../utils/turnWindow';
import {
  loadSendShortcutMode,
  resolveSendIntent,
  saveSendShortcutMode,
  type SendShortcutMode,
} from '../utils/sendShortcut';
import { useStickToBottom } from '../hooks/useStickToBottom';

import { roundIndicator, latestSessionForAgent, type RoundIndicator } from '../utils/agentPresentation';

const indicatorClasses: Record<RoundIndicator['tone'], string> = {
  inactive: 'bg-gray-50 text-gray-600 border-gray-200',
  progress: 'bg-blue-50 text-blue-700 border-blue-200',
  confirm: 'bg-amber-50 text-amber-700 border-amber-200',
  error: 'bg-red-50 text-red-700 border-red-200',
};

type PendingMessage = {
  id: string;
  to: string;
  content: string;
  createdAt: Date;
  status: 'sending' | 'sent' | 'failed';
  sentAt?: number;
  error?: string;
  /** 后端受理后返回的消息 id：占位吸收首选按它精确去重 */
  messageId?: string;
  /**
   * 发送时历史里与这条内容一致的记录条数。
   * 仅在拿不到消息 id 时作为兜底：占位吸收按“条数超过基线”判定。
   */
  baseline: number;
};

// 会话打开期间持续监视，等待时间只用于提示，不能作为停止轮询的条件。
const WATCH_INTERVAL_MS = 2_000;

// 会话历史分批加载：首次只取最新一批轮次，拉到顶部后由用户点击加载更早的批次
const TURN_BATCH = 20;
// 平铺消息（结构化视图不可用时的降级）单批上限
const FLAT_BATCH = 200;
// 已加载轮次的保护上限，避免极端情况下无限累积
const MAX_LOADED_TURNS = 400;

/** 历史里与给定正文完全一致的记录条数（提取 payload 后精确比较，不做子串匹配） */
const countMatchingInputs = (displayed: string[], content: string) => {
  const target = comparableRecordText(content);
  if (!target) {
    return 0;
  }
  return displayed.reduce(
    (sum, text) => sum + (comparableRecordText(text) === target ? 1 : 0),
    0
  );
};

/** 判断某条消息 id 是否已进入当前展示的历史（结构化看轮次 trigger，平铺看消息 id） */
const makeHistoryHasMessageId = (
  structuredAvailable: boolean,
  turns: StructuredConversationTurn[],
  flatMessages: Message[]
) => {
  if (structuredAvailable) {
    const ids = new Set(
      turns
        .map(turn => turn.trigger?.messageId ?? null)
        .filter((id): id is string => Boolean(id))
    );
    return (messageId: string) => ids.has(messageId);
  }
  const ids = new Set(flatMessages.map(message => message.id).filter(Boolean));
  return (messageId: string) => ids.has(messageId);
};

/** 等待回复时的打字指示器 */
const TypingIndicator: React.FC<{ label: string }> = ({ label }) => (
  <div
    className="ws-msg-row justify-start ws-msg-in"
    data-testid="typing-indicator"
  >
    <div className="ws-bubble ws-bubble-agent ws-typing">
      <span className="ws-typing-dot" />
      <span className="ws-typing-dot" />
      <span className="ws-typing-dot" />
      <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
        {label}
      </span>
    </div>
  </div>
);

export const Workspace: React.FC = () => {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [hostSessions, setHostSessions] = useState<AgentHostSessionState[]>([]);
  const [pendingMessages, setPendingMessages] = useState<PendingMessage[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('root');
  const [flatMessages, setFlatMessages] = useState<Message[]>([]);
  const [turns, setTurns] = useState<StructuredConversationTurn[]>([]);
  const [summaries, setSummaries] = useState<CompressionSummary[]>([]);
  const [turnPagination, setTurnPagination] = useState<TurnPagination | null>(
    null
  );
  const [structuredAvailable, setStructuredAvailable] = useState(false);
  const [flatTotal, setFlatTotal] = useState(0);
  const [draftMessage, setDraftMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [replyWatches, setReplyWatches] = useState<ReplyWatch[]>([]);
  const [monitorTime, setMonitorTime] = useState(Date.now());
  const [hostStatusError, setHostStatusError] = useState<string | null>(null);
  const [sendMode, setSendMode] = useState<SendShortcutMode>(() =>
    loadSendShortcutMode()
  );

  // 加载请求序号：切换会话时丢弃过期响应，避免旧数据写进新会话
  const loadSeqRef = useRef(0);

  // 列表不展示「用户」端点（收件箱视角，不是可对话的智能体）
  const sortedAgents = useMemo(
    () => sortWorkspaceAgents(agents).filter(agent => agent.id !== 'user'),
    [agents]
  );

  const selectedAgent = useMemo(
    () => sortedAgents.find(agent => agent.id === selectedAgentId) ?? null,
    [sortedAgents, selectedAgentId]
  );

  const visiblePending = pendingMessages.filter(
    item => item.to === selectedAgentId
  );

  // 是否正在等待智能体回复（打字指示器会撑高底部内容）
  const selectedSession = latestSessionForAgent(hostSessions, selectedAgentId);
  const visibleWatches = replyWatches.filter(
    watch => watch.agentId === selectedAgentId
  );
  const watchingReply = visibleWatches.length > 0;
  const selectedIndicator = selectedAgent ? roundIndicator(selectedAgent, selectedSession) : null;
  const showWaiting = sendingMessage || (selectedIndicator?.tone !== 'error' && selectedIndicator?.tone !== 'inactive' && (
    watchingReply || selectedIndicator?.tone === 'progress' || selectedIndicator?.tone === 'confirm'
  ));
  const overdueWatches =
    selectedSession?.phase === 'awaiting_reply'
      ? []
      : visibleWatches.filter(
          watch => monitorTime - watch.startedAt >= REPLY_WARNING_MS
        );

  // 内容规模变化时触发贴底 hook 的跟随/计数逻辑：
  // 除历史轮次外还包含待发送占位与等待指示，保证“发出消息立刻贴底”。
  const contentKey = `${selectedAgentId}|${visiblePending.length}|${
    showWaiting ? 'waiting' : 'idle'
  }|${
    structuredAvailable
      ? `${turns.length}:${turns.reduce((sum, turn) => sum + (turn.records?.length ?? 0), 0)}`
      : `flat:${flatMessages.length}`
  }`;
  const stick = useStickToBottom(contentKey);

  const changeSendMode = useCallback((mode: SendShortcutMode) => {
    setSendMode(mode);
    saveSendShortcutMode(mode);
  }, []);

  /** 会话槽位的回合状态（宿主投影）：界面按它呈现，不按通道状态报警。 */
  const loadHostSessions = useCallback(async () => {
    try {
      const response = await agentHostApi.getStatus();
      if (response.success && response.data) {
        setHostSessions(response.data.sessions ?? []);
        setHostStatusError(null);
      } else {
        setHostStatusError(response.error || '会话状态加载失败');
      }
    } catch (error) {
      setHostStatusError(
        error instanceof Error ? error.message : String(error)
      );
    }
  }, []);

  const hostSessionsByAgent = useMemo(() => {
    const map = new Map<string, AgentHostSessionState>();
    for (const session of hostSessions) {
      if (session.agentId) {
        map.set(session.agentId, latestSessionForAgent(hostSessions, session.agentId)!);
      }
    }
    return map;
  }, [hostSessions]);

  const loadAgents = useCallback(async () => {
    try {
      const response = await agentsApi.getAll();
      if (!response.success || !response.data) {
        setAgentsError(response.error || '智能体列表加载失败');
        return;
      }
      setAgentsError(null);
      const nextAgents = sortWorkspaceAgents(response.data.agents);
      setAgents(response.data.agents);
      if (
        nextAgents.length > 0 &&
        !nextAgents.some(agent => agent.id === selectedAgentId)
      ) {
        setSelectedAgentId(
          nextAgents.find(agent => agent.id === 'root')?.id ?? nextAgents[0].id
        );
      }
    } catch (error) {
      setAgentsError(
        error instanceof Error ? error.message : '智能体列表加载失败'
      );
    }
  }, [selectedAgentId]);

  const applyHistoryPayload = useCallback(
    (payload: StructuredMessagesPayload, mode: 'replace' | 'merge') => {
      const available = Boolean(payload.structured?.available);
      setStructuredAvailable(available);

      if (available) {
        const incomingTurns = payload.turns;
        const incomingSummaries = payload.compressionSummaries;
        if (mode === 'replace') {
          setTurns(incomingTurns);
          setSummaries(incomingSummaries);
        } else {
          setTurns(previous => {
            const merged = mergeTurnsById(previous, incomingTurns);
            return merged.length > MAX_LOADED_TURNS
              ? merged.slice(merged.length - MAX_LOADED_TURNS)
              : merged;
          });
          setSummaries(previous => mergeSummaries(previous, incomingSummaries));
        }
        setTurnPagination(payload.turnPagination ?? null);
        setFlatMessages(payload.messages);
        setFlatTotal(payload.messagesTotal ?? payload.messages.length);
      } else {
        const latest = payload.messages;
        // 服务端平铺分页从最旧端切片：首屏需要的是最新一页，必要时补一次取尾请求
        const pagination = payload.messagesPagination;
        if (
          pagination &&
          pagination.offset === 0 &&
          pagination.hasMore &&
          (payload.messagesTotal ?? 0) > latest.length
        ) {
          return { needsLatestTail: true };
        }
        if (mode === 'replace') {
          setFlatMessages(latest);
        } else {
          setFlatMessages(previous => {
            const byId = new Map(
              previous.map(message => [message.id, message])
            );
            for (const message of latest) byId.set(message.id, message);
            return [...byId.values()].sort(
              (a, b) =>
                new Date(a.timestamp).getTime() -
                new Date(b.timestamp).getTime()
            );
          });
        }
        setFlatTotal(payload.messagesTotal ?? latest.length);
        setTurns([]);
        setSummaries([]);
        setTurnPagination(null);
      }
      return { needsLatestTail: false };
    },
    []
  );

  /** 加载当前会话的有限历史窗口（结构化视图按轮次取最新一批） */
  const loadMessages = useCallback(
    async (
      agentId: string,
      options: { silent?: boolean } = {}
    ): Promise<StructuredMessagesPayload | null> => {
      const seq = ++loadSeqRef.current;
      if (!options.silent) {
        setLoadingMessages(true);
      }
      try {
        const response = await messagesApi.getStructured({
          agentId,
          turnLimit: TURN_BATCH,
          turnOffset: 0,
          limit: FLAT_BATCH,
          offset: 0,
        });
        if (seq !== loadSeqRef.current) {
          return null;
        }
        if (!response.success || !response.data) {
          setMessagesError(response.error || '会话加载失败');
          return null;
        }

        const payload = response.data;
        const result = applyHistoryPayload(
          payload,
          options.silent ? 'merge' : 'replace'
        );

        if (result.needsLatestTail) {
          // 平铺模式：重新按“最新一页”取一次
          const total = payload.messagesTotal ?? 0;
          const tailOffset = Math.max(0, total - FLAT_BATCH);
          const tailResponse = await messagesApi.getStructured({
            agentId,
            limit: FLAT_BATCH,
            offset: tailOffset,
          });
          if (seq !== loadSeqRef.current) {
            return null;
          }
          if (tailResponse.success && tailResponse.data) {
            setMessagesError(null);
            applyHistoryPayload(
              tailResponse.data,
              options.silent ? 'merge' : 'replace'
            );
            return tailResponse.data;
          }
          setMessagesError(tailResponse.error || '会话加载失败');
          return null;
        }
        setMessagesError(null);
        return payload;
      } catch (error) {
        if (seq === loadSeqRef.current) {
          setMessagesError(
            error instanceof Error ? error.message : '会话加载失败'
          );
        }
        return null;
      } finally {
        if (seq === loadSeqRef.current) {
          setLoadingMessages(false);
        }
      }
    },
    [applyHistoryPayload]
  );

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  // 切换会话：清空窗口状态后加载最新一批
  useEffect(() => {
    setTurns([]);
    setSummaries([]);
    setTurnPagination(null);
    setFlatMessages([]);
    setFlatTotal(0);
    setMessagesError(null);
    stick.snapToBottom();
    void loadMessages(selectedAgentId);
    return () => {
      loadSeqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAgentId, loadMessages]);

  // ── 会话区滚动规则 ────────────────────────────────────────────────────
  // 点进会话（首次内容上屏）一律自动贴底，不做跨刷新的阅读位置恢复；
  // 只有用户在当前视图里手动向上拉动到某条历史消息时，才停在那个位置
  // （由 useStickToBottom 的“脱离底部”逻辑保证，新内容只计数不拉拽）。

  /** 顶部“加载更早的会话”：每次点击向更早方向扩展一批 */
  const loadMoreTurns = useCallback(async () => {
    if (isLoadingMore || loadingMessages || !structuredAvailable) {
      return;
    }
    const total = turnPagination?.total ?? turns.length;
    const nextOffset = Math.max(0, total - turns.length);
    if (nextOffset <= 0) {
      return;
    }

    const container = stick.containerRef.current;
    const previousHeight = container?.scrollHeight ?? 0;
    setIsLoadingMore(true);
    try {
      const response = await messagesApi.getStructured({
        agentId: selectedAgentId,
        turnLimit: TURN_BATCH,
        turnOffset: nextOffset,
        limit: FLAT_BATCH,
      });
      if (!response.success || !response.data) {
        setMessagesError(response.error || '加载更早的会话失败');
        return;
      }
      setTurns(previous => mergeTurnsById(response.data!.turns, previous));
      setSummaries(previous =>
        mergeSummaries(response.data!.compressionSummaries, previous)
      );
      setTurnPagination(response.data.turnPagination ?? null);
      // 新增内容都在视口上方（以占位渲染），渲染完成后补偿滚动位置，避免视口跳动
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const el = stick.containerRef.current;
          if (el) {
            el.scrollTop += el.scrollHeight - previousHeight;
          }
        });
      });
    } catch (error) {
      setMessagesError(
        error instanceof Error ? error.message : '加载更早的会话失败'
      );
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    isLoadingMore,
    loadingMessages,
    structuredAvailable,
    turnPagination,
    turns,
    selectedAgentId,
    stick.containerRef,
  ]);

  const hasMoreTurns = structuredAvailable
    ? (turnPagination?.hasMore ?? false)
    : false;

  /** 平铺降级模式下的“加载更早消息” */
  const loadEarlierFlat = useCallback(async () => {
    if (isLoadingMore || structuredAvailable) {
      return;
    }
    const loaded = flatMessages.length;
    const nextOffset = Math.max(0, flatTotal - loaded - FLAT_BATCH);
    if (flatTotal - loaded <= 0 || nextOffset >= flatTotal) {
      return;
    }
    setIsLoadingMore(true);
    try {
      const response = await messagesApi.getStructured({
        agentId: selectedAgentId,
        limit: FLAT_BATCH,
        offset: nextOffset,
      });
      if (!response.success || !response.data) {
        return;
      }
      setFlatMessages(previous => {
        const byId = new Map(previous.map(message => [message.id, message]));
        for (const message of response.data!.messages) {
          byId.set(message.id, message);
        }
        return [...byId.values()].sort(
          (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        );
      });
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    isLoadingMore,
    structuredAvailable,
    flatMessages,
    flatTotal,
    selectedAgentId,
  ]);

  const refreshAll = async () => {
    void loadHostSessions();
    void loadAgents();
    await loadMessages(selectedAgentId);
  };

  const updatePending = (id: string, patch: Partial<PendingMessage> | null) => {
    setPendingMessages(current =>
      patch === null
        ? current.filter(item => item.id !== id)
        : current.map(item => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  // 先把用户消息上屏（发送中），再调用后端。后端受理后标记为已发送，占位一直保留到
  // 历史里真正出现这条消息为止；失败则保留并允许重试。
  const deliverPending = async (pending: PendingMessage) => {
    updatePending(pending.id, { status: 'sending', error: undefined });
    setSendingMessage(true);
    try {
      const startedAt = Date.now();
      const baselineMessageIds = flatMessages.map(message => message.id);
      const response = await messagesApi.send({
        to: pending.to,
        content: pending.content,
      });
      if (!response.success) {
        updatePending(pending.id, {
          status: 'failed',
          error: response.error || '消息发送失败',
        });
        return;
      }
      updatePending(pending.id, {
        status: 'sent',
        sentAt: Date.now(),
        messageId: response.data?.messageId,
      });
      setReplyWatches(current => [
        ...current.filter(watch => watch.id !== pending.id),
        {
          id: pending.id,
          agentId: pending.to,
          messageId: response.data?.messageId,
          taskId: response.data?.taskId,
          startedAt,
          baselineMessageIds,
        },
      ]);
    } catch (error) {
      updatePending(pending.id, {
        status: 'failed',
        error: error instanceof Error ? error.message : '消息发送失败',
      });
    } finally {
      setSendingMessage(false);
    }
  };

  // 界面展示的用户输入（用于移除已被历史吸收的占位）。
  // 统一提取正文（root 记录带 from/to/taskId 信封），保证与占位内容可比。
  const displayedInputs = useMemo(() => {
    if (structuredAvailable) {
      return turns.flatMap(turn =>
        turn.records
          .filter(record => record.kind === 'user_input')
          .map(record => comparableRecordText(record.content))
      );
    }
    return flatMessages.map(message => comparableRecordText(message.content));
  }, [structuredAvailable, turns, flatMessages]);

  const handleSendMessage = async () => {
    const content = draftMessage.trim();
    if (!content || sendingMessage) {
      return;
    }
    const pending: PendingMessage = {
      id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      to: selectedAgentId,
      content,
      createdAt: new Date(),
      status: 'sending',
      // 记录发送前历史里同文本的条数：只有超过这个数才说明“这条”已进入历史
      baseline: countMatchingInputs(displayedInputs, content),
    };
    setPendingMessages(current => [...current, pending]);
    setDraftMessage('');
    // 用户发出消息即恢复贴底跟随：即使之前向上翻阅历史，也立刻滚回底部
    stick.snapToBottom();
    await deliverPending(pending);
  };

  // 历史每次更新都核对：已发送的占位在历史里出现后移除，避免同一条消息显示两遍。
  // 首选按消息 id 精确匹配（轮次带 trigger.messageId，平铺消息带 id）；
  // 拿不到 id 时退回“同文本条数超过发送时基线”的兜底判定。
  useEffect(() => {
    if (displayedInputs.length === 0) {
      return;
    }
    const historyHasMessageId = makeHistoryHasMessageId(
      structuredAvailable,
      turns,
      flatMessages
    );
    setPendingMessages(current => {
      const next = current.filter(item => {
        if (!(item.status === 'sent' && item.to === selectedAgentId)) {
          return true;
        }
        // 双信号任一命中即认为真实记录已进历史：
        // 1) 消息 id 精确命中（发送接口返回的 id 与轮次 trigger.messageId 同源）；
        // 2) 同文本条数超过发送时的基线（id 不可用时的兜底，两者互为保险）。
        const matchedById = item.messageId
          ? historyHasMessageId(item.messageId)
          : false;
        const arrivedByCount =
          countMatchingInputs(displayedInputs, item.content) > item.baseline;
        return !(matchedById || arrivedByCount);
      });
      return next.length === current.length ? current : next;
    });
  }, [
    displayedInputs,
    turns,
    flatMessages,
    structuredAvailable,
    selectedAgentId,
  ]);

  // 始终刷新：刷新页面、切回会话、等待超过两分钟、暂时断网后都不能丢失结果。
  // 每次请求结束后再安排下一次，避免慢请求重叠和旧响应覆盖新状态。
  useEffect(() => {
    let cancelled = false;
    let timer: number;
    const tick = async () => {
      setMonitorTime(Date.now());
      const [payload] = await Promise.all([
        loadMessages(selectedAgentId, { silent: true }),
        loadHostSessions(),
        loadAgents(),
      ]);
      if (cancelled) return;
      setMonitorTime(Date.now());
      if (payload) {
        setReplyWatches(current =>
          current.filter(
            watch =>
              watch.agentId !== selectedAgentId ||
              !hasReplyOutcome(watch, payload)
          )
        );
      }
      timer = window.setTimeout(() => void tick(), WATCH_INTERVAL_MS);
    };
    void loadHostSessions();
    timer = window.setTimeout(() => void tick(), WATCH_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedAgentId, loadMessages, loadHostSessions, loadAgents]);

  const loadingAgents = agents.length === 0 && !agentsError;

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[640px] flex-col gap-4">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        {/* 会话列表 */}
        <section className="ws-panel flex min-h-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white/80 dark:border-gray-800 dark:bg-gray-900/80">
          <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
              <span className="ws-icon-chip">
                <Bot size={15} />
              </span>
              智能体会话
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {sortedAgents.length} 个
              </span>
              <button
                type="button"
                onClick={() => void refreshAll()}
                aria-label="刷新会话"
                title="刷新会话"
                className="rounded-md p-2 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200"
              >
                <RefreshCw size={16} />
              </button>
            </div>
          </div>

          {agentsError ? (
            <div className="m-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              {agentsError}
            </div>
          ) : loadingAgents && agents.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-sm text-gray-500">
              正在加载智能体...
            </div>
          ) : (
            <div className="ws-scroll min-h-0 flex-1 overflow-y-auto p-3">
              <div className="space-y-2">
                {sortedAgents.map(agent => {
                  const active = agent.id === selectedAgentId;
                  const indicator = roundIndicator(
                    agent,
                    hostSessionsByAgent.get(agent.id)
                  );
                  return (
                    <button
                      type="button"
                      key={agent.id}
                      onClick={() => setSelectedAgentId(agent.id)}
                      className={`w-full rounded-lg border p-3 text-left transition-all duration-200 ${
                        active
                          ? 'ws-session-active border-blue-500/60 bg-gradient-to-r from-blue-50 to-indigo-50 shadow-sm dark:border-blue-400/60 dark:from-blue-950/60 dark:to-indigo-950/40'
                          : 'border-gray-200 bg-white hover:-translate-y-px hover:border-blue-200 hover:shadow-sm dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700 dark:hover:bg-gray-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div
                            className={`truncate text-sm font-semibold ${
                              active
                                ? 'text-blue-800 dark:text-blue-100'
                                : 'text-gray-900 dark:text-gray-100'
                            }`}
                            data-agent-id={agent.id}
                          >
                            {agent.name}
                          </div>
                          {/* 列表不展示 id（点开后在右侧顶栏查看）；
                              角色名放辅助位：小字号、灰色，不与标题重复时不显示 */}
                          {agent.role && agent.role !== agent.name ? (
                            <div className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">
                              {agent.role}
                            </div>
                          ) : null}
                        </div>
                        {indicator ? (
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${indicatorClasses[indicator.tone]}`}
                          >
                            {indicator.label}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* 聊天面板 */}
        <section className="ws-panel relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white/80 shadow-sm dark:border-gray-800 dark:bg-gray-900/80">
          {/* 背景光效 */}
          <div className="ws-aurora" aria-hidden="true">
            <span className="ws-aurora-blob ws-aurora-a" />
            <span className="ws-aurora-blob ws-aurora-b" />
          </div>

          <div className="relative flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                <span className="ws-icon-chip">
                  <MessageSquare size={15} />
                </span>
                <span className="truncate" data-testid="chat-header-name">
                  {selectedAgent?.name ?? selectedAgentId}
                </span>
              </div>
              {/* id 统一收口到顶栏展示：列表里不再出现，点开在这里查看 */}
              <div className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">
                <span data-testid="chat-header-agent-id">
                  ID: {selectedAgentId}
                </span>
                {selectedAgent?.role &&
                selectedAgent.role !== (selectedAgent?.name ?? selectedAgentId)
                  ? ` · ${selectedAgent.role}`
                  : ''}
              </div>
            </div>
            {loadingMessages && (
              <Loader2 size={16} className="animate-spin text-blue-500" />
            )}
          </div>

          {/* 消息滚动区：贴底滚动 + 虚拟渲染由内部组件处理 */}
          <div
            ref={stick.containerRef}
            className="ws-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
            data-testid="conversation-history"
          >
            {(messagesError || hostStatusError) && (
              <div className="m-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <div
                  className="whitespace-pre-wrap break-words"
                  role="alert"
                  data-testid="conversation-monitor-error"
                >
                  {[messagesError, hostStatusError].filter(Boolean).join('\n')}
                </div>
              </div>
            )}
            {structuredAvailable && (turns.length > 0 || loadingMessages) ? (
              <StructuredConversationHistory
                turns={turns}
                compressionSummaries={summaries}
                isLoading={loadingMessages}
                hasMoreTurns={hasMoreTurns}
                isLoadingMore={isLoadingMore}
                onLoadMore={() => void loadMoreTurns()}
                scrollRootRef={stick.containerRef}
              />
            ) : flatMessages.length > 0 || loadingMessages ? (
              <MessageList
                messages={flatMessages}
                currentAgentId={selectedAgentId}
                isLoading={loadingMessages}
                hasMore={flatTotal > flatMessages.length}
                isLoadingMore={isLoadingMore}
                onLoadMore={() => void loadEarlierFlat()}
                scrollRootRef={stick.containerRef}
              />
            ) : (
              <div className="flex min-h-full items-center justify-center p-6 text-center">
                <div className="max-w-md">
                  <div className="ws-empty-icon mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl">
                    <MessageSquare size={30} className="text-blue-400" />
                  </div>
                  <div className="text-base font-medium text-gray-800 dark:text-gray-100">
                    {selectedAgentId === 'root'
                      ? 'Root 会话暂无消息'
                      : '智能体会话暂无消息'}
                  </div>
                  <p className="mt-2 text-sm leading-6 text-gray-500 dark:text-gray-400">
                    当前已经进入 {selectedAgent?.name ?? selectedAgentId}{' '}
                    会话视角。发送消息后，这里会显示对话历史。
                  </p>
                </div>
              </div>
            )}

            {/* 待发送占位：内容为主的气泡 + 轻量状态 */}
            {visiblePending.length > 0 && (
              <div
                className="space-y-2 px-4 pb-3"
                data-testid="pending-messages"
              >
                {visiblePending.map(item => (
                  <MessageBubble
                    key={item.id}
                    align="right"
                    tone={item.status === 'failed' ? 'error' : 'user'}
                    content={item.content}
                    detailTitle="待发送消息"
                    detailFields={[
                      { label: '状态', value: item.status },
                      {
                        label: '创建时间',
                        value: item.createdAt.toLocaleString('zh-CN'),
                      },
                      { label: '目标', value: item.to, mono: true },
                    ]}
                    testId={`pending-${item.status}`}
                    footer={
                      item.status === 'sent' ? (
                        <div className="mt-1 flex items-center gap-1 text-[11px] opacity-80">
                          <Check size={12} />
                          已发送，等待处理
                        </div>
                      ) : item.status === 'failed' ? (
                        <div className="mt-2 flex items-center gap-2 text-[11px]">
                          <AlertCircle size={12} />
                          <span>
                            发送失败{item.error ? `：${item.error}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => void deliverPending(item)}
                            disabled={sendingMessage}
                            className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            <RotateCcw size={12} />
                            重试
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePending(item.id, null)}
                            className="rounded-md border border-red-300 px-2 py-1 font-medium text-red-700 hover:bg-red-100 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-900/40"
                          >
                            放弃
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1 flex items-center gap-1 text-[11px] opacity-80">
                          <Loader2 size={12} className="animate-spin" />
                          发送中
                        </div>
                      )
                    }
                  />
                ))}
              </div>
            )}

            {overdueWatches.length > 0 && (
              <div
                className="mx-4 my-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
                role="status"
                data-testid="reply-wait-timeout"
              >
                已等待超过 2
                分钟，尚未收到本次消息的处理结果。仍在持续监视；这不代表后端已失败。
              </div>
            )}

            {/* 等待智能体回复时的打字指示器 */}
            {showWaiting && (
              <div className="px-4 pb-3" data-testid="typing-indicator-wrap">
                <TypingIndicator
                  label={`${selectedAgent?.name ?? selectedAgentId} ${sessionPhaseLabel(selectedSession?.phase)}…`}
                />
              </div>
            )}
          </div>

          {/* 回到底部 / 新消息提示 */}
          {!stick.isFollowing && (
            <button
              type="button"
              onClick={stick.snapToBottom}
              className="ws-jump-bottom"
              data-testid="jump-to-bottom"
            >
              <ArrowDown size={14} />
              {stick.newCount > 0 ? `${stick.newCount} 条新消息` : '回到底部'}
            </button>
          )}

          {/* 输入区 */}
          <div className="relative border-t border-gray-200 p-4 dark:border-gray-800">
            <div className="flex items-end gap-3">
              <textarea
                value={draftMessage}
                onChange={event => setDraftMessage(event.target.value)}
                onKeyDown={event => {
                  const intent = resolveSendIntent(event, sendMode);
                  if (intent === 'send') {
                    event.preventDefault();
                    void handleSendMessage();
                  }
                  // 换行与普通输入走浏览器默认行为
                }}
                placeholder={`向 ${selectedAgent?.name ?? selectedAgentId} 发送消息`}
                rows={3}
                className="ws-input min-h-[84px] flex-1 resize-none rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm outline-none focus:border-blue-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
              />
              <button
                type="button"
                onClick={() => void handleSendMessage()}
                disabled={!draftMessage.trim() || sendingMessage}
                data-testid="send-message"
                className="ws-send-btn inline-flex h-[84px] items-center justify-center gap-2 rounded-lg px-5 text-sm font-medium transition-all disabled:cursor-not-allowed"
              >
                {sendingMessage ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}
                {sendingMessage ? '发送中' : '发送'}
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-gray-400 dark:text-gray-500">
              <span data-testid="send-shortcut-hint">
                {sendMode === 'enter'
                  ? 'Enter 发送 · Shift + Enter 换行'
                  : 'Ctrl / ⌘ + Enter 发送 · Enter 换行'}
              </span>
              <div
                className="ws-seg"
                role="radiogroup"
                aria-label="发送快捷键设置"
                data-testid="send-shortcut-toggle"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={sendMode === 'enter'}
                  data-mode="enter"
                  className={sendMode === 'enter' ? 'active' : ''}
                  onClick={() => changeSendMode('enter')}
                >
                  Enter 发送
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={sendMode === 'ctrl-enter'}
                  data-mode="ctrl-enter"
                  className={sendMode === 'ctrl-enter' ? 'active' : ''}
                  onClick={() => changeSendMode('ctrl-enter')}
                >
                  Ctrl + Enter 发送
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
