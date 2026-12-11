import type { AgentRow, RoleConfig } from '../../services/api';

/**
 * Agent 列表的展示规则（纯函数，便于单测）。
 * 一个 Agent 就等于一个模型服务：这里只负责「怎么把一行 Agent 说清楚」。
 */

/** 按接入方式分组展示；DSH 一个组，每个模型各占一行。 */
export const AGENT_GROUP_LABELS: Record<string, string> = {
  'openai-compatible': 'API 服务',
  'codex-app-server': 'Codex',
  'grok-acp': 'Grok',
  'claude-acp': 'Claude',
  'dsh-acp': 'DSH（每个模型一个 Agent）',
};

/** CLI 接入方式排在 API 服务前面。 */
export const AGENT_GROUP_ORDER = [
  'codex-app-server',
  'grok-acp',
  'claude-acp',
  'dsh-acp',
  'openai-compatible',
];

export const agentGroupLabel = (transport: string): string =>
  AGENT_GROUP_LABELS[transport] ?? transport;

/** DSH 行展示成「模型名 · provider」，一眼能看出是哪个提供方的模型。 */
export const describeAgentLabel = (agent: AgentRow): string => {
  if (agent.transport !== 'dsh-acp') {
    return agent.model ? `${agent.name} · ${agent.model}` : agent.name;
  }
  const provider = agent.provider || 'dsh';
  return `${agent.name} · ${provider}`;
};

export interface AgentGroup {
  key: string;
  label: string;
  agents: AgentRow[];
}

const groupRank = (key: string): number => {
  const index = AGENT_GROUP_ORDER.indexOf(key);
  return index === -1 ? AGENT_GROUP_ORDER.length : index;
};

/** 按 backendKey（接入方式）分组，同一提供方的 Agent 排在一起。 */
export const groupAgentsByBackend = (agents: AgentRow[]): AgentGroup[] => {
  const buckets = new Map<string, AgentRow[]>();
  for (const agent of agents) {
    const key = agent.backendKey || agent.transport;
    const list = buckets.get(key);
    if (list) list.push(agent);
    else buckets.set(key, [agent]);
  }
  return [...buckets.entries()]
    .sort((a, b) => groupRank(a[0]) - groupRank(b[0]) || a[0].localeCompare(b[0]))
    .map(([key, list]) => ({ key, label: agentGroupLabel(key), agents: list }));
};

/** 角色卡片与下拉上展示的能力摘要：能力说明 + 能力标签。 */
export const agentCapabilitySummary = (agent: AgentRow | null): string[] => {
  if (!agent) return [];
  return [agent.description.trim(), agent.capabilityTags.join('、')].filter(
    Boolean
  );
};

/** 单行摘要最多显示多少个字符，超出部分用省略号收尾（中文按字计，约一行的观感宽度）。 */
export const AGENT_SUMMARY_MAX_LENGTH = 40;

/** 收尾省略：超长文本压成一行，鼠标悬停时仍可看全文。 */
export const truncateAgentSummary = (
  text: string,
  maxLength: number = AGENT_SUMMARY_MAX_LENGTH
): string => {
  const value = text.trim();
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}…`;
};

/**
 * 收起状态下单行显示的能力摘要：优先用写好的能力说明，没写就用能力标签。
 * 没有说明也没标签时给出明确提示，而不是留空。
 */
export const summarizeAgentCapability = (
  agent: AgentRow | null,
  maxLength: number = AGENT_SUMMARY_MAX_LENGTH
): string => {
  if (!agent) return '';
  const [description, tags] = agentCapabilitySummary(agent);
  return truncateAgentSummary(description || tags || '未填写能力说明', maxLength);
};

/** 能力全文（悬停提示、展开区展示用），没有内容时同样给出提示。 */
export const agentCapabilityFullText = (agent: AgentRow | null): string => {
  if (!agent) return '';
  const [description, tags] = agentCapabilitySummary(agent);
  return description || tags || '未填写能力说明';
};

/** 状态只有启用与禁用两种。 */
export const agentStatusLabel = (agent: AgentRow): string =>
  agent.enabled ? '已启用' : '已禁用';

/** 展开后展示的技术信息：模型 id、服务 id 这些排查时才关心的字段。 */
export interface AgentTechnicalDetail {
  label: string;
  value: string;
}

export const agentTechnicalDetails = (agent: AgentRow): AgentTechnicalDetail[] => {
  const details: AgentTechnicalDetail[] = [
    { label: 'Agent ID', value: agent.agentId },
    { label: '服务 ID', value: agent.serviceId },
  ];
  if (agent.model) details.push({ label: '模型', value: agent.model });
  details.push({ label: '接入方式', value: agent.transport });
  return details;
};

/** 角色绑定的 Agent：新写法存在 agentId 上，老数据回落到 llmServiceId（同一个服务 id）。 */
export const roleAgentId = (role: RoleConfig): string | null =>
  role.agentId ?? role.llmServiceId ?? null;
