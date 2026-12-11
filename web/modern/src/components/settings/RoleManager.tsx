import { useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import {
  configAgentsApi,
  rolesApi,
  type AgentRow,
  type RoleConfig,
} from '../../services/api';
import {
  agentCapabilitySummary as capabilitySummary,
  describeAgentLabel,
  roleAgentId,
} from './agentListView';

type RoleDraft = {
  id: string | null;
  name: string;
  rolePrompt: string;
  roleType: string;
  /** 角色默认使用的 Agent；一个 Agent 就等于一个模型服务。 */
  agentId: string;
};

const emptyDraft = (defaultAgentId: string): RoleDraft => ({
  id: null,
  name: '',
  rolePrompt: '',
  roleType: 'worker',
  agentId: defaultAgentId,
});

export function RoleManager() {
  const [roles, setRoles] = useState<RoleConfig[]>([]);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 角色只能选已启用的 Agent；被禁用的不出现在下拉里。
  const enabledAgents = useMemo(
    () => agents.filter(agent => agent.enabled),
    [agents]
  );
  const agentById = useMemo(() => {
    const map = new Map<string, AgentRow>();
    for (const agent of agents) map.set(agent.agentId, agent);
    return map;
  }, [agents]);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [rolesResponse, agentsResponse] = await Promise.all([
      rolesApi.getAll(),
      configAgentsApi.get(),
    ]);
    if (rolesResponse.success && rolesResponse.data) {
      setRoles(rolesResponse.data.roles);
    } else {
      setError(rolesResponse.error || '角色加载失败');
    }
    if (agentsResponse.success && agentsResponse.data) {
      setAgents(agentsResponse.data.agents);
    } else {
      setError(agentsResponse.error || 'Agent 列表加载失败');
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const openEdit = (role: RoleConfig) => {
    const boundAgentId = roleAgentId(role) ?? '';
    setDraft({
      id: role.id,
      name: role.name,
      rolePrompt: role.rolePrompt,
      roleType: role.roleType || 'worker',
      // 角色原来绑定的 Agent 被禁用时仍要能看见，所以允许回退到全部 Agent 列表。
      agentId: enabledAgents.some(agent => agent.agentId === boundAgentId)
        ? boundAgentId
        : (enabledAgents[0]?.agentId ?? ''),
    });
  };

  const selectedAgent = draft
    ? agentById.get(draft.agentId) ?? null
    : null;

  const save = async () => {
    if (!draft || !draft.name.trim() || !draft.rolePrompt.trim()) {
      setError('角色名称和职责提示词不能为空');
      return;
    }
    if (!draft.agentId) {
      setError('请选择一个 Agent');
      return;
    }
    setSaving(true);
    setError(null);
    const binding = { agentId: draft.agentId };
    const response = draft.id
      ? await rolesApi.updateAgentLoop(draft.id, binding)
      : await rolesApi.create({
          name: draft.name.trim(),
          rolePrompt: draft.rolePrompt.trim(),
          roleType: draft.roleType,
          agentId: draft.agentId,
        });
    if (!response.success || !response.data) {
      setError(response.error || '角色保存失败');
      setSaving(false);
      return;
    }
    if (draft.id) {
      const promptResponse = await rolesApi.updatePrompt(
        draft.id,
        draft.rolePrompt.trim()
      );
      if (!promptResponse.success) {
        setError(
          promptResponse.error || 'Agent 已保存，但职责提示词更新失败'
        );
        setSaving(false);
        await load();
        return;
      }
    }
    setDraft(null);
    setSaving(false);
    await load();
  };

  const remove = async (role: RoleConfig) => {
    if (!window.confirm(`确定删除角色“${role.name}”吗？`)) return;
    const response = await rolesApi.delete(role.id);
    if (!response.success) {
      setError(response.error || '角色删除失败');
      return;
    }
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center text-lg font-semibold text-gray-900">
            <Shield className="mr-2 h-5 w-5 text-blue-600" />
            角色与 Agent
          </h3>
          <p className="mt-1 text-sm text-gray-500">
            角色直接从「Agent 列表」里挑一个默认 Agent；角色修改只影响之后创建的智能体，
            既有智能体继续使用创建时快照。
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void load()}
            aria-label="刷新角色"
            className="rounded-lg border px-3 py-2 text-sm"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={() =>
              setDraft(emptyDraft(enabledAgents[0]?.agentId ?? ''))
            }
            disabled={enabledAgents.length === 0}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            新建角色
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {loading ? (
        <div className="py-8 text-center text-gray-500">
          正在加载真实角色配置…
        </div>
      ) : enabledAgents.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">
          当前没有启用任何 Agent。先到「Agent 列表」启用一个，角色才有可选的 Agent。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {roles.map(role => {
            const systemRole = role.id === 'root' || role.id === 'user';
            const boundAgentId = roleAgentId(role);
            const boundAgent = boundAgentId
              ? agentById.get(boundAgentId) ?? null
              : null;
            const summary = capabilitySummary(boundAgent);
            return (
              <div
                key={role.id}
                className="rounded-lg border border-gray-200 bg-gray-50 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-gray-900">{role.name}</h4>
                    <p className="mt-1 line-clamp-2 text-sm text-gray-600">
                      {role.rolePrompt}
                    </p>
                  </div>
                  {!systemRole && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => openEdit(role)}
                        aria-label="编辑角色"
                        className="rounded p-1 text-gray-600 hover:bg-gray-200"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => void remove(role)}
                        aria-label="删除角色"
                        className="rounded p-1 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <span className="rounded bg-blue-100 px-2 py-1 text-blue-700">
                    Agent：{boundAgent ? describeAgentLabel(boundAgent) : '未绑定'}
                  </span>
                  {summary.map(text => (
                    <span
                      key={text}
                      className="rounded bg-gray-100 px-2 py-1 text-gray-600"
                      title={text}
                    >
                      {text}
                    </span>
                  ))}
                  <span className="rounded bg-gray-200 px-2 py-1 text-gray-700">
                    {role.agentCount} 个智能体
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-xl">
            <div className="border-b p-5 text-lg font-semibold">
              {draft.id ? '编辑角色' : '新建角色'}
            </div>
            <div className="space-y-4 p-5">
              <label className="block text-sm font-medium">
                角色名称
                <input
                  disabled={Boolean(draft.id)}
                  value={draft.name}
                  onChange={event =>
                    setDraft({ ...draft, name: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2 disabled:bg-gray-100"
                />
              </label>
              <label className="block text-sm font-medium">
                默认 Agent
                <select
                  aria-label="默认 Agent"
                  value={draft.agentId}
                  onChange={event =>
                    setDraft({ ...draft, agentId: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                >
                  {enabledAgents.length === 0 && (
                    <option value="">请先在 Agent 列表里启用一个 Agent</option>
                  )}
                  {enabledAgents.map(agent => (
                    <option key={agent.agentId} value={agent.agentId}>
                      {describeAgentLabel(agent)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
                <div className="font-medium text-gray-800">
                  {selectedAgent
                    ? describeAgentLabel(selectedAgent)
                    : '未选择 Agent'}
                </div>
                {capabilitySummary(selectedAgent).length > 0 ? (
                  capabilitySummary(selectedAgent).map(text => (
                    <p key={text} className="mt-1">
                      {text}
                    </p>
                  ))
                ) : (
                  <p className="mt-1 text-gray-500">
                    该 Agent 还没写能力说明，可到「Agent 列表」补充。
                  </p>
                )}
              </div>
              <label className="block text-sm font-medium">
                职责提示词
                <textarea
                  rows={7}
                  value={draft.rolePrompt}
                  onChange={event =>
                    setDraft({ ...draft, rolePrompt: event.target.value })
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
            </div>
            <div className="flex justify-end gap-3 border-t p-5">
              <button
                onClick={() => setDraft(null)}
                className="rounded-lg border px-4 py-2"
              >
                取消
              </button>
              <button
                disabled={saving}
                onClick={() => void save()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
              >
                {saving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
