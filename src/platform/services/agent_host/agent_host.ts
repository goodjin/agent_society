/**
 * Agent 宿主（hostd 的对应物）
 *
 * 核心模型：一个后端一个进程，会话是槽位。
 * 会话数量增长不带来进程增长；槽位持有记录、序号空间（账本）、状态机、
 * 待回复的请求表和提示队列。
 *
 * 会话开始分三段，各有独立进度与超时：
 *   准备 Agent 连接 → 初始化 Agent 连接 → 创建原生会话。
 * 握手只做一次，不是每个会话做一次。
 *
 * 宿主持有的是事实：会话记录、每会话的帧账本、Agent 连接、帧归属。
 * 用户说的话不进账本——那由上层作为对话投影保存，账本只有 Agent 侧的视图。
 */

import path from 'node:path';
import { serializeErrorDetails } from '../../utils/error_details.js';
import {
  isSessionNotFoundError,
  type AgentConnection,
  type NewSessionInput,
  type PromptInput,
} from './agent_connection.js';
import { FrameRouter } from './frame_router.js';
import { makeFrame, type AgentFrame } from './frames.js';
import { SessionLedger } from './session_ledger.js';
import { SessionRegistry, type RecoveryReport, type SessionRecord } from './session_registry.js';
import {
  SessionSlot,
  type PromptJob,
  type PromptRoundResult,
  type RecoveryOutcome,
} from './session_slot.js';
import { downgradeOnStartup } from './channel_state.js';

export interface HostTimeouts {
  /** 准备 Agent 连接（进程拉起）。 */
  prepareMs: number;
  /** 初始化 Agent 连接（握手）。 */
  initializeMs: number;
  /** 创建原生会话。 */
  createMs: number;
}

const DEFAULT_TIMEOUTS: HostTimeouts = {
  prepareMs: 30_000,
  initializeMs: 30_000,
  createMs: 60_000,
};

export interface AgentHostOptions {
  transport: string;
  connection: AgentConnection;
  dataDir: string;
  registry?: SessionRegistry;
  logger?: any;
  coalesceMs?: number;
  timeouts?: Partial<HostTimeouts>;
  silenceMs?: number;
  /** Agent 发来的请求（权限、用户输入）转给上层；返回值就是答复。 */
  onAgentRequest?: (
    _slot: SessionSlot,
    _request: { requestId: number; method: string; kind: string; params: unknown }
  ) => unknown | Promise<unknown>;
}

export interface CreateSessionInput {
  agentId: string;
  serviceId: string;
  workspacePath: string;
  sessionId?: string;
  systemPrompt?: string;
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface OpenSessionResult {
  slot: SessionSlot;
  sessionId: string;
  recovery: RecoveryReport;
}

export class AgentHost {
  readonly transport: string;
  private readonly connection: AgentConnection;
  private readonly dataDir: string;
  private readonly registry: SessionRegistry;
  private readonly router = new FrameRouter();
  private readonly slots = new Map<string, SessionSlot>();
  private readonly ledgers = new Map<string, SessionLedger>();
  private readonly log: any;
  private readonly coalesceMs?: number;
  private readonly timeouts: HostTimeouts;
  private readonly silenceMs?: number;
  private readonly onAgentRequest?: AgentHostOptions['onAgentRequest'];

  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private startedAt: number | null = null;
  private lastError: string | null = null;
  private detachFrame: (() => void) | null = null;
  private promptSequence = 0;
  private closing = false;

  constructor(options: AgentHostOptions) {
    if (!options?.connection) {
      throw new Error('AgentHost requires connection');
    }
    this.transport = options.transport;
    this.connection = options.connection;
    this.dataDir = path.resolve(options.dataDir);
    this.registry
      = options.registry ?? new SessionRegistry({ dataDir: this.dataDir, logger: options.logger });
    this.log = options.logger;
    this.coalesceMs = options.coalesceMs;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...options.timeouts };
    this.silenceMs = options.silenceMs;
    this.onAgentRequest = options.onAgentRequest;
  }

  // ── 生命周期 ────────────────────────────────────────────────────────

  /**
   * 宿主起来时先降级：持久化的状态是缓存，不是事实。
   * 刚启动时不可能存在任何活通道，所有自称“已开”的会话一律降级为断开，
   * 强制走一次真实的挂接。
   */
  async start(): Promise<void> {
    await this.registry.load();
    let downgraded = 0;
    for (const record of this.registry.list()) {
      const persisted = record.channel;
      if (persisted && downgradeOnStartup(persisted) !== persisted) {
        await this.registry.upsert({ ...record, channel: 'disconnected' });
        downgraded += 1;
      }
    }
    if (downgraded > 0) {
      void this.log?.info?.('启动降级：缓存的通道状态不是事实', {
        transport: this.transport,
        downgraded,
      });
    }
    this.detachFrame?.();
    this.detachFrame = this.connection.onFrame((frame) => this.handleFrame(frame));
    this.startedAt = Date.now();
  }

  /** 三段之一、二：准备 Agent 进程并初始化（握手只做一次）。 */
  ensureConnection(): Promise<void> {
    if (this.initialized && this.connection.isReady()) {
      return Promise.resolve();
    }
    if (this.initPromise !== null) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      await withTimeout(
        this.connection.start(),
        this.timeouts.prepareMs + this.timeouts.initializeMs,
        'agent_connection_start'
      );
      this.initialized = true;
    })().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  async close(): Promise<void> {
    this.closing = true;
    this.detachFrame?.();
    this.detachFrame = null;
    for (const slot of [...this.slots.values()]) {
      await slot.release('host_closed');
      this.router.unregister(slot.sessionId);
    }
    this.slots.clear();
    await this.connection.close().catch(() => undefined);
  }

  // ── 控制方法 ────────────────────────────────────────────────────────

  /** 建立：登记一个会话（进清单），不建连接、不建绑定。 */
  registerSession(input: CreateSessionInput): Promise<SessionRecord> {
    const sessionId = input.sessionId ?? defaultSessionId(input.agentId, input.serviceId);
    const existing = this.registry.get(sessionId);
    return this.registry.upsert({
      sessionId,
      agentId: input.agentId,
      serviceId: input.serviceId,
      transport: this.transport,
      providerSessionId: existing?.providerSessionId ?? null,
      workspacePath: path.resolve(input.workspacePath),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastSeq: existing?.lastSeq ?? 0,
      released: false,
      channel: 'disconnected',
    });
  }

  /**
   * 打开一个会话：有记录走恢复三态，没有记录视作新会话。
   *
   * 三种结果明确区分并上报：
   * - resume：进程仍在，槽位可用，直接接上（接着来的）；
   * - rebuild：进程已退出或 Agent 不认了，从磁盘记录恢复绑定（重建的）；
   * - none：磁盘上也没有该会话，视作新会话（没有）。
   *
   * 恢复失败显式报错（recovery.error 非空），不会静默改成一个新会话——
   * 除非调用方提供上下文摘要走 adoptSession（采纳）。
   */
  async openSession(input: CreateSessionInput): Promise<OpenSessionResult> {
    const sessionId = input.sessionId ?? defaultSessionId(input.agentId, input.serviceId);
    const preExisting = Boolean(this.registry.get(sessionId));
    const record = await this.registerSession({ ...input, sessionId });
    const slot = await this.ensureSlot(record, input, preExisting);
    try {
      const outcome = await slot.ensureBound();
      await this.persistChannel(slot);
      return {
        slot,
        sessionId,
        recovery: {
          outcome,
          sessionId,
          providerSessionId: slot.getProviderSessionId(),
          error: null,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastError = message;
      return {
        slot,
        sessionId,
        recovery: {
          outcome: (slot.getLastRecovery() ?? 'rebuild'),
          sessionId,
          providerSessionId: slot.getProviderSessionId(),
          error: message,
          errorDetails: serializeErrorDetails(error, {
            stage: (slot.view().lastErrorDetails as any)?.context?.stage ?? slot.getPhase(), sessionId, agentId: slot.agentId,
            serviceId: slot.serviceId, transport: this.transport,
            providerSessionId: slot.getProviderSessionId(), workspacePath: slot.workspacePath,
          }),
        },
      };
    }
  }

  /** 开始：三段式真正创建一个会话（准备连接 → 初始化连接 → 创建原生会话）。 */
  async startSession(input: CreateSessionInput): Promise<SessionSlot> {
    const sessionId = input.sessionId ?? defaultSessionId(input.agentId, input.serviceId);
    const existingSlot = this.slots.get(sessionId);
    if (existingSlot && !existingSlot.isReleased() && existingSlot.isBound()) {
      return existingSlot;
    }
    const record = await this.registerSession({ ...input, sessionId });
    const slot = await this.ensureSlot(record, input);
    try {
      await this.createNativeSession(slot, input, { fresh: true });
    } catch (error) {
      slot.recordFailure(error);
      throw error;
    }
    slot.setPhase('idle');
    return slot;
  }

  /** 挂接：打开一个已存在的会话并把恢复结果报上去。 */
  async attachSession(sessionId: string): Promise<RecoveryReport> {
    const result = await this.openSession({
      sessionId,
      agentId: this.registry.get(sessionId)?.agentId ?? sessionId,
      serviceId: this.registry.get(sessionId)?.serviceId ?? this.connection.serviceId,
      workspacePath: this.registry.get(sessionId)?.workspacePath ?? this.dataDir,
    });
    return result.recovery;
  }

  /** 提示：受理前确认绑定，未绑定先恢复（自愈）。同一会话串行。 */
  prompt(
    sessionId: string,
    job: Omit<PromptJob, 'promptId'> & { promptId?: string }
  ): Promise<PromptRoundResult> {
    let slot: SessionSlot;
    try {
      slot = this.requireSlot(sessionId);
    } catch (error) {
      // 返回 Promise 的方法只拒绝，不同步抛。
      return Promise.reject(error);
    }
    const promptId = job.promptId ?? `${sessionId}-${++this.promptSequence}-${Date.now()}`;
    return slot.prompt({ ...job, promptId } as PromptJob);
  }

  /** 插话：进入正在进行的一轮。 */
  async steer(sessionId: string, job: Omit<PromptJob, 'promptId'>): Promise<void> {
    const slot = this.requireSlot(sessionId);
    await slot.steer({ ...job, promptId: `steer-${Date.now()}` } as PromptJob);
  }

  /** 取消当前轮。 */
  cancel(sessionId: string): Promise<boolean> {
    const slot = this.slots.get(sessionId);
    if (!slot) {
      return Promise.resolve(false);
    }
    return slot.interrupt();
  }

  /** 重启：解绑后重建绑定，账本保留。 */
  restartSession(sessionId: string): Promise<RecoveryReport> {
    let slot: SessionSlot;
    try {
      slot = this.requireSlot(sessionId);
    } catch (error) {
      return Promise.reject(error);
    }
    slot.unbind('restart');
    return this.attachSession(sessionId);
  }

  /**
   * 采纳：调用方提供了一份上下文摘要时，允许接管成一个新绑定。
   * 这是“恢复失败后新建”的唯一通道，摘要会留痕在账本里。
   */
  async adoptSession(
    sessionId: string,
    input: { contextSummary: string } & Partial<NewSessionInput>
  ): Promise<SessionSlot> {
    if (!input?.contextSummary || typeof input.contextSummary !== 'string') {
      throw new Error('session_adopt_requires_context_summary');
    }
    const slot = this.requireSlot(sessionId);
    await this.ensureConnection();
    const opened = await this.createNativeSession(
      slot,
      {
        agentId: slot.agentId,
        serviceId: slot.serviceId,
        workspacePath: input.workspacePath ?? slot.workspacePath,
        ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
        ...(input.model ? { model: input.model } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
      { adopted: true }
    );
    slot.recordOutbound({
      kind: 'notification',
      method: 'session/adopted',
      params: {
        contextSummary: input.contextSummary,
        providerSessionId: opened.providerSessionId,
      },
      sessionId: opened.providerSessionId,
    });
    return slot;
  }

  /**
   * 释放：进程里的槽位消失，磁盘账本保留。
   * 释放是显式方法，也可由空闲策略触发。
   */
  async release(sessionId: string, reason = 'released'): Promise<void> {
    const slot = this.slots.get(sessionId);
    if (!slot) {
      return;
    }
    this.router.unregister(sessionId);
    await slot.release(reason);
    this.slots.delete(sessionId);
    const record = this.registry.get(sessionId);
    if (record) {
      await this.registry.upsert({ ...record, released: true, channel: 'disconnected' });
    }
    void this.log?.info?.('会话槽位已释放，账本保留', { sessionId, reason });
  }

  /** 空闲回收：无请求且无人跟随时可释放。 */
  isIdleReleasable(sessionId: string, idleMs: number): boolean {
    const slot = this.slots.get(sessionId);
    if (!slot || slot.isReleased()) {
      return false;
    }
    const view = slot.view() as { queuedPrompts: number; pendingRequests: unknown[]; phase: string };
    return (
      view.queuedPrompts === 0
      && view.pendingRequests.length === 0
      && view.phase === 'idle'
      && Date.now() - slot.lastActivityAt >= idleMs
    );
  }

  /** 权限应答：答复 Agent 发来的请求。 */
  async answerRequest(sessionId: string, requestId: number, response: unknown): Promise<boolean> {
    const slot = this.requireSlot(sessionId);
    const answered = slot.answerRequest(requestId, response);
    await this.connection.answerRequest?.(requestId, response);
    return answered;
  }

  /** 事件的增量拉取：游标式（带游标，无长轮询等待），由轮询方承担节奏。 */
  pullEvents(sessionId: string, cursor = 0, limit = 200): {
    entries: unknown[];
    cursor: number;
    gapStart: number | null;
    baselineSeq: number;
    lastSeq: number;
  } {
    const ledger = this.ledgers.get(sessionId);
    if (!ledger) {
      return { entries: [], cursor, gapStart: null, baselineSeq: 0, lastSeq: 0 };
    }
    return ledger.pull(cursor, limit) as unknown as {
      entries: unknown[];
      cursor: number;
      gapStart: number | null;
      baselineSeq: number;
      lastSeq: number;
    };
  }

  /** 状态查询：给界面与诊断用。 */
  state(sessionId: string): Record<string, unknown> | null {
    const slot = this.slots.get(sessionId);
    return slot ? slot.view() : null;
  }

  listSessions(): SessionRecord[] {
    return this.registry.list();
  }

  status(): Record<string, unknown> {
    return {
      transport: this.transport,
      serviceId: this.connection.serviceId,
      initialized: this.initialized,
      ready: this.connection.isReady(),
      processAlive: this.connection.isProcessAlive(),
      startedAt: this.startedAt ? new Date(this.startedAt).toISOString() : null,
      slots: this.slots.size,
      lastError: this.lastError,
      router: this.router.diagnostics,
      closing: this.closing,
    };
  }

  // ── 槽位与绑定 ──────────────────────────────────────────────────────

  private async ensureSlot(
    record: SessionRecord,
    input?: Partial<CreateSessionInput>,
    preExisting = false
  ): Promise<SessionSlot> {
    const existing = this.slots.get(record.sessionId);
    if (existing && !existing.isReleased()) {
      return existing;
    }
    const ledger = await this.ensureLedger(record.sessionId);
    const ledgerHasHistory = ledger.snapshot().lastSeq > 0 || ledger.snapshot().maxSeq > 0;
    const slot = new SessionSlot({
      sessionId: record.sessionId,
      agentId: record.agentId,
      serviceId: record.serviceId,
      workspacePath: input?.workspacePath
        ? path.resolve(input.workspacePath)
        : record.workspacePath,
      ledger,
      logger: this.log,
      silenceMs: this.silenceMs,
      hooks: {
        ensureBound: (target) => this.restoreBinding(target, input),
        sendPrompt: (target, job) => this.sendPrompt(target, job),
        sendSteer: (target, job) => this.sendSteer(target, job),
        sendCancel: (target) => this.connection.cancel(target.agentId),
        forwardRequest: (target, request) => {
          void Promise.resolve(this.onAgentRequest?.(target, request))
            .then((response) => {
              if (response !== undefined) {
                void this.answerRequest(target.sessionId, request.requestId, response);
              }
            })
            .catch((error) => {
              void this.log?.warn?.('Agent 请求转交失败', {
                sessionId: target.sessionId,
                method: request.method,
                error: error instanceof Error ? error.message : String(error),
              });
            });
        },
      },
    });
    if (record.providerSessionId) {
      // 记录里的原生会话号只是一个念头；真正绑定要在挂接时确认。
      slot.setProviderSessionHint(record.providerSessionId);
    }
    if (preExisting || ledgerHasHistory) {
      slot.markKnownToDisk(true);
    }
    this.slots.set(record.sessionId, slot);
    this.router.register({
      sessionId: record.sessionId,
      isBoundTo: (providerSessionId) => slot.getProviderSessionId() === providerSessionId,
      acceptsFrame: () => !slot.isReleased(),
    });
    return slot;
  }

  private async ensureLedger(sessionId: string): Promise<SessionLedger> {
    const existing = this.ledgers.get(sessionId);
    if (existing) {
      return existing;
    }
    const ledger = new SessionLedger({
      sessionId,
      dir: path.join(this.dataDir, 'agent_host', 'sessions', safeName(sessionId)),
      coalesceMs: this.coalesceMs,
      logger: this.log,
    });
    await ledger.load();
    this.ledgers.set(sessionId, ledger);
    return ledger;
  }

  private requireSlot(sessionId: string): SessionSlot {
    const slot = this.slots.get(sessionId);
    if (!slot || slot.isReleased()) {
      throw new Error(`session_not_open: ${sessionId}`);
    }
    return slot;
  }

  /**
   * 恢复绑定（提示受理之前的自愈路径）。三种结果明确区分：
   * - 接着来的（resume）：进程仍在，槽位可用，直接接上；
   * - 重建的（rebuild）：进程已退出，从磁盘记录恢复绑定；
   * - 没有（none）：磁盘上也没有该会话，视作新会话。
   * 失败显式抛错，绝不静默改成一个新会话。
   */
  private async restoreBinding(
    slot: SessionSlot,
    input?: Partial<CreateSessionInput>
  ): Promise<RecoveryOutcome> {
    const record = this.registry.get(slot.sessionId);
    const providerSessionId = slot.getProviderSessionId() ?? record?.providerSessionId ?? null;

    if (providerSessionId) {
      const processWasAlive = this.connection.isProcessAlive();
      if (!processWasAlive) {
        await this.ensureConnection();
      }
      try {
        await this.connection.resumeSession({
          agentId: slot.agentId,
          providerSessionId,
          workspacePath: slot.workspacePath,
        });
        slot.bind(providerSessionId);
        await this.persistChannel(slot);
        // 进程仍在才算“接着来的”；进程退出后从磁盘记录恢复绑定是“重建的”。
        return processWasAlive ? 'resume' : 'rebuild';
      } catch (error) {
        if (!isSessionNotFoundError(error)) {
          this.lastError = error instanceof Error ? error.message : String(error);
          throw new Error(
            `session_restore_failed: 会话 ${slot.sessionId} 挂接失败：${this.lastError}`,
            { cause: error }
          );
        }
        // Agent 确实不认这个会话了：从磁盘记录重建绑定。
        slot.unbind('gone');
      }
      await this.createNativeSession(slot, input, { rebuilt: true });
      return 'rebuild';
    }

    if (slot.isKnownToDisk()) {
      // 磁盘上有记录或账本，但从没有过原生会话号：从磁盘记录恢复绑定。
      await this.createNativeSession(slot, input, { rebuilt: true });
      return 'rebuild';
    }

    // 磁盘上也没有该会话：视作新会话（显式上报的“没有”）。
    await this.createNativeSession(slot, input, { fresh: true });
    return 'none';
  }

  /** 会话开始的第三段：创建原生会话（前两段是准备与初始化连接）。 */
  private async createNativeSession(
    slot: SessionSlot,
    input: Partial<CreateSessionInput>,
    mode: { fresh?: boolean; rebuilt?: boolean; adopted?: boolean }
  ): Promise<{ providerSessionId: string }> {
    slot.setPhase('preparing');
    await withTimeout(this.ensureConnection(), this.timeouts.prepareMs, 'agent_connection_prepare');
    slot.setPhase('initializing');
    await withTimeout(Promise.resolve(), this.timeouts.initializeMs, 'agent_connection_initialize');
    slot.setPhase('creating');
    const opened = await withTimeout(
      this.connection.newSession({
        agentId: slot.agentId,
        serviceId: slot.serviceId,
        workspacePath: input.workspacePath ? path.resolve(input.workspacePath) : slot.workspacePath,
        ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
        ...(input.model ? { model: input.model } : {}),
        metadata: {
          ...(input.metadata ?? {}),
          ...(mode.rebuilt ? { rebuiltFrom: slot.sessionId } : {}),
          ...(mode.adopted ? { adoptedFrom: slot.sessionId } : {}),
          ...(mode.fresh ? { freshSession: true } : {}),
        },
      }),
      this.timeouts.createMs,
      'agent_session_create'
    );
    slot.bind(opened.providerSessionId);
    slot.setPhase('idle');
    const record = this.registry.get(slot.sessionId);
    if (record) {
      await this.registry.upsert({ ...record, providerSessionId: opened.providerSessionId });
    }
    await this.persistChannel(slot);
    return { providerSessionId: opened.providerSessionId };
  }

  private async sendPrompt(slot: SessionSlot, job: PromptJob): Promise<void> {
    const providerSessionId = slot.getProviderSessionId();
    if (!providerSessionId) {
      // 提示是唯一一条绝不能发给未绑定会话的帧。
      throw new Error(`session_unbound: 会话 ${slot.sessionId} 未绑定，提示已拒发`);
    }
    await this.ensureConnection();
    const input: PromptInput = {
      agentId: slot.agentId,
      providerSessionId,
      input: job.input,
      taskId: job.taskId ?? null,
      metadata: job.metadata,
    };
    try {
      const reply = await this.connection.prompt(input);
      slot.finishRound({
        promptId: job.promptId,
        status: reply.status,
        content: reply.content ?? '',
        usage: reply.usage,
        turnId: reply.turnId,
        error: reply.error,
        errorDetails: reply.errorDetails,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isSessionNotFoundError(error)) {
        slot.unbind('gone');
      } else {
        slot.applyChannel('no_answer');
      }
      slot.finishRound({
        promptId: job.promptId,
        status: 'failed',
        content: '',
        error: message,
        errorDetails: serializeErrorDetails(error, {
          stage: 'prompt', sessionId: slot.sessionId, providerSessionId,
          serviceId: slot.serviceId, transport: this.transport,
        }),
      });
    }
    await this.persistChannel(slot);
  }

  private async sendSteer(slot: SessionSlot, job: PromptJob): Promise<void> {
    const providerSessionId = slot.getProviderSessionId();
    if (!providerSessionId) {
      throw new Error(`session_unbound: 会话 ${slot.sessionId} 未绑定，插话已拒发`);
    }
    await this.connection.steer({
      agentId: slot.agentId,
      providerSessionId,
      input: job.input,
      taskId: job.taskId ?? null,
      metadata: job.metadata,
    });
  }

  // ── 帧归属 ──────────────────────────────────────────────────────────

  /** 一帧进入宿主：分类 → 归属 → 槽位入账本。 */
  handleFrame(raw: AgentFrame): void {
    const classifier = this.connection.classifier;
    const sessionId = raw.sessionId ?? classifier.sessionIdOf(raw);
    const frame = makeFrame({
      direction: raw.direction,
      kind: raw.kind,
      method: raw.method,
      params: raw.params,
      requestId: raw.requestId,
      sessionId,
      handshake: raw.handshake ?? classifier.isHandshake?.(raw) ?? false,
      textChunk: raw.textChunk ?? classifier.isTextChunk?.(raw) ?? false,
      at: raw.at,
    });
    const routed = this.router.route(frame);
    if (routed.kind === 'handshake' || routed.kind === 'dropped') {
      if (routed.kind === 'dropped') {
        void this.log?.debug?.('帧不属于本机任何会话，已丢弃', {
          transport: this.transport,
          method: frame.method,
          sessionId: frame.sessionId,
        });
      }
      return;
    }
    for (const owner of routed.owners) {
      const slot = this.slots.get(owner.sessionId);
      if (slot && !slot.isReleased()) {
        slot.acceptFrame({ ...frame, sessionId: frame.sessionId ?? slot.sessionId });
      }
    }
    // 出向请求记一笔等待：这个请求号的回复归这个槽位（帧归属第 1 条）。
    if (
      frame.direction === 'out'
      && frame.kind === 'request'
      && frame.requestId !== undefined
      && frame.sessionId
    ) {
      const owners = this.router.ownersOfProviderSession(frame.sessionId);
      if (owners.length > 0) {
        this.router.expectReply(frame.requestId, owners[0].sessionId);
      }
    }
  }

  private async persistChannel(slot: SessionSlot): Promise<void> {
    const record = this.registry.get(slot.sessionId);
    if (!record) {
      return;
    }
    await this.registry.upsert({ ...record, channel: slot.getChannelState() });
  }
}

function defaultSessionId(agentId: string, serviceId: string): string {
  return `${serviceId}::${agentId}`;
}

function safeName(sessionId: string): string {
  return sessionId.replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error(`${label}_timeout: 超过 ${ms} 毫秒`), {
            code: 'host_timeout', operation: label, timeoutMs: ms,
          }));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
