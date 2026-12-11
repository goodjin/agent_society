import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { createNoopModuleLogger } from '../../../utils/logger/logger.js';
import {
  type AgentBackend,
  type AgentInput,
  type AgentTurnInput,
  type AgentTurnResult,
  type BackendHealth,
  type LlmTransport,
  type OpenSessionInput,
  type SessionBinding,
} from './agent_backend.js';
import { CliSessionStore } from './cli_session_store.js';
import {
  JsonRpcError,
  JsonRpcPeer,
  type WireFrameHandler,
  type WireMessage,
} from './json_rpc_peer.js';
import { ProviderProcessSupervisor } from './provider_process_supervisor.js';

type RpcRecord = Record<string, any>;

type PendingPrompt = {
  agentId: string;
  sessionId: string;
  turnId: string;
  content: string;
  contextUsage?: { used: number; size: number; cost?: unknown };
};

/**
 * 描述某个 ACP（Agent Client Protocol）agent 的差异点。
 * 协议本身（initialize / session/new / session/prompt / session/update / session/cancel）
 * 对所有 ACP agent 相同，这里只保留 CLI 启动方式、认证方式与少量扩展开关。
 */
export interface AcpBackendProfile {
  transport: LlmTransport;
  /** 日志与错误信息中使用的名称，例如 `Grok ACP`。 */
  label: string;
  defaultCommand: string;
  defaultArgs: string[];
  /**
   * initialize 后调用 `authenticate` 使用的 methodId；为 null 表示 agent
   * 直接复用 CLI 自身登录态，不调用 `authenticate`。
   */
  defaultAuthMethodId: string | null;
  /** 未登录时给用户的提示，例如 ``run `grok login` first``。 */
  loginHint: string;
  /**
   * 为 true 时角色提示词通过 `session/new._meta.systemPrompt.append` 传入；
   * 否则在首个 prompt 前注入 `<agent_instructions>` 文本块。
   */
  instructionsViaSessionMeta?: boolean;
  /** protocolVersion 记录到 session binding 的标签。 */
  protocolLabel?: string;
}

export interface AcpBackendOptions {
  serviceId: string;
  dataDir: string;
  command?: string;
  args?: string[];
  requestTimeoutMs?: number;
  turnTimeoutMs?: number;
  authMethodId?: string | null;
  /**
   * agent 请求工具权限（`session/request_permission`）时的策略：
   * `allow` 自动选择允许项，`deny` 自动拒绝。默认 `allow`。
   */
  permissionPolicy?: 'allow' | 'deny';
  /**
   * 该服务默认使用的模型标识。仅在 agent 支持按会话选模型时有意义；
   * 默认 ACP 后端忽略该字段。
   */
  model?: string;
  mcpServers?: unknown[];
  mcpServersForAgent?: (_agentId: string) => unknown[];
  logger?: any;
  supervisor?: ProviderProcessSupervisor;
  sessionStore?: CliSessionStore;
  /**
   * 同一个提供方只启动一个进程，这里判断某个模型服务是否由本进程承载。
   * 未注入时退回到「只服务 serviceId 本身」。
   */
  ownsService?: (serviceId: string) => boolean;
  /** 本进程承载的全部模型服务（用于健康统计与会话恢复）。 */
  listServiceIds?: () => string[];
}

export class AcpBackend implements AgentBackend {
  readonly transport: LlmTransport;
  readonly conversationMode = 'provider-managed' as const;
  readonly serviceId: string;
  protected readonly profile: AcpBackendProfile;
  protected readonly label: string;
  protected readonly requestTimeoutMs: number;
  private readonly turnTimeoutMs: number;
  private readonly authMethodId: string | null;
  private readonly permissionPolicy: 'allow' | 'deny';
  /** 服务配置声明的模型标识，供支持按会话选模型的 ACP 后端使用。 */
  protected readonly model?: string;
  private readonly ownsService?: (serviceId: string) => boolean;
  private readonly listServiceIds: () => string[];
  private readonly mcpServers: unknown[];
  private readonly mcpServersForAgent?: (_agentId: string) => unknown[];
  private readonly log: any;
  private readonly supervisor: ProviderProcessSupervisor;
  private readonly sessionStore: CliSessionStore;
  /** Provider sessions attached to the current connection (not persisted state). */
  private readonly attachedSessions = new Set<string>();
  private readonly activeByAgent = new Map<string, PendingPrompt>();
  private readonly activeBySession = new Map<string, PendingPrompt>();
  private readonly initialInstructions = new Map<string, string>();
  private peer: JsonRpcPeer | null = null;
  private peerChild: ChildProcessWithoutNullStreams | null = null;
  private connectPromise: Promise<void> | null = null;
  private started = false;
  private stopped = false;
  private authenticated = false;
  /** 是否收到过 agent 的 `_auth/status_update`；收到后以其为准。 */
  private authStatusReported = false;
  private supportsLoad = false;
  private supportsResume = false;
  private supportsSteering = false;
  private cliVersion?: string;
  private accountType?: string;
  private lastError?: string;
  private turnSequence = 0;
  /** 宿主的帧订阅：所有线上帧（含出向）都递上去做归属与记账。 */
  private readonly frameHandlers = new Set<WireFrameHandler>();

  /** 宿主订阅线上每一帧；返回退订函数。 */
  onFrame(handler: WireFrameHandler): () => void {
    this.frameHandlers.add(handler);
    return () => this.frameHandlers.delete(handler);
  }

  /** 进程是否还活着（宿主据此决定走挂接还是重建）。 */
  isProcessAlive(): boolean {
    return Boolean(this.peer && this.peerChild && this.peerChild.exitCode === null);
  }

  private emitWireFrame(frame: WireMessage): void {
    for (const handler of this.frameHandlers) {
      try {
        handler(frame);
      } catch (error) {
        void this.log?.warn?.('帧订阅者抛错', {
          method: frame.method,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  constructor(profile: AcpBackendProfile, options: AcpBackendOptions) {
    if (!options?.serviceId) {
      throw new Error(`${profile.label} backend requires serviceId`);
    }
    if (!options?.dataDir && !options?.sessionStore) {
      throw new Error(`${profile.label} backend requires dataDir or sessionStore`);
    }
    this.profile = profile;
    this.label = profile.label;
    this.transport = profile.transport;
    this.serviceId = options.serviceId;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.turnTimeoutMs = options.turnTimeoutMs ?? 30 * 60_000;
    this.authMethodId =
      options.authMethodId === undefined ? profile.defaultAuthMethodId : options.authMethodId;
    this.permissionPolicy = options.permissionPolicy ?? 'allow';
    this.model = typeof options.model === 'string' ? options.model.trim() || undefined : undefined;
    this.ownsService = options.ownsService;
    this.listServiceIds = options.listServiceIds ?? (() => [this.serviceId]);
    this.mcpServers = [...(options.mcpServers ?? [])];
    this.mcpServersForAgent = options.mcpServersForAgent;
    this.log = options.logger ?? createNoopModuleLogger();
    this.supervisor =
      options.supervisor ??
      new ProviderProcessSupervisor({
        serviceId: this.serviceId,
        command: options.command ?? profile.defaultCommand,
        args: options.args ?? [...profile.defaultArgs],
        logger: this.log,
      });
    this.sessionStore =
      options.sessionStore ?? new CliSessionStore({ dataDir: options.dataDir, logger: this.log });
    this.supervisor.on('started', (child) => {
      if (this.started && !this.stopped) {
        void this.connect(child).catch((error) => this.recordError(error));
      }
    });
    this.supervisor.on('exit', ({ expected }) => {
      if (!expected) {
        this.handleConnectionLoss(new Error(`${this.label} process exited unexpectedly`));
      }
    });
  }

  async start(): Promise<void> {
    if (this.stopped) {
      throw new Error(`${this.label} backend is closed`);
    }
    this.started = true;
    await this.sessionStore.load();
    const child = await this.supervisor.ensureStarted();
    await this.connect(child);
  }

  health(): Promise<BackendHealth> {
    const stats = this.supervisor.getStats();
    return Promise.resolve({
      status: this.stopped
        ? 'stopped'
        : this.peer && this.authenticated
          ? 'ready'
          : stats.running
            ? 'starting'
            : 'failed',
      transport: this.transport,
      serviceId: this.serviceId,
      pid: stats.pid,
      cliVersion: this.cliVersion,
      activeSessions: this.ownedSessionCount(),
      activeTurns: this.activeByAgent.size,
      restartCount: stats.restartCount,
      uptimeMs: stats.uptimeMs,
      authenticated: this.authenticated,
      accountType: this.accountType,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    });
  }

  /**
   * 新会话建立后的可选配置钩子。默认 ACP agent 由自身决定模型，因此这里是空实现；
   * 支持按会话选模型的 agent（例如 DSH）覆写它，把服务声明的模型固定到新会话上。
   */
  protected async applySessionConfig(
    _peer: JsonRpcPeer,
    _sessionId: string,
    _newSessionResponse: Record<string, unknown>,
    _model?: string
  ): Promise<void> {}

  async openSession(input: OpenSessionInput): Promise<SessionBinding> {
    this.assertService(input.serviceId);
    await this.ensureConnected();
    // 同一个进程可以服务多个模型服务，会话按各自的模型服务分别保存。
    const serviceId = input.serviceId;
    const existing = this.sessionStore.get(input.agentId, serviceId);
    if (existing?.state === 'ready') {
      return existing;
    }
    if (existing) {
      try {
        return await this.resumeSession(existing);
      } catch (error) {
        if (!isSessionNotFoundError(error)) {
          throw error;
        }
        await this.sessionStore.remove(input.agentId, serviceId);
        return this.createSession(input, existing);
      }
    }
    return this.createSession(input);
  }

  private async createSession(
    input: OpenSessionInput,
    replaced?: SessionBinding
  ): Promise<SessionBinding> {
    const useSessionMeta = this.profile.instructionsViaSessionMeta === true;
    const response = (await this.requirePeer().request(
      'session/new',
      {
        cwd: path.resolve(input.workspacePath),
        mcpServers: this.resolveMcpServers(input.agentId),
        ...(useSessionMeta && input.systemPrompt
          ? { _meta: { systemPrompt: { append: input.systemPrompt } } }
          : {}),
      },
      { timeoutMs: this.requestTimeoutMs }
    )) as RpcRecord;
    const sessionId = response?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new JsonRpcError(`${this.label} session/new did not return a session id`);
    }
    await this.applySessionConfig(
      this.requirePeer(),
      sessionId,
      response,
      input.model ?? this.model
    );
    this.attachedSessions.add(sessionId);
    if (input.systemPrompt && !useSessionMeta) {
      this.initialInstructions.set(input.agentId, input.systemPrompt);
    }
    const now = new Date().toISOString();
    return this.sessionStore.upsert({
      agentId: input.agentId,
      serviceId: input.serviceId,
      transport: this.transport,
      providerSessionId: sessionId,
      ...(replaced
        ? {
            providerSessionRootId: replaced.providerSessionRootId ?? replaced.providerSessionId,
          }
        : {}),
      workspacePath: input.workspacePath,
      state: 'ready',
      createdAt: now,
      updatedAt: now,
      protocolVersion: this.protocolLabel(),
      cliVersion: this.cliVersion,
    });
  }

  async resumeSession(binding: SessionBinding): Promise<SessionBinding> {
    this.assertBinding(binding);
    await this.ensureConnected();
    await this.resumeProviderSession(this.requirePeer(), binding);
    return this.sessionStore.upsert({
      ...binding,
      state: 'ready',
      protocolVersion: this.protocolLabel(),
      cliVersion: this.cliVersion,
    });
  }

  async runTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
    this.assertService(input.serviceId);
    if (this.activeByAgent.has(input.agentId)) {
      throw new Error(`Agent ${input.agentId} already has an active ${this.label} prompt`);
    }
    await this.ensureConnected();
    const binding = this.sessionStore.get(input.agentId, input.serviceId);
    if (!binding) {
      throw new Error(`No ${this.label} session binding for agent ${input.agentId}`);
    }
    const serviceId = binding.serviceId;
    const turnId = `acp-${Date.now()}-${++this.turnSequence}`;
    const pending: PendingPrompt = {
      agentId: input.agentId,
      sessionId: binding.providerSessionId,
      turnId,
      content: '',
    };
    this.activeByAgent.set(input.agentId, pending);
    this.activeBySession.set(binding.providerSessionId, pending);
    await this.sessionStore.updateState(input.agentId, serviceId, 'running', {
      lastTurnId: turnId,
    });

    const prompt = input.input.map((item) => toAcpContent(item, this.label));
    const instruction =
      this.initialInstructions.get(input.agentId) ??
      (typeof input.metadata?.systemPrompt === 'string' &&
      this.profile.instructionsViaSessionMeta !== true
        ? input.metadata.systemPrompt
        : undefined);
    if (instruction) {
      prompt.unshift({
        type: 'text',
        text: `<agent_instructions>\n${instruction}\n</agent_instructions>`,
      });
    }

    try {
      const response = (await this.requirePeer().request(
        'session/prompt',
        {
          sessionId: binding.providerSessionId,
          prompt,
        },
        { timeoutMs: this.turnTimeoutMs }
      )) as RpcRecord;
      this.initialInstructions.delete(input.agentId);
      const status = normalizeStopReason(response?.stopReason);
      await this.sessionStore.updateState(
        input.agentId,
        serviceId,
        status === 'completed' ? 'ready' : status === 'interrupted' ? 'interrupted' : 'failed',
        { lastTurnId: turnId }
      );
      return {
        agentId: input.agentId,
        serviceId,
        providerSessionId: binding.providerSessionId,
        turnId,
        content: pending.content,
        status,
        metadata: {
          stopReason: response?.stopReason,
          ...(status === 'failed' && response?.stopReason
            ? { error: `${this.label} stopped with reason ${response.stopReason}` }
            : {}),
          ...(pending.contextUsage ? { contextUsage: pending.contextUsage } : {}),
        },
      };
    } catch (error) {
      await this.sessionStore.updateState(input.agentId, serviceId, 'failed', {
        lastTurnId: turnId,
      });
      throw error;
    } finally {
      this.cleanupPrompt(pending);
    }
  }

  async steer(agentId: string, input: AgentInput[]): Promise<void> {
    const pending = this.activeByAgent.get(agentId);
    if (!pending) {
      throw new Error(`Agent ${agentId} has no active ${this.label} prompt`);
    }
    if (!this.supportsSteering) {
      throw new Error(
        `${this.label} does not support in-turn steering; interrupt and send a new prompt`
      );
    }
    await this.requirePeer().request(
      '_session/steering',
      {
        sessionId: pending.sessionId,
        prompt: input.map((item) => toAcpContent(item, this.label)),
      },
      { timeoutMs: this.requestTimeoutMs }
    );
  }

  async interrupt(agentId: string): Promise<boolean> {
    const pending = this.activeByAgent.get(agentId);
    if (!pending) {
      return false;
    }
    await this.ensureConnected();
    this.requirePeer().notify('session/cancel', { sessionId: pending.sessionId });
    return true;
  }

  async close(): Promise<void> {
    this.stopped = true;
    this.started = false;
    this.handleConnectionLoss(new Error(`${this.label} backend closed`));
    await this.supervisor.stop();
  }

  private async ensureConnected(): Promise<void> {
    if (!this.started) {
      await this.start();
      return;
    }
    const child = await this.supervisor.ensureStarted();
    await this.connect(child);
  }

  private connect(child: ChildProcessWithoutNullStreams): Promise<void> {
    if (this.peerChild === child && this.peer && this.connectPromise === null) {
      return Promise.resolve();
    }
    if (this.peerChild === child && this.connectPromise !== null) {
      return this.connectPromise;
    }
    this.peer?.close(new Error(`${this.label} process replaced`));
    this.peerChild = child;
    this.authStatusReported = false;
    const peer = new JsonRpcPeer({
      readable: child.stdout,
      writable: child.stdin,
      logger: this.log,
      requestTimeoutMs: this.requestTimeoutMs,
      includeJsonRpcVersion: true,
    });
    this.peer = peer;
    peer.onFrame((frame) => this.emitWireFrame(frame));
    this.registerNotifications(peer);
    this.registerRequests(peer);
    this.connectPromise = this.initialize(peer)
      .catch((error) => {
        this.recordError(error);
        peer.close(asError(error));
        if (this.peer === peer) {
          this.peer = null;
        }
        throw error;
      })
      .finally(() => {
        if (this.peer === peer) {
          this.connectPromise = null;
        }
      });
    return this.connectPromise;
  }

  private async initialize(peer: JsonRpcPeer): Promise<void> {
    const initialized = (await peer.request(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
      },
      { timeoutMs: this.requestTimeoutMs }
    )) as RpcRecord;
    if (initialized?.protocolVersion !== 1) {
      throw new Error(
        `Unsupported ${this.label} protocol version: ${initialized?.protocolVersion}`
      );
    }
    this.cliVersion = initialized?._meta?.agentVersion ?? initialized?.agentInfo?.version;
    this.supportsLoad = initialized?.agentCapabilities?.loadSession === true;
    this.supportsResume = Boolean(initialized?.agentCapabilities?.sessionCapabilities?.resume);
    this.supportsSteering = initialized?._meta?.steering?.supported === true;

    if (this.authMethodId) {
      const authMethods = Array.isArray(initialized.authMethods) ? initialized.authMethods : [];
      if (!authMethods.some((method) => method?.id === this.authMethodId)) {
        throw new Error(
          `${this.label} does not offer ${this.authMethodId}; ${this.profile.loginHint}`
        );
      }
      const auth = (await peer.request(
        'authenticate',
        {
          methodId: this.authMethodId,
          _meta: { headless: true },
        },
        { timeoutMs: this.requestTimeoutMs }
      )) as RpcRecord;
      this.accountType =
        auth?._meta?.subscription_tier ?? auth?._meta?.auth_mode ?? this.authMethodId;
      this.authenticated = true;
      this.lastError = undefined;
    } else if (!this.authStatusReported) {
      // agent 复用 CLI 自身登录态；在 `_auth/status_update` 回推前先视为可用。
      this.authenticated = true;
      this.accountType = this.accountType ?? 'cli-login';
      this.lastError = undefined;
    }
    await this.restoreBindings(peer);
  }

  private async restoreBindings(peer: JsonRpcPeer): Promise<void> {
    for (const binding of this.ownedBindings()) {
      try {
        await this.sessionStore.updateState(binding.agentId, binding.serviceId, 'recovering');
        await this.resumeProviderSession(peer, binding);
        await this.sessionStore.updateState(binding.agentId, binding.serviceId, 'ready', {
          cliVersion: this.cliVersion,
        });
      } catch (error) {
        await this.sessionStore.updateState(binding.agentId, binding.serviceId, 'failed');
        void this.log.warn?.(`Unable to resume ${this.label} session`, {
          agentId: binding.agentId,
          sessionId: binding.providerSessionId,
          error: asError(error).message,
        });
      }
    }
  }

  private async resumeProviderSession(peer: JsonRpcPeer, binding: SessionBinding): Promise<void> {
    // Host restoration can follow startup restoration, or a failed turn in the
    // same process. Loading an already attached session is rejected by DSH.
    if (this.attachedSessions.has(binding.providerSessionId)) return;
    const params = {
      sessionId: binding.providerSessionId,
      cwd: path.resolve(binding.workspacePath),
      mcpServers: this.resolveMcpServers(binding.agentId),
    };
    if (this.supportsResume) {
      await peer.request('session/resume', params, { timeoutMs: this.requestTimeoutMs });
      this.attachedSessions.add(binding.providerSessionId);
      return;
    }
    if (this.supportsLoad) {
      await peer.request('session/load', params, { timeoutMs: this.requestTimeoutMs });
      this.attachedSessions.add(binding.providerSessionId);
      return;
    }
    throw new Error(`${this.label} does not support persistent session resume or load`);
  }

  private registerNotifications(peer: JsonRpcPeer): void {
    peer.onNotification('session/update', (raw) => {
      const params = raw as RpcRecord;
      const pending = this.activeBySession.get(params.sessionId);
      if (!pending) {
        return;
      }
      const update = params.update;
      if (update?.sessionUpdate === 'agent_message_chunk' && update?.content?.type === 'text') {
        pending.content += update.content.text ?? '';
      } else if (update?.sessionUpdate === 'usage_update') {
        pending.contextUsage = {
          used: update.used,
          size: update.size,
          ...(update.cost ? { cost: update.cost } : {}),
        };
      }
    });
    // claude-agent-acp 等复用 CLI 登录态的 agent 通过该扩展通知回推登录身份。
    peer.onNotification('_auth/status_update', (raw) => {
      const status = (raw as RpcRecord)?.authStatus;
      if (!status || typeof status !== 'object') {
        return;
      }
      this.authStatusReported = true;
      if (status.kind === 'none') {
        this.authenticated = false;
        this.lastError = `${this.label} is not logged in; ${this.profile.loginHint}`;
        return;
      }
      this.authenticated = true;
      this.accountType =
        status.account?.plan ??
        status.label ??
        (typeof status.kind === 'string' ? status.kind : undefined);
      if (this.lastError?.includes('not logged in')) {
        this.lastError = undefined;
      }
    });
    peer.on('close', (error) => {
      if (this.peer === peer && !this.stopped) {
        this.handleConnectionLoss(asError(error));
      }
    });
  }

  private registerRequests(peer: JsonRpcPeer): void {
    peer.onRequest('session/request_permission', (raw) => {
      const params = raw as RpcRecord;
      const options: RpcRecord[] = Array.isArray(params?.options) ? params.options : [];
      const preferred =
        this.permissionPolicy === 'allow'
          ? ['allow_always', 'allow_once']
          : ['reject_once', 'reject_always'];
      const choice =
        preferred.map((kind) => options.find((option) => option?.kind === kind)).find(Boolean) ??
        (this.permissionPolicy === 'allow'
          ? options.find((option) => /allow/iu.test(String(option?.kind ?? option?.optionId)))
          : options.find((option) =>
              /reject|deny/iu.test(String(option?.kind ?? option?.optionId))
            ));
      if (!choice?.optionId) {
        return { outcome: { outcome: 'cancelled' } };
      }
      return { outcome: { outcome: 'selected', optionId: choice.optionId } };
    });
  }

  private cleanupPrompt(pending: PendingPrompt): void {
    if (this.activeByAgent.get(pending.agentId) === pending) {
      this.activeByAgent.delete(pending.agentId);
    }
    if (this.activeBySession.get(pending.sessionId) === pending) {
      this.activeBySession.delete(pending.sessionId);
    }
  }

  private handleConnectionLoss(error: Error): void {
    this.attachedSessions.clear();
    this.recordError(error);
    this.authenticated = false;
    this.peer = null;
    this.peerChild = null;
    this.connectPromise = null;
    for (const pending of [...this.activeByAgent.values()]) {
      this.cleanupPrompt(pending);
      void this.sessionStore.updateState(pending.agentId, this.serviceId, 'recovering');
    }
  }

  private requirePeer(): JsonRpcPeer {
    if (!this.peer) {
      throw new Error(`${this.label} is not connected`);
    }
    return this.peer;
  }

  private resolveMcpServers(agentId: string): unknown[] {
    return [...this.mcpServers, ...(this.mcpServersForAgent?.(agentId) ?? [])];
  }

  private protocolLabel(): string {
    return this.profile.protocolLabel ?? 'acp-v1';
  }

  private assertService(serviceId: string): void {
    if (serviceId === this.serviceId || this.ownsService?.(serviceId)) {
      return;
    }
    throw new Error(`Expected service ${this.serviceId}, received ${serviceId}`);
  }

  /** 本进程承载的全部模型服务的会话。 */
  private ownedBindings(): SessionBinding[] {
    return this.listServiceIds()
      .flatMap((serviceId) => this.sessionStore.list({ serviceId }))
      .filter((binding) => binding.transport === this.transport);
  }

  private ownedSessionCount(): number {
    return this.ownedBindings().length;
  }

  private assertBinding(binding: SessionBinding): void {
    this.assertService(binding.serviceId);
    if (binding.transport !== this.transport) {
      throw new Error(`Session binding is not a ${this.label} binding`);
    }
  }

  private recordError(error: unknown): void {
    this.lastError = asError(error).message;
  }
}

function toAcpContent(input: AgentInput, label: string): RpcRecord {
  if (input.type === 'text') {
    return { type: 'text', text: input.text ?? '' };
  }
  if ((input.type === 'image' || input.type === 'file') && input.path) {
    const absolutePath = path.resolve(input.path);
    return {
      type: 'text',
      text: `Local ${input.type}: ${absolutePath}${input.mimeType ? ` (${input.mimeType})` : ''}`,
    };
  }
  throw new Error(`Unsupported ${label} input: ${input.type}`);
}

function normalizeStopReason(reason: unknown): AgentTurnResult['status'] {
  if (reason === 'end_turn') {
    return 'completed';
  }
  if (reason === 'cancelled') {
    return 'interrupted';
  }
  return 'failed';
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function isSessionNotFoundError(error: unknown): boolean {
  const candidate = error as { code?: number; message?: string };
  const message = candidate?.message ?? String(error ?? '');
  return (
    candidate?.code === -32004 ||
    /(?:thread|session).*(?:not found|does not exist|unknown|missing)/iu.test(message)
  );
}
