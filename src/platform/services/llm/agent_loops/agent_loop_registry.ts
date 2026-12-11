import {
  AGENT_LOOP_IDS,
  ROOT_AGENT_LOOP_IDS,
  acceptsServiceBinding,
  isAgentLoopId,
  isRootAgentLoopId,
  normalizeAgentLoopSettings,
  type AgentLoopAdapter,
  type AgentLoopBinding,
  type AgentLoopId,
  type AgentLoopSettings,
  type RootAgentLoopId,
} from './agent_loop.js';
import {
  buildAgentCatalog,
  normalizeAgentSettings,
  type AgentDescriptor,
  type AgentSettings,
} from '../agent_catalog.js';

type ServiceRegistry = {
  getServices(options?: { includeDisabled?: boolean }): any[];
  getServiceById(serviceId: string, options?: { includeDisabled?: boolean }): any | null;
};

const TRANSPORT_BY_LOOP: Record<AgentLoopId, string> = {
  [AGENT_LOOP_IDS.PROVIDER]: 'openai-compatible',
  [AGENT_LOOP_IDS.CODEX]: 'codex-app-server',
  [AGENT_LOOP_IDS.GROK]: 'grok-acp',
  [AGENT_LOOP_IDS.CLAUDE]: 'claude-acp',
  [AGENT_LOOP_IDS.DSH]: 'dsh-acp',
};

type AgentLoopRegistryOptions = {
  serviceRegistry: ServiceRegistry;
  getSettings?: () => AgentLoopSettings | unknown;
  /** 新配置：记录 Root 选中的 Agent。 */
  getAgentSettings?: () => AgentSettings | unknown;
};

export type AgentLoopDescriptor = {
  id: AgentLoopId;
  name: string;
  rootAllowed: boolean;
  transport: string;
  /** true 表示该 Loop 下每个模型服务都是一个独立可选 Agent。 */
  serviceSelectable: boolean;
};

export class AgentLoopRegistry {
  private readonly serviceRegistry: ServiceRegistry;
  private readonly getSettings: () => AgentLoopSettings;
  private readonly getAgentSettings: () => AgentSettings;
  private readonly adapters = new Map<AgentLoopId, AgentLoopAdapter>();

  constructor(options: AgentLoopRegistryOptions) {
    if (!options?.serviceRegistry) {
      throw new Error('AgentLoopRegistry requires serviceRegistry');
    }
    this.serviceRegistry = options.serviceRegistry;
    this.getSettings = () => normalizeAgentLoopSettings(options.getSettings?.());
    this.getAgentSettings = () => normalizeAgentSettings(options.getAgentSettings?.());
  }

  register(adapter: AgentLoopAdapter): void {
    if (!adapter || !isAgentLoopId(adapter.id)) {
      throw new Error('invalid_agent_loop_adapter');
    }
    this.adapters.set(adapter.id, adapter);
  }

  getAdapter(agentLoopId: AgentLoopId): AgentLoopAdapter | null {
    return this.adapters.get(agentLoopId) ?? null;
  }

  list(): AgentLoopDescriptor[] {
    return [
      {
        id: AGENT_LOOP_IDS.PROVIDER,
        name: 'Provider',
        rootAllowed: false,
        transport: TRANSPORT_BY_LOOP.provider,
        serviceSelectable: true,
      },
      {
        id: AGENT_LOOP_IDS.CODEX,
        name: 'Codex',
        rootAllowed: true,
        transport: TRANSPORT_BY_LOOP.codex,
        serviceSelectable: false,
      },
      {
        id: AGENT_LOOP_IDS.GROK,
        name: 'Grok',
        rootAllowed: true,
        transport: TRANSPORT_BY_LOOP.grok,
        serviceSelectable: false,
      },
      {
        id: AGENT_LOOP_IDS.CLAUDE,
        name: 'Claude',
        rootAllowed: true,
        transport: TRANSPORT_BY_LOOP.claude,
        serviceSelectable: false,
      },
      {
        id: AGENT_LOOP_IDS.DSH,
        name: 'DSH',
        rootAllowed: true,
        transport: TRANSPORT_BY_LOOP.dsh,
        serviceSelectable: true,
      },
    ];
  }

  /** 某个 Agent Loop 下所有可绑定的模型服务（每个服务即一个可选 Agent）。 */
  listServicesForLoop(agentLoopId: AgentLoopId): any[] {
    const transport = TRANSPORT_BY_LOOP[agentLoopId];
    return this.serviceRegistry
      .getServices()
      .filter((item) => (item.transport || 'openai-compatible') === transport);
  }

  getRootLoopId(): RootAgentLoopId {
    // Root 现在选的是 Agent；它背后的 loop 由该 Agent 的接入方式决定。
    const loopId = this.inferLoopIdForService(this.getRootAgentId());
    return isRootAgentLoopId(loopId) ? loopId : this.getSettings().root;
  }

  /** 当前可用的 Agent 列表（设置界面与模型选型都用它）。 */
  listAgents(options?: { includeDisabled?: boolean }): AgentDescriptor[] {
    return buildAgentCatalog(this.serviceRegistry.getServices({ includeDisabled: true }), options);
  }

  /**
   * Root 绑定的 Agent。先用新配置 agents.root；没设置时回落到旧的 loop 级设置，
   * 再回落到该 loop 下第一个可用的 Agent。
   */
  getRootAgentId(): string {
    const enabled = this.listAgents({ includeDisabled: false });
    // 1) 新配置里选定的 Agent
    const configured = this.getAgentSettings().root;
    const selected = configured
      ? enabled.find((item) => item.agentId === configured)
      : null;
    if (selected) {
      return selected.agentId;
    }
    // 2) 旧的 loop 级设置：为该 loop 指定的服务仍然优先，并沿用它原来的校验
    const settings = this.getSettings();
    if (settings.services[settings.root]) {
      return this.resolveBinding(settings.root, null).serviceId;
    }
    // 3) 该 loop 下第一个可用 Agent，再退到第一个可用 Agent
    return (
      enabled.find((item) => item.loopId === settings.root)?.agentId
      ?? enabled[0]?.agentId
      ?? ''
    );
  }

  /** Root 执行的绑定：按选中的 Agent 解析出 loop 与模型服务。 */
  resolveRootBinding(agentLoopId?: unknown): AgentLoopBinding {
    if (agentLoopId === undefined || agentLoopId === null) {
      return this.resolveAgentBinding(this.getRootAgentId());
    }
    return this.resolveBinding(this.validateRootLoopId(agentLoopId), null);
  }

  /**
   * 按 Agent 解析绑定。Agent 就是它背后的那个模型服务，loop 由该服务的接入方式决定。
   */
  resolveAgentBinding(agentId: string): AgentLoopBinding {
    const service = typeof agentId === 'string' && agentId
      ? this.serviceRegistry.getServiceById(agentId)
      : null;
    if (!service) {
      throw new Error(`agent_unavailable: ${agentId || '(empty)'}`);
    }
    return {
      agentLoopId: this.inferLoopIdForService(agentId),
      serviceId: service.id,
    };
  }

  /** 校验一个 Agent 是否可用于角色/root。 */
  assertSelectableAgent(agentId: string): AgentDescriptor {
    const agent = this.listAgents({ includeDisabled: false }).find(
      (item) => item.agentId === agentId
    );
    if (!agent) {
      throw new Error(`agent_unavailable: ${agentId || '(empty)'}`);
    }
    return agent;
  }

  validateRootLoopId(value: unknown): RootAgentLoopId {
    if (!isRootAgentLoopId(value)) {
      throw new Error(`invalid_agent_loop: root must use ${ROOT_AGENT_LOOP_IDS.join(' or ')}`);
    }
    return value;
  }

  resolveRoleBinding(agentLoopId: unknown, providerServiceId?: string | null): AgentLoopBinding {
    // 新旧两种写法都接受：传入值是一个已注册的 Agent 就按 Agent 解析，否则按 loop 解析。
    if (typeof agentLoopId === 'string' && this.serviceRegistry.getServiceById(agentLoopId)) {
      return this.resolveAgentBinding(agentLoopId);
    }
    if (!isAgentLoopId(agentLoopId)) {
      throw new Error('invalid_agent_loop');
    }
    return this.resolveBinding(agentLoopId, providerServiceId ?? null);
  }

  inferLoopIdForService(serviceId?: string | null): AgentLoopId {
    if (!serviceId) {
      return AGENT_LOOP_IDS.PROVIDER;
    }
    const service = this.serviceRegistry.getServiceById(serviceId, { includeDisabled: true });
    if (service?.transport === TRANSPORT_BY_LOOP.codex) {
      return AGENT_LOOP_IDS.CODEX;
    }
    if (service?.transport === TRANSPORT_BY_LOOP.grok) {
      return AGENT_LOOP_IDS.GROK;
    }
    if (service?.transport === TRANSPORT_BY_LOOP.claude) {
      return AGENT_LOOP_IDS.CLAUDE;
    }
    if (service?.transport === TRANSPORT_BY_LOOP.dsh) {
      return AGENT_LOOP_IDS.DSH;
    }
    return AGENT_LOOP_IDS.PROVIDER;
  }

  private resolveBinding(
    agentLoopId: AgentLoopId,
    providerServiceId: string | null
  ): AgentLoopBinding {
    const transport = TRANSPORT_BY_LOOP[agentLoopId];
    // Provider 与 DSH 支持按模型细分（每个模型服务即一个 Agent），绑定优先级是：
    // 调用方显式指定的模型服务 → 设置里为该 Loop 保存的服务 → 该 Loop 下第一个可用服务。
    // Codex / Grok / Claude 只按 Loop 绑定，传入的服务 id 会被忽略，模型由 CLI 自己决定。
    const configured = acceptsServiceBinding(agentLoopId)
      ? (providerServiceId
        ?? (agentLoopId === AGENT_LOOP_IDS.PROVIDER
          ? null
          : this.getSettings().services[agentLoopId]))
      : this.getSettings().services[agentLoopId];
    const service = configured
      ? this.serviceRegistry.getServiceById(configured)
      : this.serviceRegistry
          .getServices()
          .find((item) => (item.transport || 'openai-compatible') === transport);

    if (!service || (service.transport || 'openai-compatible') !== transport) {
      const suffix = configured ? `: ${configured}` : '';
      throw new Error(`agent_loop_service_unavailable: ${agentLoopId}${suffix}`);
    }
    return { agentLoopId, serviceId: service.id };
  }
}
