import path from 'node:path';
import { LLM_TRANSPORTS, normalizeLlmTransport, type AgentBackend } from './agent_backend.js';
import { CodexAppServerBackend } from './codex_app_server_backend.js';
import { GrokAcpBackend } from './grok_acp_backend.js';
import { ClaudeAcpBackend } from './claude_acp_backend.js';
import { DshAcpBackend } from './dsh_acp_backend.js';
import { SocietyMcpBridge } from './society_mcp_bridge.js';
import { SocietyToolDispatcher } from './society_tool_dispatcher.js';

type FactoryRuntime = {
  config?: any;
  dataDir?: string;
  serviceRegistry?: {
    getServiceById: (_serviceId: string, _options?: { includeDisabled?: boolean }) => any;
    getServices?: (_options?: { includeDisabled?: boolean }) => any[];
  };
  getLlmServiceIdForAgent?: (_agentId: string) => string | null;
  _getAgentTaskId?: (_agentId: string) => string | null;
  _buildAgentContext?: (_agent: any) => any;
  _agents?: Map<string, any>;
};

type BackendFactoryOptions = {
  runtime: FactoryRuntime;
  dataDir?: string;
  serviceRegistry?: FactoryRuntime['serviceRegistry'];
  logger?: any;
  createCodex?: (_options: any) => AgentBackend;
  createGrok?: (_options: any) => AgentBackend;
  createClaude?: (_options: any) => AgentBackend;
  createDsh?: (_options: any) => AgentBackend;
  dispatcher?: SocietyToolDispatcher;
  mcpBridge?: SocietyMcpBridge;
};

export class AgentBackendFactory {
  private readonly runtime: FactoryRuntime;
  private readonly dataDir: string;
  private readonly serviceRegistry?: FactoryRuntime['serviceRegistry'];
  private readonly log: any;
  private readonly createCodex: (_options: any) => AgentBackend;
  private readonly createGrok: (_options: any) => AgentBackend;
  private readonly createClaude: (_options: any) => AgentBackend;
  private readonly createDsh: (_options: any) => AgentBackend;
  private readonly dispatcher: SocietyToolDispatcher;
  private readonly mcpBridge: SocietyMcpBridge;
  /** 每一类提供方只启动一个进程，这里按提供方（transport）存后端。 */
  private readonly backends = new Map<string, AgentBackend>();
  private readonly pendingBackends = new Map<string, Promise<AgentBackend>>();
  private readonly agentBackends = new Map<string, AgentBackend>();
  /** 智能体当前使用的模型服务（Agent），与共享的进程相互独立。 */
  private readonly agentServiceIds = new Map<string, string>();
  private readonly acpRegistrations = new Map<
    string,
    ReturnType<SocietyMcpBridge['registerAgent']>
  >();

  private bridgeStarted = false;
  private bridgeStartPromise: Promise<void> | null = null;
  private closing = false;
  private readonly stopping = new Set<string>();

  constructor(options: BackendFactoryOptions) {
    if (!options?.runtime) {
      throw new Error('AgentBackendFactory requires runtime');
    }
    this.runtime = options.runtime;
    this.dataDir =
      options.dataDir ??
      options.runtime.dataDir ??
      path.resolve(process.cwd(), 'agent-society-data');
    this.serviceRegistry = options.serviceRegistry ?? options.runtime.serviceRegistry;
    this.log = options.logger;
    this.createCodex =
      options.createCodex ?? ((backendOptions) => new CodexAppServerBackend(backendOptions));
    this.createGrok =
      options.createGrok ?? ((backendOptions) => new GrokAcpBackend(backendOptions));
    this.createClaude =
      options.createClaude ?? ((backendOptions) => new ClaudeAcpBackend(backendOptions));
    this.createDsh =
      options.createDsh ?? ((backendOptions) => new DshAcpBackend(backendOptions));
    this.dispatcher =
      options.dispatcher ??
      new SocietyToolDispatcher({ runtime: options.runtime as any, logger: this.log });
    this.mcpBridge =
      options.mcpBridge ?? new SocietyMcpBridge({ dispatcher: this.dispatcher, logger: this.log });
  }

  async getBackendForAgent(
    agentId: string,
    boundServiceId?: string | null
  ): Promise<AgentBackend | null> {
    const serviceId = boundServiceId ?? this.getServiceIdForAgent(agentId);
    if (!serviceId) {
      return null;
    }
    const backend = await this.getBackendForService(serviceId);
    if (backend) {
      this.agentBackends.set(agentId, backend);
      this.agentServiceIds.set(agentId, serviceId);
    }
    return backend;
  }

  /** 该模型服务由哪个提供方进程承载；API 服务不需要本地进程。 */
  private backendKeyForService(service: any): string | null {
    if (!service) {
      return null;
    }
    const transport = normalizeLlmTransport(service.transport);
    return transport === LLM_TRANSPORTS.OPENAI_COMPATIBLE ? null : transport;
  }

  private serviceIdsForBackendKey(key: string): string[] {
    if (typeof this.serviceRegistry?.getServices !== 'function') {
      return [];
    }
    return (this.serviceRegistry.getServices({ includeDisabled: true }) ?? [])
      .filter((service: any) => this.backendKeyForService(service) === key)
      .map((service: any) => service.id);
  }

  async getBackendForService(serviceId: string): Promise<AgentBackend | null> {
    if (this.closing) {
      throw new Error('AgentBackendFactory is closing');
    }
    const service = this.serviceRegistry?.getServiceById(serviceId);
    if (!service) {
      return null;
    }
    const key = this.backendKeyForService(service);
    if (!key) {
      return null;
    }
    const existing = this.backends.get(key);
    if (existing) {
      return existing;
    }
    const pending = this.pendingBackends.get(key);
    if (pending !== undefined) {
      return pending;
    }

    const creation = this.createAndStartBackend(key, service, key);
    this.pendingBackends.set(key, creation);
    try {
      const backend = await creation;
      this.backends.set(key, backend);
      if (this.closing) {
        throw new Error('AgentBackendFactory closed while backend was starting');
      }
      if (this.stopping.has(key)) {
        await backend.close().catch(() => {});
        this.backends.delete(key);
        throw new Error(`AgentBackendFactory stopped ${key} while backend was starting`);
      }
      return backend;
    } finally {
      this.pendingBackends.delete(key);
    }
  }

  async startService(serviceId: string): Promise<AgentBackend> {
    if (this.closing) {
      throw new Error('AgentBackendFactory is closing');
    }
    const service = this.serviceRegistry?.getServiceById(serviceId);
    if (!service) {
      throw new Error(`cli_service_not_found: ${serviceId}`);
    }
    const transport = normalizeLlmTransport(service.transport);
    if (transport === LLM_TRANSPORTS.OPENAI_COMPATIBLE) {
      throw new Error('cli_transport_required');
    }
    const backend = await this.getBackendForService(serviceId);
    if (!backend) {
      throw new Error(`cli_service_unavailable: ${serviceId}`);
    }
    return backend;
  }

  async stopService(serviceId: string): Promise<void> {
    if (this.closing) {
      throw new Error('AgentBackendFactory is closing');
    }
    // 同一提供方的所有 Agent 共用一个进程，停掉其中一个模型即停止该提供方进程。
    const key = this.backendKeyForService(this.serviceRegistry?.getServiceById(serviceId));
    if (!key) {
      this.unbindAgentsForService(serviceId);
      return;
    }
    this.stopping.add(key);
    try {
      const pending = this.pendingBackends.get(key);
      let backend = this.backends.get(key) ?? null;
      if (pending) {
        try {
          backend = await pending;
        } catch {
          backend = this.backends.get(key) ?? backend;
        }
      }
      if (backend) {
        await backend.close().catch(() => {});
      }
      this.backends.delete(key);
      this.pendingBackends.delete(key);
      for (const ownedServiceId of this.serviceIdsForBackendKey(key)) {
        this.unbindAgentsForService(ownedServiceId);
      }
    } finally {
      this.stopping.delete(key);
    }
  }

  hasBackendForAgent(agentId: string): boolean {
    return this.agentBackends.has(agentId);
  }

  getFallbackServiceIdForAgent(agentId: string): string | null {
    const serviceId = this.agentServiceIds.get(agentId) ?? this.getServiceIdForAgent(agentId);
    const fallbackServiceId = serviceId
      ? this.serviceRegistry?.getServiceById(serviceId)?.fallbackServiceId
      : null;
    return typeof fallbackServiceId === 'string' &&
      fallbackServiceId &&
      fallbackServiceId !== serviceId
      ? fallbackServiceId
      : null;
  }

  getHealthForService(serviceId: string): Promise<any | null> {
    const backend = this.backends.get(this.backendKeyForService(
      this.serviceRegistry?.getServiceById(serviceId, { includeDisabled: true })
    ) ?? '');
    return backend ? backend.health() : Promise.resolve(null);
  }

  private async createAndStartBackend(
    key: string,
    service: any,
    transport: string
  ): Promise<AgentBackend> {
    // 进程按提供方共享：命令与启动参数取该提供方的首个服务，模型则在每个会话上单独确定。
    const serviceId = service.id;
    let backend: AgentBackend;
    if (transport === LLM_TRANSPORTS.CODEX_APP_SERVER) {
      backend = this.createCodex({
        serviceId,
        dataDir: this.dataDir,
        command: service.executable,
        args: Array.isArray(service.args) && service.args.length > 0 ? service.args : undefined,
        model: service.model,
        approvalPolicy: service.approvalPolicy,
        sandbox: service.sandbox,
        toolDispatcher: this.dispatcher,
        logger: this.log,
      });
    } else {
      // Grok / Claude / DSH 都通过 ACP 协议接入；Society 控制工具经本地 MCP bridge 暴露。
      await this.ensureBridgeStarted();
      const acpOptions = {
        serviceId,
        dataDir: this.dataDir,
        command: service.executable,
        args: Array.isArray(service.args) && service.args.length > 0 ? service.args : undefined,
        mcpServersForAgent: (agentId: string) => [this.getAcpRegistration(agentId).mcpServer],
        ownsService: (candidateId: string) =>
          this.backendKeyForService(
            this.serviceRegistry?.getServiceById(candidateId, { includeDisabled: true })
          ) === key,
        listServiceIds: () => this.serviceIdsForBackendKey(key),
        logger: this.log,
      };
      if (transport === LLM_TRANSPORTS.DSH_ACP) {
        // DSH 的模型是会话级选项：一个模型服务 = 一个 Agent，会话建立时固定该模型。
        backend = this.createDsh({ ...acpOptions, model: service.model });
      } else {
        backend =
          transport === LLM_TRANSPORTS.CLAUDE_ACP
            ? this.createClaude({
                ...acpOptions,
                // approvalPolicy 与 Codex 语义一致：never 表示平台自动放行工具权限请求。
                permissionPolicy: service.approvalPolicy === 'untrusted' ? 'deny' : 'allow',
              })
            : this.createGrok(acpOptions);
      }
    }
    try {
      await backend.start();
      return backend;
    } catch (error) {
      await backend.close().catch(() => {});
      throw error;
    }
  }

  bindAgentContext(agentId: string, ctx: any, taskId?: string | null): () => void {
    return this.dispatcher.bindAgent(agentId, { ctx, taskId });
  }

  interrupt(agentId: string): Promise<boolean> {
    const backend = this.agentBackends.get(agentId);
    return backend ? backend.interrupt(agentId).catch(() => false) : Promise.resolve(false);
  }

  async close(): Promise<void> {
    this.closing = true;
    const pendingResults = await Promise.allSettled([...this.pendingBackends.values()]);
    const pending = pendingResults
      .filter(
        (result): result is PromiseFulfilledResult<AgentBackend> => result.status === 'fulfilled'
      )
      .map((result) => result.value);
    const allBackends = new Set([...this.backends.values(), ...pending]);
    await Promise.allSettled([...allBackends].map((backend) => backend.close()));
    this.backends.clear();
    this.pendingBackends.clear();
    this.agentBackends.clear();
    this.agentServiceIds.clear();
    for (const registration of this.acpRegistrations.values()) {
      registration.revoke();
    }
    this.acpRegistrations.clear();
    if (this.bridgeStarted) {
      await this.mcpBridge.stop();
      this.bridgeStarted = false;
    }
  }

  private async ensureBridgeStarted(): Promise<void> {
    if (this.bridgeStarted) {
      return;
    }
    if (this.bridgeStartPromise === null) {
      this.bridgeStartPromise = this.mcpBridge
        .start()
        .then(() => {
          this.bridgeStarted = true;
        })
        .finally(() => {
          this.bridgeStartPromise = null;
        });
    }
    await this.bridgeStartPromise;
  }

  private unbindAgentsForService(serviceId: string): void {
    for (const [agentId] of this.agentBackends) {
      if (this.agentServiceIds.get(agentId) !== serviceId) {
        continue;
      }
      this.agentBackends.delete(agentId);
      this.agentServiceIds.delete(agentId);
      const registration = this.acpRegistrations.get(agentId);
      if (registration) {
        registration.revoke();
        this.acpRegistrations.delete(agentId);
      }
    }
  }

  private getServiceIdForAgent(agentId: string): string | null {
    return (
      this.runtime.getLlmServiceIdForAgent?.(agentId) ??
      this.runtime.config?.agentBackend?.defaultServiceId ??
      this.runtime.config?.llm?.serviceId ??
      null
    );
  }

  private getAcpRegistration(agentId: string): ReturnType<SocietyMcpBridge['registerAgent']> {
    const existing = this.acpRegistrations.get(agentId);
    if (existing) {
      return existing;
    }
    const registration = this.mcpBridge.registerAgent(agentId);
    this.acpRegistrations.set(agentId, registration);
    return registration;
  }
}
