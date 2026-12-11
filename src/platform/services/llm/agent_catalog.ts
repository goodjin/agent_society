import { AGENT_LOOP_IDS, type AgentLoopId } from './agent_loops/agent_loop.js';

/**
 * 一个 Agent = 一个模型服务。
 *
 * 设置界面里不再区分「Agent Loop」和「LLM 配置」两层：用户看到的就是一份 Agent 列表，
 * 每一项都能单独启用/禁用、写能力说明，并且可以被角色或 Root 选中。
 * - API 服务（openai-compatible）每个算一个 Agent。
 * - Codex / Grok / Claude：各自那个 CLI 服务算一个 Agent。
 * - DSH：DSH 里的每个模型各算一个 Agent（同一个 dsh 进程，按会话切换模型）。
 */

export type AgentDescriptor = {
  /** Agent 标识，等于背后的模型服务 id。 */
  agentId: string;
  name: string;
  loopId: AgentLoopId;
  transport: string;
  serviceId: string;
  model: string | null;
  /** DSH 模型所属提供方（如 deepseek-official / zai-coding-cn），其他接入方式为 null。 */
  provider: string | null;
  /** 能力说明/备注，同时展示给模型作为选型依据。 */
  description: string;
  capabilityTags: string[];
  enabled: boolean;
  /** 由 CLI 进程承载（API 服务为 false）。 */
  cli: boolean;
  /** 同一提供方共用一个进程，这里给出进程键。 */
  backendKey: string;
};

export type AgentSettings = {
  /** Root 选中的 Agent。 */
  root: string | null;
};

const LOOP_BY_TRANSPORT: Record<string, AgentLoopId> = {
  'openai-compatible': AGENT_LOOP_IDS.PROVIDER,
  'codex-app-server': AGENT_LOOP_IDS.CODEX,
  'grok-acp': AGENT_LOOP_IDS.GROK,
  'claude-acp': AGENT_LOOP_IDS.CLAUDE,
  'dsh-acp': AGENT_LOOP_IDS.DSH,
};

export const CLI_TRANSPORTS: readonly string[] = Object.freeze(
  Object.keys(LOOP_BY_TRANSPORT).filter((transport) => transport !== 'openai-compatible')
);

export function normalizeLlmTransport(value: unknown): string {
  const transport = typeof value === 'string' && value ? value : 'openai-compatible';
  return LOOP_BY_TRANSPORT[transport] ? transport : 'openai-compatible';
}

export function loopIdForTransport(transport: unknown): AgentLoopId {
  return LOOP_BY_TRANSPORT[normalizeLlmTransport(transport)] ?? AGENT_LOOP_IDS.PROVIDER;
}

/** DSH 的模型选项值是形如 ["deepseek-official","deepseek-v4-pro"] 的字符串。 */
function splitDshModel(model: string | null | undefined): { provider: string | null; name: string } {
  if (typeof model !== 'string' || !model) {
    return { provider: null, name: '' };
  }
  try {
    const parsed = JSON.parse(model);
    if (Array.isArray(parsed) && parsed.length >= 2) {
      return { provider: String(parsed[0]), name: String(parsed[1]) };
    }
  } catch {
    // 非 JSON 模型名按整体处理。
  }
  return { provider: null, name: model };
}

export function normalizeAgentSettings(value: unknown): AgentSettings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    root: typeof raw.root === 'string' && raw.root.trim() ? raw.root.trim() : null,
  };
}

/**
 * 从模型服务列表派生 Agent 列表。`includeDisabled` 为 true 时把禁用的 Agent 也列出来，
 * 设置界面需要看到它们才能重新启用。
 */
export function buildAgentCatalog(
  services: readonly any[] = [],
  options: { includeDisabled?: boolean } = {}
): AgentDescriptor[] {
  const includeDisabled = options.includeDisabled ?? true;
  return (services ?? [])
    .filter((service) => service && typeof service.id === 'string' && service.id)
    .map((service) => {
      const transport = normalizeLlmTransport(service.transport);
      const weight = typeof service.weight === 'number' ? service.weight : 100;
      const dsh = splitDshModel(service.model);
      return {
        agentId: service.id,
        name: typeof service.name === 'string' && service.name ? service.name : service.id,
        loopId: loopIdForTransport(transport),
        transport,
        serviceId: service.id,
        model: typeof service.model === 'string' && service.model ? service.model : null,
        provider: transport === 'dsh-acp' ? dsh.provider : null,
        description: typeof service.description === 'string' ? service.description : '',
        capabilityTags: Array.isArray(service.capabilityTags)
          ? service.capabilityTags.filter((tag: unknown): tag is string => typeof tag === 'string')
          : [],
        enabled: weight > 0,
        cli: transport !== 'openai-compatible',
        backendKey: transport,
      } satisfies AgentDescriptor;
    })
    .filter((agent) => includeDisabled || agent.enabled);
}

/** 只列出可被选用的 Agent（已启用）。 */
export function selectableAgents(agents: readonly AgentDescriptor[]): AgentDescriptor[] {
  return agents.filter((agent) => agent.enabled);
}

/**
 * 渲染成给模型看的清单，让模型按角色需要自己挑 Agent。
 * 只包含已启用的 Agent，带 id、名称和写好的能力说明。
 */
export function renderAgentCatalogForPrompt(agents: readonly AgentDescriptor[]): string {
  const usable = selectableAgents(agents);
  if (usable.length === 0) {
    return '（当前没有启用任何 Agent，创建角色时使用默认 Agent。）';
  }
  return usable
    .map((agent) => {
      const traits = [agent.capabilityTags.join('、'), agent.description.trim()]
        .filter(Boolean)
        .join('；');
      const provider = agent.provider ? `${agent.provider} 提供` : '';
      return `- ${agent.agentId}：${agent.name}${provider ? `（${provider}）` : ''}`
        + `${traits ? `｜能力：${traits}` : '｜能力：未填写，请谨慎选择'}`;
    })
    .join('\n');
}
