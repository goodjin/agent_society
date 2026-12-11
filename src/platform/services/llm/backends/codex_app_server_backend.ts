import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { createNoopModuleLogger } from '../../../utils/logger/logger.js';
import {
  LLM_TRANSPORTS,
  type AgentBackend,
  type AgentInput,
  type AgentTurnInput,
  type AgentTurnResult,
  type AgentTurnUsage,
  type BackendHealth,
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
import type { SocietyToolDispatcher } from './society_tool_dispatcher.js';

type RpcRecord = Record<string, any>;

type PendingTurn = {
  agentId: string;
  threadId: string;
  turnId?: string;
  content: string;
  usage?: AgentTurnUsage;
  settled: boolean;
  resolve: (_result: AgentTurnResult) => void;
  reject: (_error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export interface CodexAppServerBackendOptions {
  serviceId: string;
  dataDir: string;
  command?: string;
  args?: string[];
  model?: string;
  approvalPolicy?: 'untrusted' | 'on-request' | 'never';
  sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
  requestTimeoutMs?: number;
  turnTimeoutMs?: number;
  clientVersion?: string;
  logger?: any;
  supervisor?: ProviderProcessSupervisor;
  sessionStore?: CliSessionStore;
  toolDispatcher?: SocietyToolDispatcher;
}

export class CodexAppServerBackend implements AgentBackend {
  readonly transport = LLM_TRANSPORTS.CODEX_APP_SERVER;
  readonly conversationMode = 'provider-managed' as const;
  readonly serviceId: string;
  private readonly model?: string;
  private readonly approvalPolicy: 'untrusted' | 'on-request' | 'never';
  private readonly sandbox: 'read-only' | 'workspace-write' | 'danger-full-access';
  private readonly requestTimeoutMs: number;
  private readonly turnTimeoutMs: number;
  private readonly clientVersion: string;
  private readonly log: any;
  private readonly supervisor: ProviderProcessSupervisor;
  private readonly sessionStore: CliSessionStore;
  private readonly toolDispatcher?: SocietyToolDispatcher;
  private readonly pendingByThread = new Map<string, PendingTurn>();
  private readonly activeByAgent = new Map<string, PendingTurn>();
  private peer: JsonRpcPeer | null = null;
  private peerChild: ChildProcessWithoutNullStreams | null = null;
  private connectPromise: Promise<void> | null = null;
  private started = false;
  private stopped = false;
  private authenticated = false;
  private accountType?: string;
  private cliVersion?: string;
  private lastError?: string;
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

  constructor(options: CodexAppServerBackendOptions) {
    if (!options?.serviceId) {
      throw new Error('CodexAppServerBackend requires serviceId');
    }
    if (!options?.dataDir && !options?.sessionStore) {
      throw new Error('CodexAppServerBackend requires dataDir or sessionStore');
    }
    this.serviceId = options.serviceId;
    this.model = options.model;
    this.approvalPolicy = options.approvalPolicy ?? 'never';
    this.sandbox = options.sandbox ?? 'workspace-write';
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.turnTimeoutMs = options.turnTimeoutMs ?? 30 * 60_000;
    this.clientVersion = options.clientVersion ?? '1.0.0';
    this.log = options.logger ?? createNoopModuleLogger();
    this.supervisor =
      options.supervisor ??
      new ProviderProcessSupervisor({
        serviceId: this.serviceId,
        command: options.command ?? 'codex',
        args: options.args ?? ['app-server', '--listen', 'stdio://'],
        logger: this.log,
      });
    this.sessionStore =
      options.sessionStore ?? new CliSessionStore({ dataDir: options.dataDir, logger: this.log });
    this.toolDispatcher = options.toolDispatcher;
    this.supervisor.on('started', (child) => {
      if (this.started && !this.stopped) {
        void this.connect(child).catch((error) => this.recordError(error));
      }
    });
    this.supervisor.on('exit', ({ expected }) => {
      if (!expected) {
        this.handleConnectionLoss(new Error('Codex app-server exited unexpectedly'));
      }
    });
  }

  async start(): Promise<void> {
    if (this.stopped) {
      throw new Error('Codex app-server backend is closed');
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
      activeSessions: this.sessionStore.list({ serviceId: this.serviceId }).length,
      activeTurns: this.activeByAgent.size,
      restartCount: stats.restartCount,
      uptimeMs: stats.uptimeMs,
      authenticated: this.authenticated,
      accountType: this.accountType,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    });
  }

  async openSession(input: OpenSessionInput): Promise<SessionBinding> {
    this.assertService(input.serviceId);
    await this.ensureConnected();
    const existing = this.sessionStore.get(input.agentId, this.serviceId);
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
        await this.sessionStore.remove(input.agentId, this.serviceId);
        return this.createSession(input, existing);
      }
    }
    return this.createSession(input);
  }

  private async createSession(
    input: OpenSessionInput,
    replaced?: SessionBinding
  ): Promise<SessionBinding> {
    const response = (await this.requirePeer().request(
      'thread/start',
      {
        ...((input.model ?? this.model) ? { model: input.model ?? this.model } : {}),
        cwd: path.resolve(input.workspacePath),
        runtimeWorkspaceRoots: [path.resolve(input.workspacePath)],
        approvalPolicy: this.approvalPolicy,
        sandbox: this.sandbox,
        ephemeral: false,
        ...(this.toolDispatcher
          ? { dynamicTools: this.toolDispatcher.getCodexDynamicTools(input.agentId) }
          : {}),
        ...(input.systemPrompt ? { developerInstructions: input.systemPrompt } : {}),
      },
      { timeoutMs: this.requestTimeoutMs }
    )) as RpcRecord;
    const threadId = response?.thread?.id;
    if (typeof threadId !== 'string' || !threadId) {
      throw new JsonRpcError('Codex thread/start did not return a thread id');
    }
    const now = new Date().toISOString();
    return this.sessionStore.upsert({
      agentId: input.agentId,
      serviceId: this.serviceId,
      transport: this.transport,
      providerSessionId: threadId,
      ...(replaced
        ? {
            providerSessionRootId: replaced.providerSessionRootId ?? replaced.providerSessionId,
          }
        : {}),
      workspacePath: input.workspacePath,
      state: 'ready',
      createdAt: now,
      updatedAt: now,
      protocolVersion: 'codex-app-server-v2',
      cliVersion: this.cliVersion,
    });
  }

  async resumeSession(binding: SessionBinding): Promise<SessionBinding> {
    this.assertBinding(binding);
    await this.ensureConnected();
    const response = (await this.requirePeer().request(
      'thread/resume',
      this.buildResumeParams(binding),
      { timeoutMs: this.requestTimeoutMs }
    )) as RpcRecord;
    if (response?.thread?.id !== binding.providerSessionId) {
      throw new JsonRpcError('Codex resumed a different thread than requested');
    }
    return this.sessionStore.upsert({
      ...binding,
      state: 'ready',
      cliVersion: this.cliVersion,
      protocolVersion: 'codex-app-server-v2',
    });
  }

  async runTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
    this.assertService(input.serviceId);
    if (this.activeByAgent.has(input.agentId)) {
      throw new Error(`Agent ${input.agentId} already has an active Codex turn`);
    }
    await this.ensureConnected();
    const binding = this.sessionStore.get(input.agentId, this.serviceId);
    if (!binding) {
      throw new Error(`No Codex session binding for agent ${input.agentId}`);
    }

    let pending!: PendingTurn;
    const completed = new Promise<AgentTurnResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.rejectTurn(pending, new Error(`Codex turn timed out after ${this.turnTimeoutMs}ms`));
      }, this.turnTimeoutMs);
      timer.unref?.();
      pending = {
        agentId: input.agentId,
        threadId: binding.providerSessionId,
        content: '',
        settled: false,
        resolve,
        reject,
        timer,
      };
    });
    this.pendingByThread.set(binding.providerSessionId, pending);
    this.activeByAgent.set(input.agentId, pending);
    await this.sessionStore.updateState(input.agentId, this.serviceId, 'running');

    try {
      const response = (await this.requirePeer().request(
        'turn/start',
        {
          threadId: binding.providerSessionId,
          input: input.input.map(toCodexInput),
          ...(input.taskId ? { clientUserMessageId: input.taskId } : {}),
        },
        { timeoutMs: this.requestTimeoutMs }
      )) as RpcRecord;
      const turnId = response?.turn?.id;
      if (typeof turnId !== 'string' || !turnId) {
        throw new JsonRpcError('Codex turn/start did not return a turn id');
      }
      pending.turnId = turnId;
      await this.sessionStore.updateState(input.agentId, this.serviceId, 'running', {
        lastTurnId: turnId,
      });
      return await completed;
    } catch (error) {
      this.rejectTurn(pending, asError(error));
      await completed.catch(() => undefined);
      await this.sessionStore.updateState(input.agentId, this.serviceId, 'failed');
      throw error;
    }
  }

  async steer(agentId: string, input: AgentInput[]): Promise<void> {
    const pending = this.activeByAgent.get(agentId);
    if (!pending) {
      throw new Error(`Agent ${agentId} has no active Codex turn`);
    }
    await this.ensureConnected();
    if (!pending.turnId) {
      throw new Error(`Agent ${agentId} has no started Codex turn to steer`);
    }
    await this.requirePeer().request(
      'turn/steer',
      {
        threadId: pending.threadId,
        // app-server v2 的 TurnSteerParams 要求 expectedTurnId，用于确认插话
        // 落在当前 turn 上；缺失时请求会被拒绝。
        expectedTurnId: pending.turnId,
        input: input.map(toCodexInput),
      },
      { timeoutMs: this.requestTimeoutMs }
    );
  }

  async interrupt(agentId: string): Promise<boolean> {
    const pending = this.activeByAgent.get(agentId);
    if (!pending?.turnId) {
      return false;
    }
    await this.ensureConnected();
    await this.requirePeer().request(
      'turn/interrupt',
      {
        threadId: pending.threadId,
        turnId: pending.turnId,
      },
      { timeoutMs: this.requestTimeoutMs }
    );
    return true;
  }

  async close(): Promise<void> {
    this.stopped = true;
    this.started = false;
    this.handleConnectionLoss(new Error('Codex app-server backend closed'));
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
    this.peer?.close(new Error('Codex app-server process replaced'));
    this.peerChild = child;
    const peer = new JsonRpcPeer({
      readable: child.stdout,
      writable: child.stdin,
      logger: this.log,
      requestTimeoutMs: this.requestTimeoutMs,
      includeJsonRpcVersion: false,
    });
    this.peer = peer;
    peer.onFrame((frame) => this.emitWireFrame(frame));
    this.registerNotifications(peer);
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
        clientInfo: { name: 'agent-society', title: 'Agent Society', version: this.clientVersion },
        capabilities: { experimentalApi: true, requestAttestation: false },
      },
      { timeoutMs: this.requestTimeoutMs }
    )) as RpcRecord;
    peer.notify('initialized');
    this.cliVersion =
      typeof initialized?.userAgent === 'string' ? initialized.userAgent : undefined;
    const account = (await peer.request(
      'account/read',
      { refreshToken: false },
      {
        timeoutMs: this.requestTimeoutMs,
      }
    )) as RpcRecord;
    this.authenticated = Boolean(account?.account);
    this.accountType = account?.account?.type;
    if (!this.authenticated) {
      throw new Error('Codex CLI is not logged in; run `codex login` before using this service');
    }
    this.lastError = undefined;
    await this.restoreBindings(peer);
  }

  /**
   * thread/resume 参数与 thread/start 保持一致：恢复线程时同样应用当前 service
   * 配置的模型，否则旧线程会沿用创建时的模型，配置变更后无法生效。
   */
  private buildResumeParams(binding: SessionBinding): RpcRecord {
    const workspacePath = path.resolve(binding.workspacePath);
    return {
      threadId: binding.providerSessionId,
      ...(this.model ? { model: this.model } : {}),
      cwd: workspacePath,
      runtimeWorkspaceRoots: [workspacePath],
      approvalPolicy: this.approvalPolicy,
      sandbox: this.sandbox,
      excludeTurns: true,
    };
  }

  private async restoreBindings(peer: JsonRpcPeer): Promise<void> {
    for (const binding of this.sessionStore.list({ serviceId: this.serviceId })) {
      try {
        await this.sessionStore.updateState(binding.agentId, this.serviceId, 'recovering');
        await peer.request('thread/resume', this.buildResumeParams(binding), {
          timeoutMs: this.requestTimeoutMs,
        });
        await this.sessionStore.updateState(binding.agentId, this.serviceId, 'ready', {
          cliVersion: this.cliVersion,
        });
      } catch (error) {
        await this.sessionStore.updateState(binding.agentId, this.serviceId, 'failed');
        void this.log.warn?.('Unable to resume Codex thread', {
          agentId: binding.agentId,
          threadId: binding.providerSessionId,
          error: asError(error).message,
        });
      }
    }
  }

  private registerNotifications(peer: JsonRpcPeer): void {
    peer.onRequest('item/tool/call', async (raw) => {
      const params = raw as RpcRecord;
      const binding = this.sessionStore
        .list({ serviceId: this.serviceId })
        .find((candidate) => candidate.providerSessionId === params.threadId);
      const pending = this.pendingByThread.get(params.threadId);
      if (
        !binding ||
        !this.toolDispatcher ||
        !pending?.turnId ||
        pending.settled ||
        pending.turnId !== params.turnId
      ) {
        return {
          contentItems: [
            {
              type: 'inputText',
              text: 'Society control tools are unavailable for this active turn',
            },
          ],
          success: false,
        };
      }
      try {
        const result = await this.toolDispatcher.execute(
          binding.agentId,
          params.tool,
          params.arguments ?? {}
        );
        return {
          contentItems: [{ type: 'inputText', text: JSON.stringify(result ?? null) }],
          success: true,
        };
      } catch (error) {
        return {
          contentItems: [{ type: 'inputText', text: asError(error).message }],
          success: false,
        };
      }
    });
    peer.onNotification('item/agentMessage/delta', (raw) => {
      const params = raw as RpcRecord;
      const pending = this.pendingByThread.get(params.threadId);
      if (
        pending &&
        (!pending.turnId || pending.turnId === params.turnId) &&
        typeof params.delta === 'string'
      ) {
        pending.content += params.delta;
      }
    });
    peer.onNotification('thread/tokenUsage/updated', (raw) => {
      const params = raw as RpcRecord;
      const pending = this.pendingByThread.get(params.threadId);
      if (pending && (!pending.turnId || pending.turnId === params.turnId)) {
        pending.usage = normalizeUsage(params?.tokenUsage?.last);
      }
    });
    peer.onNotification('turn/completed', async (raw) => {
      const params = raw as RpcRecord;
      const pending = this.pendingByThread.get(params.threadId);
      if (!pending || (pending.turnId && pending.turnId !== params?.turn?.id)) {
        return;
      }
      pending.turnId = params?.turn?.id ?? pending.turnId;
      if (!pending.content) {
        pending.content = finalAgentMessage(params?.turn?.items);
      }
      const status = normalizeTurnStatus(params?.turn?.status);
      try {
        await this.sessionStore.updateState(
          pending.agentId,
          this.serviceId,
          status === 'completed' ? 'ready' : status === 'interrupted' ? 'interrupted' : 'failed',
          pending.turnId ? { lastTurnId: pending.turnId } : {}
        );
      } catch (error) {
        this.rejectTurn(pending, asError(error));
        return;
      }
      this.resolveTurn(pending, {
        agentId: pending.agentId,
        serviceId: this.serviceId,
        providerSessionId: pending.threadId,
        turnId: pending.turnId,
        content: pending.content,
        status,
        usage: pending.usage,
        ...(params?.turn?.error ? { metadata: { error: params.turn.error } } : {}),
      });
    });
    peer.onNotification('error', (raw) => {
      const params = raw as RpcRecord;
      this.recordError(
        new Error(params?.error?.message ?? params?.message ?? 'Codex app-server error')
      );
    });
    peer.on('close', (error) => {
      if (this.peer === peer && !this.stopped) {
        this.handleConnectionLoss(asError(error));
      }
    });
  }

  private resolveTurn(pending: PendingTurn, result: AgentTurnResult): void {
    if (pending.settled) {
      return;
    }
    pending.settled = true;
    clearTimeout(pending.timer);
    this.cleanupTurn(pending);
    pending.resolve(result);
  }

  private rejectTurn(pending: PendingTurn, error: Error): void {
    if (pending.settled) {
      return;
    }
    pending.settled = true;
    clearTimeout(pending.timer);
    this.cleanupTurn(pending);
    pending.reject(error);
  }

  private cleanupTurn(pending: PendingTurn): void {
    if (this.pendingByThread.get(pending.threadId) === pending) {
      this.pendingByThread.delete(pending.threadId);
    }
    if (this.activeByAgent.get(pending.agentId) === pending) {
      this.activeByAgent.delete(pending.agentId);
    }
  }

  private handleConnectionLoss(error: Error): void {
    this.recordError(error);
    this.authenticated = false;
    this.peer = null;
    this.peerChild = null;
    this.connectPromise = null;
    for (const pending of [...this.activeByAgent.values()]) {
      this.rejectTurn(pending, error);
      void this.sessionStore.updateState(pending.agentId, this.serviceId, 'recovering');
    }
  }

  private requirePeer(): JsonRpcPeer {
    if (!this.peer) {
      throw new Error('Codex app-server is not connected');
    }
    return this.peer;
  }

  private assertService(serviceId: string): void {
    if (serviceId !== this.serviceId) {
      throw new Error(`Expected service ${this.serviceId}, received ${serviceId}`);
    }
  }

  private assertBinding(binding: SessionBinding): void {
    this.assertService(binding.serviceId);
    if (binding.transport !== this.transport) {
      throw new Error('Session binding is not a Codex app-server binding');
    }
  }

  private recordError(error: unknown): void {
    this.lastError = asError(error).message;
  }
}

function toCodexInput(input: AgentInput): RpcRecord {
  if (input.type === 'text') {
    return { type: 'text', text: input.text ?? '', text_elements: [] };
  }
  if (input.type === 'image' && input.path) {
    return { type: 'localImage', path: path.resolve(input.path) };
  }
  if (input.type === 'file' && input.path) {
    return { type: 'mention', name: path.basename(input.path), path: path.resolve(input.path) };
  }
  throw new Error(`Unsupported Codex input: ${input.type}`);
}

function normalizeUsage(raw: RpcRecord | undefined): AgentTurnUsage | undefined {
  if (!raw) {
    return undefined;
  }
  return {
    inputTokens: raw.inputTokens,
    cachedInputTokens: raw.cachedInputTokens,
    outputTokens: raw.outputTokens,
    reasoningOutputTokens: raw.reasoningOutputTokens,
    totalTokens: raw.totalTokens,
  };
}

function normalizeTurnStatus(status: unknown): AgentTurnResult['status'] {
  if (status === 'completed' || status === 'interrupted' || status === 'failed') {
    return status;
  }
  return 'failed';
}

function finalAgentMessage(items: unknown): string {
  if (!Array.isArray(items)) {
    return '';
  }
  const messages = items.filter(
    (item) => item?.type === 'agentMessage' && typeof item.text === 'string'
  );
  return messages.length ? messages[messages.length - 1].text : '';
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
