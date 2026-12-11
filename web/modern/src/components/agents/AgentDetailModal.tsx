import React, { useEffect, useState } from 'react';
import type { Agent } from '../../types/agent';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import type { AgentContextPanelPayload } from '../../services/api';
import { agentsApi } from '../../services/api';
import {
  Archive,
  Database,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';

interface AgentDetailModalProps {
  agent: Agent | null;
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void | Promise<void>;
}

type ContextPanelApiClient = Pick<
  typeof agentsApi,
  'getContextPanel' | 'compressContext'
>;

export const getContextPanelViewState = (
  loading: boolean,
  error: string | null,
  panel: AgentContextPanelPayload | null
) => {
  if (loading) return 'loading';
  if (error) return 'error';
  if (panel) return 'success';
  return 'empty';
};

export const loadAgentContextPanel = async (
  agentId: string,
  api: ContextPanelApiClient = agentsApi
) => {
  const response = await api.getContextPanel(agentId);
  if (response.success && response.data) {
    return { panel: response.data, error: null };
  }
  return {
    panel: null,
    error: response.error || '上下文状态加载失败',
  };
};

export const compressAgentContextPanel = async (
  agentId: string,
  api: ContextPanelApiClient = agentsApi,
  now: () => Date = () => new Date()
) => {
  const response = await api.compressContext(agentId, {
    summary: `用户于 ${now().toISOString()} 手动压缩历史上下文，保留最近消息和关键管理摘要。`,
    keepRecentCount: 10,
  });

  if (!response.success || !response.data) {
    return {
      panel: null,
      message: null,
      error: response.error || '上下文压缩失败',
    };
  }

  const refreshed = await api.getContextPanel(agentId);
  return {
    panel: refreshed.success && refreshed.data ? refreshed.data : null,
    message: response.data.message || '上下文压缩完成',
    error: null,
  };
};

export const AgentDetailModal: React.FC<AgentDetailModalProps> = ({
  agent,
  isOpen,
  onClose,
  onChanged,
}) => {
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [contextPanel, setContextPanel] =
    useState<AgentContextPanelPayload | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [compressionMessage, setCompressionMessage] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!isOpen || !agent) {
      setContextPanel(null);
      setContextError(null);
      setCompressionMessage(null);
      return;
    }

    let cancelled = false;
    const loadContextPanel = async () => {
      setContextLoading(true);
      setContextError(null);
      setCompressionMessage(null);
      try {
        const result = await loadAgentContextPanel(agent.id);
        if (cancelled) return;
        if (result.panel) {
          setContextPanel(result.panel);
        } else {
          setContextPanel(null);
          setContextError(result.error);
        }
      } catch (error) {
        if (!cancelled) {
          setContextPanel(null);
          setContextError(
            error instanceof Error ? error.message : '上下文状态加载失败'
          );
        }
      } finally {
        if (!cancelled) {
          setContextLoading(false);
        }
      }
    };

    void loadContextPanel();
    return () => {
      cancelled = true;
    };
  }, [agent, isOpen]);

  if (!agent) return null;

  const availableActions = new Set(agent.availableActions || []);
  const unavailableReasons = agent.unavailableReasons || {};

  const runAgentAction = async (action: 'pause' | 'resume' | 'terminate') => {
    const labels = {
      pause: '暂停',
      resume: '恢复',
      terminate: '终止',
    };
    if (!availableActions.has(action)) {
      setActionError(
        unavailableReasons[action]
          ? `不可操作原因：${unavailableReasons[action]}`
          : `当前智能体状态不允许${labels[action]}。`
      );
      return;
    }
    if (!window.confirm(`确认${labels[action]}智能体 ${agent.id}？`)) {
      return;
    }
    setPendingAction(action);
    setActionError(null);
    setActionMessage(null);
    try {
      const response = await agentsApi[action](agent.id);
      if (!response.success) {
        setActionError(response.error || `智能体${labels[action]}失败`);
        return;
      }
      setActionMessage(response.data?.message || `智能体已${labels[action]}。`);
      await onChanged?.();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : `智能体${labels[action]}失败`
      );
    } finally {
      setPendingAction(null);
    }
  };

  const runContextCompression = async () => {
    if (!contextPanel) return;

    setCompressing(true);
    setContextError(null);
    setCompressionMessage(null);
    try {
      const result = await compressAgentContextPanel(agent.id);
      if (result.error) {
        setContextError(result.error);
        return;
      }

      setCompressionMessage(result.message);
      if (result.panel) {
        setContextPanel(result.panel);
      }
    } catch (error) {
      setContextError(
        error instanceof Error ? error.message : '上下文压缩失败'
      );
    } finally {
      setCompressing(false);
    }
  };

  const formatDateTime = (timestamp: string) => {
    if (!timestamp) {
      return '未知';
    }

    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) {
      return '未知';
    }

    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const formatOptionalDateTime = (timestamp: string | null | undefined) =>
    timestamp ? formatDateTime(timestamp) : '暂无';

  const formatPercent = (value: number) => `${value.toFixed(1)}%`;

  const contextStatusClasses = {
    normal: 'bg-green-50 text-green-700 border-green-200',
    warning: 'bg-yellow-50 text-yellow-700 border-yellow-200',
    critical: 'bg-orange-50 text-orange-700 border-orange-200',
    exceeded: 'bg-red-50 text-red-700 border-red-200',
  };

  const contextStatusLabels = {
    normal: '正常',
    warning: '偏高',
    critical: '临界',
    exceeded: '超限',
  };
  const contextViewState = getContextPanelViewState(
    contextLoading,
    contextError,
    contextPanel
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="智能体详情" size="lg">
      <div className="space-y-6">
        {/* 基本信息 */}
        <div className="flex items-center gap-4 pb-4 border-b">
          <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center text-white font-bold text-2xl">
            {agent.name.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1">
            <h3 className="text-xl font-semibold text-gray-800 dark:text-gray-100">
              {agent.name}
            </h3>
            <p className="text-gray-500 dark:text-gray-400">{agent.role}</p>
          </div>
          <StatusBadge status={agent.status} />
        </div>

        {/* 详细信息 */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-sm text-gray-500 dark:text-gray-400">
              智能体 ID
            </label>
            <p className="font-mono text-sm text-gray-800 dark:text-gray-200 mt-1">
              {agent.id}
            </p>
          </div>
          <div>
            <label className="text-sm text-gray-500 dark:text-gray-400">
              创建时间
            </label>
            <p className="text-sm text-gray-800 dark:text-gray-200 mt-1">
              {formatDateTime(agent.createdAt)}
            </p>
          </div>
          <div>
            <label className="text-sm text-gray-500 dark:text-gray-400">
              消息总数
            </label>
            <p className="text-sm text-gray-800 dark:text-gray-200 mt-1">
              {agent.messageCount}
            </p>
          </div>
          <div>
            <label className="text-sm text-gray-500 dark:text-gray-400">
              最后活跃
            </label>
            <p className="text-sm text-gray-800 dark:text-gray-200 mt-1">
              {formatDateTime(agent.lastActiveTime)}
            </p>
          </div>
          <div>
            <label className="text-sm text-gray-500 dark:text-gray-400">
              Agent Loop（创建快照）
            </label>
            <p className="text-sm text-gray-800 dark:text-gray-200 mt-1">
              {agent.agentLoopId || '系统端点'}
            </p>
          </div>
          <div>
            <label className="text-sm text-gray-500 dark:text-gray-400">
              执行 Service（只读）
            </label>
            <p className="font-mono text-sm text-gray-800 dark:text-gray-200 mt-1">
              {agent.agentLoopServiceId || '由系统设置解析'}
            </p>
          </div>
        </div>

        {(actionError || actionMessage) && (
          <div
            className={`rounded-lg border p-3 text-sm ${
              actionError
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-green-200 bg-green-50 text-green-700'
            }`}
          >
            {actionError || actionMessage}
          </div>
        )}

        <div className="rounded-lg border border-gray-200 p-4">
          <div className="mb-3 text-sm font-medium text-gray-700">管理动作</div>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => runAgentAction('pause')}
              disabled={
                !availableActions.has('pause') || pendingAction !== null
              }
              title={
                availableActions.has('pause')
                  ? '暂停智能体并中止当前 LLM 调用'
                  : unavailableReasons.pause || '当前状态不可暂停'
              }
              className="inline-flex items-center gap-2 rounded-lg bg-purple-100 px-4 py-2 text-sm font-medium text-purple-700 hover:bg-purple-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Pause className="h-4 w-4" />
              暂停
            </button>
            <button
              onClick={() => runAgentAction('resume')}
              disabled={
                !availableActions.has('resume') || pendingAction !== null
              }
              title={
                availableActions.has('resume')
                  ? '恢复智能体'
                  : unavailableReasons.resume || '当前状态不可恢复'
              }
              className="inline-flex items-center gap-2 rounded-lg bg-green-100 px-4 py-2 text-sm font-medium text-green-700 hover:bg-green-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              恢复
            </button>
            <button
              onClick={() => runAgentAction('terminate')}
              disabled={
                !availableActions.has('terminate') || pendingAction !== null
              }
              title={
                availableActions.has('terminate')
                  ? '终止智能体'
                  : unavailableReasons.terminate || '当前状态不可终止'
              }
              className="inline-flex items-center gap-2 rounded-lg bg-red-100 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Square className="h-4 w-4" />
              终止
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <Database className="h-4 w-4" />
              上下文与记忆
            </div>
            {contextPanel && (
              <button
                onClick={runContextCompression}
                disabled={compressing}
                title="压缩历史上下文"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-100 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Archive className="h-4 w-4" />
                {compressing ? '压缩中' : '压缩'}
              </button>
            )}
          </div>

          {contextViewState === 'loading' ? (
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <RefreshCw className="h-4 w-4 animate-spin" />
              正在加载上下文状态
            </div>
          ) : contextViewState === 'error' ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {contextError}
            </div>
          ) : contextViewState === 'success' && contextPanel ? (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="text-xs text-gray-500">Token 使用</label>
                  <p className="mt-1 text-sm font-medium text-gray-800">
                    {contextPanel.context.usedTokens.toLocaleString()} /{' '}
                    {contextPanel.context.maxTokens.toLocaleString()}
                  </p>
                </div>
                <div>
                  <label className="text-xs text-gray-500">使用比例</label>
                  <p className="mt-1 text-sm font-medium text-gray-800">
                    {formatPercent(contextPanel.context.usagePercentDisplay)}
                  </p>
                </div>
                <div>
                  <label className="text-xs text-gray-500">状态</label>
                  <span
                    className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-xs ${
                      contextStatusClasses[contextPanel.context.status]
                    }`}
                  >
                    {contextStatusLabels[contextPanel.context.status]}
                  </span>
                </div>
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                <div
                  className="h-full rounded-full bg-blue-500"
                  style={{
                    width: `${Math.min(contextPanel.context.usagePercentDisplay, 100)}%`,
                  }}
                />
              </div>

              {contextPanel.context.recommendCompression && (
                <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-800">
                  当前上下文使用率较高，建议压缩历史。
                </div>
              )}

              {compressionMessage && (
                <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
                  {compressionMessage}
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="text-xs text-gray-500">历史摘要</label>
                  <p className="mt-1 text-sm text-gray-800">
                    共 {contextPanel.history.messageCount} 条，最后更新{' '}
                    {formatOptionalDateTime(
                      contextPanel.history.lastMessageTime
                    )}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {Object.entries(contextPanel.history.messagesByRole).map(
                      ([role, count]) => (
                        <span
                          key={role}
                          className="rounded bg-gray-100 px-2 py-1 text-xs text-gray-700"
                        >
                          {role}: {count}
                        </span>
                      )
                    )}
                  </div>
                </div>

                <div>
                  <label className="text-xs text-gray-500">记忆入口</label>
                  {contextPanel.memory.entries.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {contextPanel.memory.entries.slice(0, 3).map(entry => (
                        <div
                          key={entry.id}
                          className="rounded border border-gray-100 px-3 py-2 text-sm"
                        >
                          <div className="font-medium text-gray-800">
                            {entry.title}
                          </div>
                          <div className="text-xs text-gray-500">
                            {entry.filename} · {entry.size} bytes
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-gray-500">暂无记忆文件</p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-sm text-gray-500">暂无上下文状态</div>
          )}
        </div>

        {/* 能力标签 */}
        {agent.capabilities && agent.capabilities.length > 0 && (
          <div>
            <label className="text-sm text-gray-500 block mb-2">能力</label>
            <div className="flex flex-wrap gap-2">
              {agent.capabilities.map((capability, index) => (
                <span
                  key={index}
                  className="px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-sm"
                >
                  {capability}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* 操作按钮 */}
        <div className="flex justify-end gap-3 pt-4 border-t">
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          >
            关闭
          </button>
          <button
            disabled
            title="发送消息不属于 M1-003 控制动作范围"
            className="px-4 py-2 bg-gray-300 text-gray-600 rounded-lg cursor-not-allowed transition-colors"
          >
            发送消息
          </button>
        </div>
      </div>
    </Modal>
  );
};
