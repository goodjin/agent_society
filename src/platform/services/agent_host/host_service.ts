/**
 * 宿主服务（网关一侧的控制面）
 *
 * 上层（运行时 / HTTP）不再直接碰协议后端，只走这里的控制方法：
 * 会话的建立/打开/挂接/取消/重启/释放/采纳、提示与插话、事件的增量拉取、
 * 权限应答、状态查询。
 *
 * 对应参考架构里网关与 hostd 的分工：网关持有目录与投影，
 * 宿主持有会话记录、帧账本、Agent 连接与帧归属。
 */

import path from 'node:path';
import type { AgentBackend } from '../llm/backends/agent_backend.js';
import {
  AgentHost,
  type CreateSessionInput,
  type OpenSessionResult,
} from './agent_host.js';
import { BackendAgentConnection } from './backend_connection.js';
import type { PromptRoundResult, RecoveryOutcome } from './session_slot.js';
import type { RecoveryReport, SessionRecord } from './session_registry.js';

type HostServiceRuntime = {
  dataDir?: string;
  log?: any;
  agentBackendFactory?: {
    getBackendForAgent: (_agentId: string, _serviceId?: string | null) => Promise<AgentBackend | null>;
    getBackendForService?: (_serviceId: string) => Promise<AgentBackend | null>;
  };
};

export interface HostServiceOptions {
  runtime: HostServiceRuntime;
  dataDir?: string;
  logger?: any;
  coalesceMs?: number;
  onAgentRequest?: ConstructorParameters<typeof AgentHost>[0]['onAgentRequest'];
}

export interface OpenOrAttachInput {
  agentId: string;
  serviceId: string;
  backend?: AgentBackend | null;
  workspacePath: string;
  systemPrompt?: string;
  model?: string;
  metadata?: Record<string, unknown>;
  /** 恢复失败时的上下文摘要：提供它就允许采纳成新绑定。 */
  contextSummary?: string;
}

export interface OpenOrAttachResult {
  sessionId: string;
  recovery: RecoveryReport;
  providerSessionId: string | null;
}

export class AgentHostService {
  private readonly runtime: HostServiceRuntime;
  private readonly dataDir: string;
  private readonly log: any;
  private readonly coalesceMs?: number;
  private readonly onAgentRequest?: HostServiceOptions['onAgentRequest'];
  /** 一个后端一个进程：宿主按提供方（transport）共享。 */
  private readonly hosts = new Map<string, AgentHost>();
  private readonly sessionHost = new Map<string, AgentHost>();
  private closing = false;

  constructor(options: HostServiceOptions) {
    if (!options?.runtime) {
      throw new Error('AgentHostService requires runtime');
    }
    this.runtime = options.runtime;
    this.dataDir = path.resolve(
      options.dataDir ?? options.runtime.dataDir ?? path.resolve(process.cwd(), 'agent-society-data')
    );
    this.log = options.logger ?? options.runtime.log;
    this.coalesceMs = options.coalesceMs;
    this.onAgentRequest = options.onAgentRequest;
  }

  /** 该后端对应的宿主（一个提供方一个进程）。 */
  async hostForBackend(backend: AgentBackend): Promise<AgentHost> {
    const key = backend.transport;
    const existing = this.hosts.get(key);
    if (existing) {
      return existing;
    }
    const connection = new BackendAgentConnection({
      backend,
      transport: backend.transport,
      logger: this.log,
    });
    const host = new AgentHost({
      transport: backend.transport,
      connection,
      dataDir: this.dataDir,
      logger: this.log,
      coalesceMs: this.coalesceMs,
      onAgentRequest: this.onAgentRequest,
    });
    await host.start();
    this.hosts.set(key, host);
    return host;
  }

  /**
   * 打开一个会话：有记录走恢复三态（接着来的 / 重建的 / 没有），
   * 恢复失败显式报错；调用方给了上下文摘要就走采纳。
   */
  async openOrAttach(input: OpenOrAttachInput): Promise<OpenOrAttachResult> {
    const backend
      = input.backend ?? (await this.runtime.agentBackendFactory?.getBackendForAgent(input.agentId, input.serviceId)) ?? null;
    if (!backend) {
      throw new Error(`agent_backend_unavailable: ${input.serviceId}`);
    }
    const host = await this.hostForBackend(backend);
    const createInput: CreateSessionInput = {
      agentId: input.agentId,
      serviceId: input.serviceId,
      workspacePath: input.workspacePath,
      ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    };
    const opened = await host.openSession(createInput);
    this.sessionHost.set(opened.sessionId, host);

    if (opened.recovery.error) {
      if (!input.contextSummary) {
        // 恢复失败显式报错，不会静默改成一个新会话。
        return {
          sessionId: opened.sessionId,
          recovery: opened.recovery,
          providerSessionId: opened.recovery.providerSessionId,
        };
      }
      await host.adoptSession(opened.sessionId, {
        contextSummary: input.contextSummary,
        workspacePath: input.workspacePath,
        ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
      });
      return {
        sessionId: opened.sessionId,
        recovery: { ...opened.recovery, outcome: 'rebuild', error: null },
        providerSessionId: opened.slot.getProviderSessionId(),
      };
    }
    return {
      sessionId: opened.sessionId,
      recovery: opened.recovery,
      providerSessionId: opened.slot.getProviderSessionId(),
    };
  }

  /** 提示：受理前确认绑定，未绑定先恢复；同一会话串行。 */
  sendPrompt(
    sessionId: string,
    job: { input: unknown; taskId?: string | null; metadata?: Record<string, unknown> }
  ): Promise<PromptRoundResult> {
    try {
      return this.hostOf(sessionId).prompt(sessionId, job);
    } catch (error) {
      // 返回 Promise 的方法只拒绝，不同步抛。
      return Promise.reject(error);
    }
  }

  /** 插话：进入正在进行的一轮。 */
  async steer(
    sessionId: string,
    job: { input: unknown; taskId?: string | null; metadata?: Record<string, unknown> }
  ): Promise<void> {
    await this.hostOf(sessionId).steer(sessionId, job);
  }

  /** 取消当前轮。 */
  cancel(sessionId: string): Promise<boolean> {
    try {
      return this.hostOf(sessionId).cancel(sessionId);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** 重启：解绑后重建绑定，账本保留。 */
  restart(sessionId: string): Promise<RecoveryReport> {
    try {
      return this.hostOf(sessionId).restartSession(sessionId);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** 释放：槽位消失，账本保留。 */
  async release(sessionId: string, reason?: string): Promise<void> {
    const host = this.sessionHost.get(sessionId);
    if (!host) {
      return;
    }
    await host.release(sessionId, reason);
    this.sessionHost.delete(sessionId);
  }

  /** 采纳：带上下文摘要接管成新绑定（恢复失败后的唯一新建通道）。 */
  async adopt(
    sessionId: string,
    input: { contextSummary: string; workspacePath?: string; systemPrompt?: string }
  ): Promise<void> {
    await this.hostOf(sessionId).adoptSession(sessionId, input);
  }

  /** 事件的增量拉取：游标式，无长轮询等待，由轮询方承担节奏。 */
  pullEvents(
    sessionId: string,
    cursor?: number,
    limit?: number
  ): { entries: unknown[]; cursor: number; gapStart: number | null; baselineSeq: number; lastSeq: number } {
    const host = this.sessionHost.get(sessionId);
    if (!host) {
      return { entries: [], cursor: cursor ?? 0, gapStart: null, baselineSeq: 0, lastSeq: 0 };
    }
    return host.pullEvents(sessionId, cursor, limit);
  }

  /** 权限应答。 */
  answerRequest(sessionId: string, requestId: number, response: unknown): Promise<boolean> {
    try {
      return this.hostOf(sessionId).answerRequest(sessionId, requestId, response);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  state(sessionId: string): Record<string, unknown> | null {
    const host = this.sessionHost.get(sessionId);
    return host ? host.state(sessionId) : null;
  }

  /**
   * 会话清单。记录是缓存；槽位活着时把真实的绑定、通道与回合状态叠上去。
   * 界面据此呈现“这一轮有没有真出问题”，不拿通道状态报警。
   */
  sessions(): SessionRecord[] {
    const seen = new Map<string, SessionRecord>();
    for (const host of this.hosts.values()) {
      for (const record of host.listSessions()) {
        const live = host.state(record.sessionId) as
          | { bound?: boolean; channel?: string; phase?: string; pendingRequests?: unknown[];
              lastOutcome?: string | null; lastError?: string | null;
              lastErrorDetails?: unknown; updatedAt?: number }
          | null;
        seen.set(record.sessionId, {
          ...record,
          ...(live
            ? {
                bound: live.bound ?? false,
                channel: (live.channel ?? record.channel) as SessionRecord['channel'],
                phase: live.phase ?? 'idle',
                pendingRequests: (live.pendingRequests ?? []).length,
                lastOutcome: live.lastOutcome ?? null,
                lastError: live.lastError ?? null,
                lastErrorDetails: live.lastErrorDetails ?? null,
                updatedAt: live.updatedAt ? new Date(live.updatedAt).toISOString() : record.updatedAt,
              }
            : {}),
        } as SessionRecord);
      }
    }
    return [...seen.values()];
  }

  hostsStatus(): Record<string, unknown>[] {
    return [...this.hosts.values()].map((host) => host.status());
  }

  async close(): Promise<void> {
    this.closing = true;
    await Promise.allSettled([...this.hosts.values()].map((host) => host.close()));
    this.hosts.clear();
    this.sessionHost.clear();
  }

  get isClosing(): boolean {
    return this.closing;
  }

  private hostOf(sessionId: string): AgentHost {
    const host = this.sessionHost.get(sessionId);
    if (!host) {
      throw new Error(`session_not_open: ${sessionId}`);
    }
    return host;
  }
}

export type { OpenSessionResult, RecoveryOutcome };
