import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  RefreshCw,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  configAgentsApi,
  configApi,
  type AgentRow,
  type AgentsPayload,
} from '../../services/api';
import { CliProcessControls } from './CliProcessControls';
import { ExternalModelImportPanel } from './ExternalModelImportPanel';
import {
  agentCapabilityFullText,
  agentStatusLabel,
  agentTechnicalDetails,
  describeAgentLabel,
  groupAgentsByBackend,
  summarizeAgentCapability,
} from './agentListView';

export function AgentSettings() {
  const [payload, setPayload] = useState<AgentsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** 正在保存的 Agent（启用开关或能力说明），用于行内禁用与提示。 */
  const [savingAgentId, setSavingAgentId] = useState<string | null>(null);
  const [rootBusyAgentId, setRootBusyAgentId] = useState<string | null>(null);
  const [refreshingDsh, setRefreshingDsh] = useState(false);
  const [dshHint, setDshHint] = useState<string | null>(null);
  const [descriptionDrafts, setDescriptionDrafts] = useState<
    Record<string, string>
  >({});
  /** 展开详情的 Agent；默认全部收起，一屏只看单行摘要。 */
  const [expandedAgentIds, setExpandedAgentIds] = useState<Set<string>>(
    () => new Set()
  );
  /** 展开后再点开「技术信息」的 Agent。 */
  const [technicalAgentIds, setTechnicalAgentIds] = useState<Set<string>>(
    () => new Set()
  );

  const toggleExpanded = (agentId: string) => {
    setExpandedAgentIds(current => {
      const next = new Set(current);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  };

  const toggleTechnical = (agentId: string) => {
    setTechnicalAgentIds(current => {
      const next = new Set(current);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const response = await configAgentsApi.get();
    if (response.success && response.data) {
      setPayload(response.data);
      setDescriptionDrafts({});
    } else {
      setError(response.error || 'Agent 列表加载失败');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const agents = useMemo(() => payload?.agents ?? [], [payload]);
  const rootAgentId = payload?.rootAgentId ?? null;
  const rootAgent = agents.find(agent => agent.agentId === rootAgentId) ?? null;
  const groups = useMemo(() => groupAgentsByBackend(agents), [agents]);
  const dshAgents = useMemo(
    () => agents.filter(agent => agent.transport === 'dsh-acp'),
    [agents]
  );

  const patchAgent = (agentId: string, patch: Partial<AgentRow>) => {
    setPayload(current =>
      current
        ? {
            ...current,
            agents: current.agents.map(agent =>
              agent.agentId === agentId ? { ...agent, ...patch } : agent
            ),
          }
        : current
    );
  };

  const toggleEnabled = async (agent: AgentRow, enabled: boolean) => {
    setError(null);
    setMessage(null);
    // Root 正在使用的 Agent 不能直接禁用：先把 Root 换到别的 Agent 再禁用它。
    if (!enabled && agent.agentId === rootAgentId) {
      setError(`${agent.name} 正在作为 Root 使用，请先把 Root 换到其他 Agent 再禁用。`);
      return;
    }
    setSavingAgentId(agent.agentId);
    patchAgent(agent.agentId, { enabled });
    const response = await configAgentsApi.update({
      agentId: agent.agentId,
      enabled,
    });
    if (response.success) {
      setMessage(`${agent.name} 已${enabled ? '启用' : '禁用'}`);
    } else {
      patchAgent(agent.agentId, { enabled: agent.enabled });
      // 后端对「Root 正在使用的 Agent」返回 root_agent_in_use，附带的中文提示可直接展示。
      setError(response.error || `${agent.name} 启用状态保存失败`);
    }
    setSavingAgentId(null);
  };

  const saveDescription = async (agent: AgentRow) => {
    const draft = descriptionDrafts[agent.agentId] ?? agent.description;
    if (draft === agent.description) return;
    setSavingAgentId(agent.agentId);
    setError(null);
    setMessage(null);
    const response = await configAgentsApi.update({
      agentId: agent.agentId,
      description: draft,
    });
    if (response.success) {
      patchAgent(agent.agentId, { description: draft });
      setMessage(`${agent.name} 的能力说明已保存`);
    } else {
      setError(response.error || `${agent.name} 能力说明保存失败`);
    }
    setSavingAgentId(null);
  };

  const saveRoot = async (agent: AgentRow) => {
    // 被禁用的 Agent 不能设为 Root（后端同样会以 agent_unavailable 拒绝）。
    if (!agent.enabled || agent.agentId === rootAgentId) return;
    setRootBusyAgentId(agent.agentId);
    setError(null);
    setMessage(null);
    const response = await configAgentsApi.saveRoot(agent.agentId);
    if (response.success) {
      setPayload(current =>
        current
          ? {
              ...current,
              rootAgentId: agent.agentId,
              agents: current.agents.map(item => ({
                ...item,
                isRoot: item.agentId === agent.agentId,
              })),
            }
          : current
      );
      setMessage(`Root 已绑定 ${agent.name}，新请求立即生效。`);
    } else {
      setError(
        response.error?.includes('agent_unavailable')
          ? '该 Agent 已不可用（多半是刚被禁用），请换一个启用的 Agent 作为 Root。'
          : response.error || `${agent.name} 设为 Root 失败`
      );
    }
    setRootBusyAgentId(null);
  };

  const clearRoot = async () => {
    if (!rootAgentId) return;
    setRootBusyAgentId(rootAgentId);
    setError(null);
    setMessage(null);
    const response = await configAgentsApi.saveRoot(null);
    if (response.success) {
      setPayload(current =>
        current
          ? {
              ...current,
              rootAgentId: null,
              agents: current.agents.map(item => ({ ...item, isRoot: false })),
            }
          : current
      );
      setMessage('已取消 Root 的 Agent 选择。');
    } else {
      setError(response.error || '取消 Root 选择失败');
    }
    setRootBusyAgentId(null);
  };

  /** 重新探测 DSH 可用模型；新出现的模型提示用户去扫描导入。 */
  const refreshDshModels = async () => {
    setRefreshingDsh(true);
    setDshHint(null);
    setError(null);
    const response = await configApi.getDshModels({ refresh: true });
    if (!response.success) {
      setDshHint(response.error || 'DSH 模型探测失败');
      setRefreshingDsh(false);
      return;
    }
    if (!response.data?.available) {
      setDshHint(
        response.data?.executable
          ? `未找到 dsh 可执行程序（${response.data.executable}），请先在「模型配置」里配置。`
          : '当前环境没有可用的 DSH。'
      );
      setRefreshingDsh(false);
      return;
    }
    const knownModels = new Set(dshAgents.map(agent => agent.model).filter(Boolean));
    const fresh = (response.data.models || []).filter(
      model => !knownModels.has(model.value)
    );
    setDshHint(
      fresh.length > 0
        ? `发现 ${fresh.length} 个尚未导入的模型（${fresh
            .map(model => model.name)
            .join('、')}），用下方「扫描并导入」把它们加进 Agent 列表。`
        : `DSH 可用模型共 ${response.data.models.length} 个，都已在 Agent 列表中。`
    );
    setRefreshingDsh(false);
  };

  const controlProcess = async (
    agent: AgentRow,
    action: 'start' | 'stop'
  ) => {
    setRootBusyAgentId(agent.agentId);
    setError(null);
    setMessage(null);
    const response =
      action === 'start'
        ? await configApi.startCliService(agent.serviceId)
        : await configApi.stopCliService(agent.serviceId);
    if (response.success && response.data?.runtimeHealth) {
      patchAgent(agent.agentId, {
        runtimeHealth: response.data.runtimeHealth,
      });
      setMessage(
        action === 'start'
          ? `${agent.name} 已启动`
          : `${agent.name} 已关闭`
      );
    } else {
      setError(
        response.error ||
          (action === 'start'
            ? `${agent.name} 启动失败`
            : `${agent.name} 关闭失败`)
      );
    }
    setRootBusyAgentId(null);
  };

  if (loading)
    return (
      <div className="py-8 text-center text-gray-500">正在加载 Agent 列表…</div>
    );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center text-lg font-semibold text-gray-900">
            <Bot className="mr-2 h-5 w-5 text-blue-600" />
            Agent 列表
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            一个 Agent 就等于一个模型服务：逐个启用/禁用，写能力说明，Root 与角色都从这里选。
            点任意一行展开详情。DSH 里的每个模型各自是一个 Agent。
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void load()}
            aria-label="刷新 Agent 列表"
            className="rounded-lg border p-2"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4" />
          {message}
        </div>
      )}

      <div className="rounded-xl border border-gray-200">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2">
          <div className="flex items-center gap-2 text-sm text-gray-700">
            <Star className="h-4 w-4 text-amber-500" />
            <span>
              当前 Root：
              {rootAgent ? (
                <>
                  <span className="font-semibold text-gray-900">
                    {describeAgentLabel(rootAgent)}
                  </span>
                  <span className="ml-2 text-xs text-gray-500">
                    只允许一个 Agent 作为 Root；Root 正在使用的 Agent 需要先换掉才能禁用
                  </span>
                </>
              ) : (
                <span className="ml-2 text-amber-600">未选择</span>
              )}
            </span>
          </div>
          {rootAgent && (
            <button
              onClick={() => void clearRoot()}
              disabled={rootBusyAgentId === rootAgent.agentId}
              className="rounded-lg border border-gray-300 px-3 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              取消 Root 选择
            </button>
          )}
        </div>

        {groups.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-gray-500">
            还没有任何 Agent。先到「模型配置」新增一个 API 服务，或用下方「扫描并导入」导入本机已有的模型。
          </div>
        ) : (
          groups.map(group => (
            <div key={group.key}>
              <div className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50/90 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-500 backdrop-blur">
                {group.label}
                <span className="ml-2 font-normal normal-case text-gray-400">
                  {group.agents.length} 个 Agent
                </span>
              </div>
              {group.agents.map(agent => {
                const isRoot = agent.agentId === rootAgentId;
                const draft =
                  descriptionDrafts[agent.agentId] ?? agent.description ?? '';
                const busy = savingAgentId === agent.agentId;
                const expanded = expandedAgentIds.has(agent.agentId);
                const technicalOpen = technicalAgentIds.has(agent.agentId);
                const summary = summarizeAgentCapability(agent);
                const fullText = agentCapabilityFullText(agent);
                return (
                  <div
                    key={agent.agentId}
                    data-testid="agent-row"
                    data-agent-id={agent.agentId}
                    data-expanded={expanded ? 'true' : 'false'}
                    tabIndex={0}
                    aria-expanded={expanded}
                    onClick={() => toggleExpanded(agent.agentId)}
                    onKeyDown={event => {
                      // 行本身可聚焦：回车/空格展开收起，内部控件不参与。
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        toggleExpanded(agent.agentId);
                      }
                    }}
                    className={`border-b border-gray-100 px-3 py-1.5 transition-colors last:border-b-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                      isRoot
                        ? 'bg-amber-50/70 ring-1 ring-amber-300'
                        : agent.enabled
                          ? 'bg-white hover:bg-gray-50/70'
                          : 'bg-gray-50 opacity-60 hover:opacity-80'
                    } ${expanded ? 'pb-3' : ''}`}
                  >
                    {/* 单行：展开箭头 → 名称 → 能力摘要 → 启用开关 → Root */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={expanded ? '收起详情' : '展开详情'}
                        aria-expanded={expanded}
                        onClick={event => {
                          event.stopPropagation();
                          toggleExpanded(agent.agentId);
                        }}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-gray-400 hover:text-gray-700"
                      >
                        {expanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>

                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        title={agentStatusLabel(agent)}
                        aria-label={agentStatusLabel(agent)}
                        data-testid="agent-status"
                        data-status={agent.enabled ? 'enabled' : 'disabled'}
                      >
                        <span
                          className={`block h-2 w-2 rounded-full ${
                            agent.enabled ? 'bg-emerald-500' : 'bg-gray-300'
                          }`}
                        />
                      </span>

                      {/* 名称列给足宽度，常见的 Agent 名称一次显示完整，不靠悬停 */}
                      <span
                        className="w-72 shrink-0 text-sm font-medium text-gray-900 sm:w-[22rem] 2xl:w-[26rem]"
                        title={describeAgentLabel(agent)}
                      >
                        {describeAgentLabel(agent)}
                      </span>

                      <span
                        className="min-w-0 flex-1 truncate text-xs text-gray-500"
                        title={fullText}
                        data-testid="agent-summary"
                      >
                        {summary}
                      </span>

                      <label
                        className="flex shrink-0 cursor-pointer items-center gap-1.5"
                        onClick={event => event.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          checked={agent.enabled}
                          disabled={busy}
                          aria-label={`启用 ${agent.name}`}
                          onChange={event =>
                            void toggleEnabled(agent, event.target.checked)
                          }
                        />
                        <span className="text-xs text-gray-600">
                          {agentStatusLabel(agent)}
                        </span>
                      </label>

                      <div
                        className="w-24 shrink-0 text-right"
                        onClick={event => event.stopPropagation()}
                      >
                        {isRoot ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            <Star className="h-3 w-3" />
                            Root
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void saveRoot(agent)}
                            disabled={!agent.enabled || rootBusyAgentId === agent.agentId}
                            aria-label={`将 ${agent.name} 设为 Root`}
                            className="rounded border border-amber-300 px-2 py-0.5 text-xs text-amber-700 hover:bg-amber-50 disabled:cursor-not-allowed disabled:border-gray-200 disabled:text-gray-400"
                          >
                            设为 Root
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <div
                        className="ml-7 mt-2 space-y-3 rounded-lg bg-gray-50/70 p-3"
                        data-testid="agent-detail"
                        onClick={event => event.stopPropagation()}
                      >
                        <label className="block text-sm text-gray-700">
                          <span className="mb-1 block text-xs font-medium text-gray-500">
                            能力 / 备注
                          </span>
                          <textarea
                            rows={2}
                            value={draft}
                            aria-label={`${agent.name} 的能力说明`}
                            placeholder="例如：速度快、成本低，适合并行子任务。"
                            disabled={busy}
                            onChange={event =>
                              setDescriptionDrafts(current => ({
                                ...current,
                                [agent.agentId]: event.target.value,
                              }))
                            }
                            onBlur={() => void saveDescription(agent)}
                            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
                          />
                          <span className="mt-1 block text-xs text-gray-500">
                            {busy ? '保存中…' : '失焦自动保存，写给选型时看'}
                          </span>
                        </label>

                        <div className="text-xs text-gray-600">
                          <span className="font-medium text-gray-500">
                            能力全文：
                          </span>
                          {fullText}
                        </div>

                        {agent.capabilityTags.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 text-xs text-gray-600">
                            <span className="font-medium text-gray-500">
                              能力标签：
                            </span>
                            {agent.capabilityTags.map(tag => (
                              <span
                                key={tag}
                                className="rounded bg-gray-200 px-1.5 py-0.5 text-[11px] text-gray-700"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {agent.cli && (
                          <CliProcessControls
                            serviceId={agent.serviceId}
                            available={agent.enabled}
                            health={agent.runtimeHealth}
                            busy={rootBusyAgentId === agent.agentId}
                            onStart={() => void controlProcess(agent, 'start')}
                            onStop={() => void controlProcess(agent, 'stop')}
                          />
                        )}

                        <div>
                          <button
                            type="button"
                            onClick={() => toggleTechnical(agent.agentId)}
                            aria-expanded={technicalOpen}
                            className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800"
                          >
                            <Info className="h-3 w-3" />
                            技术信息
                          </button>
                          {technicalOpen && (
                            <dl className="mt-1 space-y-0.5 text-xs text-gray-500">
                              {agentTechnicalDetails(agent).map(detail => (
                                <div key={detail.label} className="flex gap-2">
                                  <dt className="w-20 shrink-0 text-gray-400">
                                    {detail.label}
                                  </dt>
                                  <dd className="min-w-0 break-all font-mono">
                                    {detail.value}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-gray-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="flex items-center text-sm font-semibold text-gray-900">
              <Sparkles className="mr-2 h-4 w-4 text-blue-600" />
              刷新 DSH 模型 / 扫描并导入
            </h4>
            <p className="mt-1 text-sm text-gray-500">
              DSH 里每个模型都是独立 Agent，导入后回到上表逐个启用并写能力说明。
            </p>
          </div>
          <button
            onClick={() => void refreshDshModels()}
            disabled={refreshingDsh}
            className="inline-flex items-center gap-2 rounded-lg border border-blue-200 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshingDsh ? 'animate-spin' : ''}`} />
            {refreshingDsh ? '探测中…' : '刷新 DSH 模型'}
          </button>
        </div>
        {dshHint && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700">
            {dshHint}
          </div>
        )}
        <ExternalModelImportPanel onImported={load} />
      </div>
    </div>
  );
}
