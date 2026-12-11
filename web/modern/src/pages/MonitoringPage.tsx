import { useMemo, useState } from 'react';
import {
  Database,
  Filter,
  FileText,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  useAgentSessionLogDetail,
  useAgentSessionLogs,
  useLogs,
} from '@/hooks/useDashboard';
import { StructuredConversationHistory } from '@/components/messages/StructuredConversationHistory';
import type { AgentSessionLogSummary } from '@/types';

interface LogEntry {
  id: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  time: string;
  message: string;
  source?: string;
}

const levelConfig: Record<
  LogEntry['level'],
  { bgColor: string; textColor: string; icon: string; label: string }
> = {
  INFO: {
    bgColor: 'bg-blue-50',
    textColor: 'text-blue-700',
    icon: 'ℹ️',
    label: 'Info',
  },
  WARN: {
    bgColor: 'bg-yellow-50',
    textColor: 'text-yellow-700',
    icon: '⚠️',
    label: 'Warning',
  },
  ERROR: {
    bgColor: 'bg-red-50',
    textColor: 'text-red-700',
    icon: '❌',
    label: 'Error',
  },
  DEBUG: {
    bgColor: 'bg-gray-50',
    textColor: 'text-gray-700',
    icon: '🐛',
    label: 'Debug',
  },
};

type LogTab = 'agent-session' | 'system';

function normalizeLevel(raw: string): LogEntry['level'] {
  const u = raw.toUpperCase();
  if (u === 'ERROR') return 'ERROR';
  if (u === 'WARN' || u === 'WARNING') return 'WARN';
  if (u === 'DEBUG') return 'DEBUG';
  return 'INFO';
}

export default function MonitoringPage() {
  const [activeTab, setActiveTab] = useState<LogTab>('agent-session');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [logFilter, setLogFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sessionSearchQuery, setSessionSearchQuery] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<
    string | undefined
  >();

  const { data, isLoading, error, refetch } = useLogs(300, autoRefresh);
  const {
    data: sessionLogData,
    isLoading: isLoadingSessions,
    error: sessionLogError,
    refetch: refetchSessions,
  } = useAgentSessionLogs({
    search: sessionSearchQuery || undefined,
    limit: '200',
  });
  const logs: LogEntry[] = useMemo(() => {
    if (!data || typeof data !== 'object') return [];
    const o = data as { data?: unknown[] };
    const rows = Array.isArray(o.data) ? o.data : [];
    return rows.map((row: unknown, i: number) => {
      const r = row as Record<string, unknown>;
      const lev = normalizeLevel(String(r.level ?? 'INFO'));
      return {
        id: String(r.id ?? `log-${i}`),
        level: lev,
        time: String(r.time ?? r.timestamp ?? ''),
        message: String(r.message ?? ''),
        source: typeof r.source === 'string' ? r.source : undefined,
      };
    });
  }, [data]);

  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      const matchesLevel = logFilter === 'all' || log.level === logFilter;
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        log.message.toLowerCase().includes(q) ||
        (log.source?.toLowerCase().includes(q) ?? false);
      return matchesLevel && matchesSearch;
    });
  }, [logs, logFilter, searchQuery]);

  const logStats = useMemo(() => {
    return {
      total: logs.length,
      info: logs.filter(l => l.level === 'INFO').length,
      warn: logs.filter(l => l.level === 'WARN').length,
      error: logs.filter(l => l.level === 'ERROR').length,
      debug: logs.filter(l => l.level === 'DEBUG').length,
    };
  }, [logs]);

  const sessions = useMemo(
    () => sessionLogData?.sessions ?? [],
    [sessionLogData?.sessions]
  );
  const effectiveSelectedSessionId =
    selectedSessionId ?? sessions[0]?.sessionId;
  const {
    data: selectedSessionDetail,
    isLoading: isLoadingSessionDetail,
    error: sessionDetailError,
  } = useAgentSessionLogDetail(effectiveSelectedSessionId);

  const selectedSession = useMemo<AgentSessionLogSummary | undefined>(() => {
    return (
      sessions.find(
        session => session.sessionId === effectiveSelectedSessionId
      ) ?? sessions[0]
    );
  }, [effectiveSelectedSessionId, sessions]);

  const renderAgentSessionLogs = () => (
    <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-4">
      <div className="border border-gray-200 rounded-lg bg-white">
        <div className="p-4 border-b border-gray-200 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-gray-900">会话列表</h3>
              <p className="text-xs text-gray-500 mt-1">
                基于持久化结构记录，只读查看。
              </p>
            </div>
            <button
              type="button"
              onClick={() => refetchSessions()}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </button>
          </div>
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder="搜索 agent、task、结果…"
              value={sessionSearchQuery}
              onChange={event => {
                setSessionSearchQuery(event.target.value);
                setSelectedSessionId(undefined);
              }}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="max-h-[680px] overflow-y-auto divide-y divide-gray-100">
          {isLoadingSessions && (
            <div className="p-6 text-sm text-gray-500 text-center">
              加载会话日志…
            </div>
          )}
          {!isLoadingSessions && sessionLogError && (
            <div className="p-4 text-sm text-red-700 bg-red-50">
              会话日志加载失败
            </div>
          )}
          {!isLoadingSessions &&
            sessions.map(session => {
              const active = session.sessionId === selectedSession?.sessionId;
              return (
                <button
                  key={session.sessionId}
                  type="button"
                  onClick={() => setSelectedSessionId(session.sessionId)}
                  className={`block w-full text-left p-4 hover:bg-gray-50 ${
                    active ? 'bg-blue-50' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm text-gray-900 truncate">
                      {session.agentId}
                    </span>
                    <span className="text-xs text-gray-500">
                      {session.lastOutcome || 'unknown'}
                    </span>
                  </div>
                  {session.taskId && (
                    <div className="mt-1 text-xs text-gray-500 truncate">
                      task: {session.taskId}
                    </div>
                  )}
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-gray-600">
                    <span>turn {session.turnCount}</span>
                    <span>record {session.recordCount}</span>
                    <span>summary {session.compressionSummaryCount}</span>
                  </div>
                  <div className="mt-2 text-xs text-gray-400">
                    {session.updatedAt || session.startedAt || '无时间戳'}
                  </div>
                </button>
              );
            })}
          {!isLoadingSessions && sessions.length === 0 && (
            <div className="p-8 text-sm text-gray-500 text-center">
              暂无智能体会话日志
            </div>
          )}
        </div>
      </div>

      <div className="min-w-0 border border-gray-200 rounded-lg bg-white">
        <div className="p-4 border-b border-gray-200">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-gray-900">会话日志详情</h3>
              <p className="text-xs text-gray-500 mt-1">
                {selectedSession
                  ? `${selectedSession.agentId}${selectedSession.taskId ? ` / ${selectedSession.taskId}` : ''}`
                  : '请选择一个会话'}
              </p>
            </div>
            {selectedSessionDetail && (
              <div className="flex flex-wrap justify-end gap-2 text-xs text-gray-600">
                <span>turn {selectedSessionDetail.turns.length}</span>
                <span>
                  record{' '}
                  {selectedSessionDetail.total ??
                    selectedSessionDetail.records.length}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 max-h-[760px] overflow-y-auto">
          {isLoadingSessionDetail && (
            <div className="p-8 text-center text-sm text-gray-500">
              加载详情…
            </div>
          )}
          {!isLoadingSessionDetail && sessionDetailError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              会话详情加载失败
            </div>
          )}
          {!isLoadingSessionDetail && selectedSessionDetail && (
            <StructuredConversationHistory
              turns={selectedSessionDetail.turns}
              compressionSummaries={selectedSessionDetail.compressionSummaries}
            />
          )}
          {!isLoadingSessionDetail && !selectedSessionDetail && (
            <div className="p-8 text-center text-sm text-gray-500">
              选择左侧会话后查看结构化日志
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const renderSystemLogs = () => (
    <>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <p className="text-sm text-gray-500">
            数据来自 <code className="text-xs">/api/system/logs</code>
            ：内存中的错误与 LLM 重试记录，以及配置的{' '}
            <code className="text-xs">logsDir</code> 根目录日志。
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!autoRefresh && (
            <button
              type="button"
              onClick={() => refetch()}
              className="px-3 py-2 text-sm rounded-lg bg-gray-100 text-gray-800 hover:bg-gray-200"
            >
              手动刷新
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              autoRefresh
                ? 'bg-green-100 text-green-800'
                : 'bg-gray-100 text-gray-700'
            }`}
          >
            {autoRefresh ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            {autoRefresh ? '自动刷新中' : '已暂停轮询'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
          加载日志失败，请确认后端提供 <code>/api/system/logs</code>
        </div>
      )}

      <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
        <div className="p-4 border-b border-gray-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <h3 className="font-semibold">系统日志流</h3>
            <div className="flex flex-wrap gap-2 text-xs text-gray-600">
              <span>共 {logStats.total} 条</span>
              <span className="text-blue-600">Info {logStats.info}</span>
              <span className="text-yellow-600">Warn {logStats.warn}</span>
              <span className="text-red-600">Error {logStats.error}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder="搜索消息或来源…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {(['all', 'INFO', 'WARN', 'ERROR', 'DEBUG'] as const).map(lvl => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLogFilter(lvl)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    logFilter === lvl
                      ? 'bg-gray-800 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {lvl === 'all' ? '全部' : lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-gray-200 max-h-[620px] overflow-y-auto">
          {isLoading && (
            <div className="p-8 text-center text-gray-500 text-sm">加载中…</div>
          )}
          {!isLoading &&
            filteredLogs.map(log => {
              const config = levelConfig[log.level];
              return (
                <div
                  key={log.id}
                  className="p-4 font-mono text-sm hover:bg-gray-50 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${config.bgColor} ${config.textColor}`}
                    >
                      {log.level}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-gray-600">{log.time}</span>
                        {log.source && (
                          <span className="text-gray-400">[{log.source}]</span>
                        )}
                      </div>
                      <p className="break-words whitespace-pre-wrap text-gray-900">
                        {log.message}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
        </div>

        {!isLoading && filteredLogs.length === 0 && (
          <div className="p-8 text-center text-gray-600 text-sm">
            没有匹配的日志
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold">日志</h1>
          <p className="text-sm text-gray-500 mt-1">
            智能体会话日志和系统日志流分开展示，分别对应结构化会话记录和平台运行日志。
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setActiveTab('agent-session')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 ${
            activeTab === 'agent-session'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <FileText className="h-4 w-4" />
          智能体会话日志
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('system')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 ${
            activeTab === 'system'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <Database className="h-4 w-4" />
          系统日志流
        </button>
      </div>

      {activeTab === 'agent-session'
        ? renderAgentSessionLogs()
        : renderSystemLogs()}
    </div>
  );
}
