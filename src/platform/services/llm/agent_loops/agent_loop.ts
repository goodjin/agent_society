export const AGENT_LOOP_IDS = Object.freeze({
  PROVIDER: 'provider',
  CODEX: 'codex',
  GROK: 'grok',
  CLAUDE: 'claude',
  DSH: 'dsh',
} as const);

export type AgentLoopId = (typeof AGENT_LOOP_IDS)[keyof typeof AGENT_LOOP_IDS];

export const ROOT_AGENT_LOOP_IDS = Object.freeze([
  AGENT_LOOP_IDS.CODEX,
  AGENT_LOOP_IDS.GROK,
  AGENT_LOOP_IDS.CLAUDE,
  AGENT_LOOP_IDS.DSH,
] as const);

export type RootAgentLoopId = (typeof ROOT_AGENT_LOOP_IDS)[number];

/**
 * 这些 Agent Loop 内部按模型细分：同一个 Loop 下每个模型服务都是一个可选 Agent，
 * 绑定时可以明确指定使用哪一个模型服务。
 * - Provider：每个 API 服务（模型）一个 Agent。
 * - DSH：DSH 里的每个模型（DeepSeek/GLM/MiMo/MiniMax…）各算一个 Agent。
 * 其余 Loop（Codex / Grok / Claude）由 CLI 自己决定模型，只按 Loop 绑定。
 */
export const SERVICE_SELECTABLE_AGENT_LOOP_IDS = Object.freeze([
  AGENT_LOOP_IDS.PROVIDER,
  AGENT_LOOP_IDS.DSH,
] as const);

export type ServiceSelectableAgentLoopId =
  (typeof SERVICE_SELECTABLE_AGENT_LOOP_IDS)[number];

export type AgentLoopExecutionInput = {
  runtimeLlm: any;
  ctx: any;
  message: any;
  agentId: string;
  serviceId: string;
  workspacePath: string;
};

export interface AgentLoopAdapter {
  readonly id: AgentLoopId;
  execute(input: AgentLoopExecutionInput): Promise<void>;
  interrupt(agentId: string): Promise<boolean>;
}

export type AgentLoopSettings = {
  root: RootAgentLoopId;
  services: {
    codex: string | null;
    grok: string | null;
    claude: string | null;
    dsh: string | null;
  };
};

export type AgentLoopBinding = {
  agentLoopId: AgentLoopId;
  serviceId: string;
};

export function isAgentLoopId(value: unknown): value is AgentLoopId {
  return (
    value === AGENT_LOOP_IDS.PROVIDER ||
    value === AGENT_LOOP_IDS.CODEX ||
    value === AGENT_LOOP_IDS.GROK ||
    value === AGENT_LOOP_IDS.CLAUDE ||
    value === AGENT_LOOP_IDS.DSH
  );
}

export function isRootAgentLoopId(value: unknown): value is RootAgentLoopId {
  return (ROOT_AGENT_LOOP_IDS as readonly string[]).includes(value as string);
}

/** Loop 是否允许绑定到具体的服务（模型）。 */
export function acceptsServiceBinding(
  value: unknown
): value is ServiceSelectableAgentLoopId {
  return (SERVICE_SELECTABLE_AGENT_LOOP_IDS as readonly string[]).includes(value as string);
}

export function normalizeAgentLoopId(
  value: unknown,
  fallback: AgentLoopId = AGENT_LOOP_IDS.PROVIDER
): AgentLoopId {
  return isAgentLoopId(value) ? value : fallback;
}

export function normalizeAgentLoopSettings(value: unknown): AgentLoopSettings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const rawServices =
    raw.services && typeof raw.services === 'object'
      ? (raw.services as Record<string, unknown>)
      : {};
  const readServiceId = (key: string): string | null => {
    const value = rawServices[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  };
  return {
    root: isRootAgentLoopId(raw.root) ? raw.root : AGENT_LOOP_IDS.CODEX,
    services: {
      codex: readServiceId('codex'),
      grok: readServiceId('grok'),
      claude: readServiceId('claude'),
      dsh: readServiceId('dsh'),
    },
  };
}
