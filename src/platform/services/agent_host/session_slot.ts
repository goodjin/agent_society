/**
 * 会话槽位（slot）
 *
 * 一个后端只启动一个进程，该后端的所有会话是这个进程里的若干个槽位。
 * 槽位是一个对象，持有自己的记录、序号空间（账本）、状态机、
 * 待回复的请求表和提示队列。
 *
 * 会话的槽位与 Agent 进程是两件事：
 * - 槽位存在、进程存在、已绑定 → 可以直接对话；
 * - 槽位存在、进程存在、未绑定 → 先恢复绑定；
 * - 槽位存在、进程已退出 → 磁盘记录在，恢复即可。
 *
 * 约束：提示是唯一一条绝不能发给未绑定会话的帧。提示在受理之前先确认绑定，
 * 未绑定则先完成恢复（自愈路径，不是失败路径）。
 */

import {
  applyChannelEvent,
  type ChannelEvent,
  type ChannelState,
} from './channel_state.js';
import { makeFrame, type AgentFrame, type FrameInput } from './frames.js';
import { serializeErrorDetails } from '../../utils/error_details.js';
import type { SessionLedger } from './session_ledger.js';

export type SlotPhase =
  | 'idle'
  | 'preparing'
  | 'initializing'
  | 'creating'
  | 'prompting'
  | 'awaiting_reply'
  | 'recovering'
  | 'released';

type PromptResolver = (_result: PromptRoundResult) => void;

/** 打开一个已存在的会话有三种结果，系统明确区分并上报。 */
export type RecoveryOutcome = 'resume' | 'rebuild' | 'none';

export const RECOVERY_OUTCOMES: readonly RecoveryOutcome[] = ['resume', 'rebuild', 'none'];

export type PendingRequestKind = 'permission' | 'input' | 'other';

export interface PendingRequest {
  requestId: number;
  method: string;
  kind: PendingRequestKind;
  params: unknown;
  at: number;
}

export interface PromptJob {
  promptId: string;
  input: unknown;
  taskId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface PromptRoundResult {
  promptId: string;
  status: 'completed' | 'interrupted' | 'failed';
  content: string;
  recovery?: RecoveryOutcome;
  error?: string;
  errorDetails?: Record<string, unknown>;
  usage?: unknown;
  turnId?: string;
}

export interface SlotHooks {
  /** 确认（必要时恢复）绑定。返回恢复结果：接着来的 / 重建的 / 没有。 */
  ensureBound: (_slot: SessionSlot) => Promise<RecoveryOutcome>;
  /** 把提示帧发给 Agent（必须在绑定确认之后调用）。 */
  sendPrompt: (_slot: SessionSlot, _job: PromptJob) => Promise<void>;
  /** 插话。 */
  sendSteer?: (_slot: SessionSlot, _job: PromptJob) => Promise<void>;
  /** 打断当前轮。 */
  sendCancel?: (_slot: SessionSlot) => Promise<boolean>;
  /** 把 Agent 发来的请求转给用户（权限、用户输入），等答复。 */
  forwardRequest?: (_slot: SessionSlot, _request: PendingRequest) => void;
}

export interface SlotDeps {
  sessionId: string;
  agentId: string;
  serviceId: string;
  workspacePath: string;
  ledger: SessionLedger;
  hooks: SlotHooks;
  logger?: any;
  /** 多少毫秒没有回复算“宿主没回答”（默认 5 分钟）。 */
  silenceMs?: number;
}

interface ActiveRound {
  promptId: string;
  content: string;
  usage?: unknown;
  turnId?: string;
  resolve: (_result: PromptRoundResult) => void;
  timer?: ReturnType<typeof setTimeout>;
  suspended: boolean;
}

export class SessionSlot {
  readonly sessionId: string;
  readonly agentId: string;
  readonly serviceId: string;
  readonly workspacePath: string;
  readonly ledger: SessionLedger;
  private readonly hooks: SlotHooks;
  private readonly log: any;
  private readonly silenceMs: number;

  /** 原生会话号：只是“Agent 确实知道这个会话”的一个念头，绑定才是事实。 */
  private providerSessionId: string | null = null;
  private bound = false;
  private channel: ChannelState = 'disconnected';
  private phase: SlotPhase = 'idle';
  private lastRecovery: RecoveryOutcome | null = null;
  private lastOutcome: PromptRoundResult['status'] | null = null;
  private lastError: string | null = null;
  private lastErrorDetails: Record<string, unknown> | null = null;
  private roundSequence = 0;
  private released = false;
  private lastActivity = Date.now();
  /** 磁盘上认这个会话（有记录或有账本）：恢复三态里区分“重建的”与“没有”。 */
  private knownToDisk = false;

  /** 提示队列：同一会话的提示串行。队列在会话对象内，不在进程内。 */
  private readonly promptQueue: PromptJob[] = [];
  private readonly promptResolvers = new Map<string, PromptResolver>();

  private activeRound: ActiveRound | null = null;

  /** 待回复的请求表：Agent 发来的请求（要权限、要用户输入）。 */
  private readonly pendingRequests = new Map<number, PendingRequest>();

  private firstChunkTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: SlotDeps) {
    if (!deps?.sessionId) {
      throw new Error('SessionSlot requires sessionId');
    }
    this.sessionId = deps.sessionId;
    this.agentId = deps.agentId;
    this.serviceId = deps.serviceId;
    this.workspacePath = deps.workspacePath;
    this.ledger = deps.ledger;
    this.hooks = deps.hooks;
    this.log = deps.logger;
    this.silenceMs = deps.silenceMs ?? 5 * 60 * 1000;
  }

  // ── 绑定 ────────────────────────────────────────────────────────────

  isBound(): boolean {
    return this.bound;
  }

  getChannelState(): ChannelState {
    return this.channel;
  }

  getPhase(): SlotPhase {
    return this.phase;
  }

  getProviderSessionId(): string | null {
    return this.providerSessionId;
  }

  getLastRecovery(): RecoveryOutcome | null {
    return this.lastRecovery;
  }

  /** 绑定成功：原生会话号 + 一次真实挂接。绑定变化在账本里留一笔。 */
  bind(providerSessionId: string): void {
    this.providerSessionId = providerSessionId;
    this.bound = true;
    this.touch();
    this.applyChannel('round_trip_ok');
    this.ledger.append(
      makeFrame({
        direction: 'out',
        kind: 'notification',
        method: 'session/bound',
        params: { providerSessionId },
        sessionId: providerSessionId,
      })
    );
  }

  /**
   * 记录里带过来的原生会话号：只是一个念头，不是绑定。
   * 通道保持断开，直到一次真实的挂接成功。
   */
  setProviderSessionHint(providerSessionId: string): void {
    this.providerSessionId = providerSessionId;
    this.bound = false;
    this.knownToDisk = true;
  }

  /** 磁盘上是否认得这个会话（记录或账本）。 */
  markKnownToDisk(value = true): void {
    this.knownToDisk = value;
  }

  isKnownToDisk(): boolean {
    return this.knownToDisk;
  }

  /** 最近一次活动时间（帧、提示、绑定都算）。 */
  get lastActivityAt(): number {
    return this.lastActivity;
  }

  private touch(): void {
    this.lastActivity = Date.now();
  }

  /** 明确的“没有这个会话”：绑定失效，通道断开。 */
  unbind(reason = 'detached'): void {
    this.bound = false;
    if (reason === 'gone') {
      this.applyChannel('proven_gone');
    }
    void this.log?.info?.('会话解除绑定', { sessionId: this.sessionId, reason });
  }

  applyChannel(event: ChannelEvent): void {
    this.channel = applyChannelEvent(this.channel, event);
  }

  setPhase(phase: SlotPhase): void {
    if (this.released && phase !== 'released') {
      return;
    }
    this.phase = phase;
    this.touch();
    if (phase !== 'idle' && phase !== 'released') {
      this.lastOutcome = null;
      this.lastError = null;
      this.lastErrorDetails = null;
    }
  }

  recordFailure(error: unknown): void {
    this.lastOutcome = 'failed';
    this.lastError = error instanceof Error ? error.message : String(error);
    this.lastErrorDetails = serializeErrorDetails(error, {
      stage: this.phase, sessionId: this.sessionId, agentId: this.agentId,
      serviceId: this.serviceId, providerSessionId: this.providerSessionId,
    });
    this.phase = this.released ? 'released' : 'idle';
    this.touch();
  }

  /**
   * 受理提示之前先确认绑定；未绑定则先完成恢复。
   * 恢复失败显式抛错，不会静默改成新会话（那是恢复分类里“没有”的判定，
   * 由宿主在建会话时显式给出）。
   */
  async ensureBound(): Promise<RecoveryOutcome> {
    if (this.bound) {
      this.lastRecovery = 'resume';
      return 'resume';
    }
    this.setPhase('recovering');
    try {
      const outcome = await this.hooks.ensureBound(this);
      this.lastRecovery = outcome;
      if (!this.bound) {
        throw new Error(
          `session_binding_failed: 会话 ${this.sessionId} 未能挂接（恢复结果 ${outcome}）`
        );
      }
      this.setPhase('idle');
      return outcome;
    } catch (error) {
      this.recordFailure(error);
      throw error;
    }
  }

  // ── 提示队列 ────────────────────────────────────────────────────────

  /** 提示入队。同一会话串行；受理前确认绑定。 */
  prompt(job: PromptJob): Promise<PromptRoundResult> {
    if (this.released) {
      // 返回 Promise 的方法只拒绝，不同步抛。
      return Promise.reject(new Error(`session_released: 会话 ${this.sessionId} 已释放`));
    }
    return new Promise<PromptRoundResult>((resolve, reject) => {
      this.promptResolvers.set(job.promptId, resolve);
      this.promptQueue.push(job);
      void this.drainQueue().catch((error) => {
        this.promptResolvers.delete(job.promptId);
        reject(error);
      });
    });
  }

  /** 插话：进入正在进行的一轮，不排队。 */
  async steer(job: PromptJob): Promise<void> {
    if (!this.activeRound) {
      throw new Error(`session_not_running: 会话 ${this.sessionId} 没有正在进行的一轮`);
    }
    await this.hooks.sendSteer?.(this, job);
  }

  /** 打断当前轮。 */
  async interrupt(): Promise<boolean> {
    if (!this.activeRound) {
      return false;
    }
    return (await this.hooks.sendCancel?.(this)) ?? false;
  }

  private async drainQueue(): Promise<void> {
    if (this.activeRound || !this.promptQueue.length || this.released) {
      return;
    }
    const job = this.promptQueue.shift();
    if (!job) {
      return;
    }
    const round: ActiveRound = {
      promptId: job.promptId,
      content: '',
      resolve: (result) => {
        this.lastOutcome = result.status;
        this.lastError = result.error ?? null;
        this.lastErrorDetails = result.errorDetails ?? null;
        this.touch();
        const resolver = this.promptResolvers.get(job.promptId);
        this.promptResolvers.delete(job.promptId);
        resolver?.(result);
      },
      suspended: false,
    };
    // 先占位再等绑定：同一会话的提示串行，队列在会话对象内。
    this.activeRound = round;
    try {
      // 提示绝不能发给未绑定会话：先确认绑定，未绑定就先恢复。
      await this.ensureBound();
    } catch (error) {
      this.activeRound = null;
      this.phase = 'idle';
      round.resolve({
        promptId: round.promptId,
        status: 'failed',
        content: '',
        error: error instanceof Error ? error.message : String(error),
        errorDetails: serializeErrorDetails(error, { stage: 'ensure_bound', sessionId: this.sessionId }),
      });
      void this.drainQueue();
      return;
    }
    round.timer = setTimeout(() => {
      // 宿主没回答：既不算成功也不算失败，通道进入“重连中”。
      if (this.activeRound === round) {
        this.applyChannel('no_answer');
        this.phase = 'idle';
        this.activeRound = null;
        round.resolve({
          promptId: round.promptId,
          status: 'failed',
          content: round.content,
          error: 'provider_silence',
          errorDetails: serializeErrorDetails('provider_silence', {
            stage: 'prompt', timeoutMs: this.silenceMs, sessionId: this.sessionId,
            providerSessionId: this.providerSessionId, promptId: round.promptId,
          }),
        });
        void this.drainQueue();
      }
    }, this.silenceMs);
    this.setPhase('prompting');
    try {
      await this.hooks.sendPrompt(this, job);
    } catch (error) {
      this.finishRound({
        promptId: round.promptId,
        status: 'failed',
        content: round.content,
        error: error instanceof Error ? error.message : String(error),
        errorDetails: serializeErrorDetails(error, { stage: 'prompt', sessionId: this.sessionId }),
      });
    }
  }

  /** 一轮结束：出结果、推进队列。 */
  finishRound(result: PromptRoundResult): void {
    const round = this.activeRound;
    if (round?.promptId !== result.promptId) {
      return;
    }
    if (round.timer) {
      clearTimeout(round.timer);
    }
    this.activeRound = null;
    this.phase = 'idle';
    this.touch();
    round.resolve({ ...result, content: round.content || result.content || '' });
    void this.drainQueue();
  }

  /** 一轮被 Agent 的请求挂起：等用户答复，不计作 Agent 沉默。 */
  suspendRound(): void {
    const round = this.activeRound;
    if (!round) {
      return;
    }
    round.suspended = true;
    if (round.timer) {
      clearTimeout(round.timer);
      round.timer = undefined;
    }
    this.phase = 'awaiting_reply';
  }

  private resumeRound(): void {
    const round = this.activeRound;
    if (!round?.suspended) {
      return;
    }
    round.suspended = false;
    round.timer = setTimeout(() => {
      if (this.activeRound === round) {
        this.applyChannel('no_answer');
        this.phase = 'idle';
        this.activeRound = null;
        round.resolve({
          promptId: round.promptId,
          status: 'failed',
          content: round.content,
          error: 'provider_silence',
          errorDetails: serializeErrorDetails('provider_silence', {
            stage: 'prompt', timeoutMs: this.silenceMs, sessionId: this.sessionId,
            providerSessionId: this.providerSessionId, promptId: round.promptId,
          }),
        });
        void this.drainQueue();
      }
    }, this.silenceMs);
    this.phase = 'prompting';
  }

  // ── 帧归属 ──────────────────────────────────────────────────────────

  /** 帧进入槽位：更新序号空间、待回复请求表、当前轮。 */
  acceptFrame(frame: AgentFrame): void {
    if (this.released) {
      return;
    }
    this.touch();
    this.ledger.append(frame);
    if (frame.kind === 'response') {
      this.handleResponse(frame);
      return;
    }
    if (frame.kind === 'request' && frame.direction === 'in') {
      this.handleAgentRequest(frame);
      return;
    }
    this.handleNotification(frame);
  }

  private handleResponse(frame: AgentFrame): void {
    const requestId = frame.requestId;
    if (requestId !== undefined) {
      this.pendingRequests.delete(requestId);
    }
    // 回复属于等待它的那一轮：一轮的收尾由宿主按方法名判定。
    if (this.activeRound && !this.activeRound.suspended) {
      this.applyChannel('round_trip_ok');
    }
    this.resumeRound();
  }

  private handleAgentRequest(frame: AgentFrame): void {
    const requestId = frame.requestId;
    if (requestId === undefined) {
      return;
    }
    const request: PendingRequest = {
      requestId,
      method: frame.method,
      kind: classifyRequest(frame.method),
      params: frame.params,
      at: frame.at,
    };
    this.pendingRequests.set(requestId, request);
    // Agent 发来的请求不排队，把当前这一轮挂起等用户答复。
    this.suspendRound();
    this.hooks.forwardRequest?.(this, request);
  }

  private handleNotification(frame: AgentFrame): void {
    if (frame.direction !== 'in') {
      return;
    }
    // 一次真实的往返成功：通道“已开”的唯一来源。
    this.applyChannel('round_trip_ok');
    const round = this.activeRound;
    if (!round) {
      return;
    }
    const text = extractText(frame);
    if (text) {
      round.content += text;
    }
    const usage = (frame.params as any)?.usage ?? (frame.params as any)?.contextUsage;
    if (usage) {
      round.usage = usage;
    }
  }

  /** 用户答复了 Agent 的请求（权限、输入）：挂起的这一轮继续。 */
  answerRequest(requestId: number, response: unknown): boolean {
    const request = this.pendingRequests.get(requestId);
    if (!request) {
      return false;
    }
    this.pendingRequests.delete(requestId);
    this.resumeRound();
    void response;
    return true;
  }

  pendingRequestList(): PendingRequest[] {
    return [...this.pendingRequests.values()];
  }

  // ── 释放 ────────────────────────────────────────────────────────────

  /**
   * 释放：进程里的槽位消失，磁盘账本保留。
   * 释放是显式方法，也可由空闲策略触发。
   */
  async release(reason = 'released'): Promise<void> {
    this.released = true;
    const round = this.activeRound;
    if (round) {
      if (round.timer) {
        clearTimeout(round.timer);
      }
      this.activeRound = null;
      round.resolve({
        promptId: round.promptId,
        status: 'interrupted',
        content: round.content,
        error: reason,
      });
    }
    for (const job of this.promptQueue.splice(0)) {
      const resolver = this.promptResolvers.get(job.promptId);
      this.promptResolvers.delete(job.promptId);
      resolver?.({
        promptId: job.promptId,
        status: 'interrupted',
        content: '',
        error: reason,
      });
    }
    this.pendingRequests.clear();
    this.unbind('gone');
    this.phase = 'released';
    await this.ledger.flush();
    if (this.firstChunkTimer) {
      clearTimeout(this.firstChunkTimer);
      this.firstChunkTimer = null;
    }
  }

  isReleased(): boolean {
    return this.released;
  }

  /** 状态视图：给界面与诊断用，不作为事实来源（事实是账本与绑定）。 */
  view(): Record<string, unknown> {
    return {
      sessionId: this.sessionId,
      agentId: this.agentId,
      serviceId: this.serviceId,
      workspacePath: this.workspacePath,
      providerSessionId: this.providerSessionId,
      bound: this.bound,
      channel: this.channel,
      phase: this.phase,
      lastOutcome: this.lastOutcome,
      lastError: this.lastError,
      lastErrorDetails: this.lastErrorDetails,
      updatedAt: this.lastActivity,
      queuedPrompts: this.promptQueue.length,
      pendingRequests: this.pendingRequestList().map((request) => ({
        requestId: request.requestId,
        method: request.method,
        kind: request.kind,
      })),
      lastRecovery: this.lastRecovery,
      ledger: this.ledger.snapshot(),
    };
  }

  /** 构造一帧并入本槽位的账本（宿主把出向帧也记进来时用）。 */
  recordOutbound(input: Omit<FrameInput, 'direction'>): AgentFrame {
    const frame = makeFrame({ ...input, direction: 'out' });
    this.ledger.append(frame);
    return frame;
  }
}

function classifyRequest(method: string): PendingRequestKind {
  if (method.includes('permission') || method.includes('approval')) {
    return 'permission';
  }
  if (method.includes('ask') || method.includes('input') || method.includes('question')) {
    return 'input';
  }
  return 'other';
}

function extractText(frame: AgentFrame): string {
  const params = frame.params as any;
  if (typeof params?.text === 'string') {
    return params.text;
  }
  if (typeof params?.delta === 'string') {
    return params.delta;
  }
  if (typeof params?.content?.text === 'string') {
    return params.content.text;
  }
  const update = params?.update;
  if (typeof update?.content?.text === 'string') {
    return update.content.text;
  }
  return '';
}
