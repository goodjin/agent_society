/**
 * 用现有协议后端（ACP / Codex app-server）充当宿主的 Agent 连接。
 *
 * 协议后端只负责：进程、协议、帧递送、轮次汇总。
 * 槽位、账本、绑定、提示队列都在宿主那一层。
 */

import type {
  AgentBackend,
  AgentInput,
  AgentTurnInput,
  OpenSessionInput,
  SessionBinding,
} from '../llm/backends/agent_backend.js';
import type { WireMessage } from '../llm/backends/json_rpc_peer.js';
import type {
  AgentConnection,
  ConnectionHealth,
  FrameClassifier,
  NewSessionInput,
  PromptInput,
  PromptReply,
  SessionOpenResult,
} from './agent_connection.js';
import { makeFrame, type AgentFrame } from './frames.js';
import { errorMessage, serializeErrorDetails } from '../../utils/error_details.js';

export interface BackendAgentConnectionOptions {
  backend: AgentBackend;
  transport: string;
  /** 协议里会话号的字段名：ACP 用 sessionId，Codex 用 threadId。 */
  sessionField?: 'sessionId' | 'threadId';
  logger?: any;
}

const ACP_HANDSHAKE_METHODS = new Set([
  'initialize',
  'initialized',
  'authenticate',
  '_auth/status_update',
  'session/new',
  'session/load',
  'session/resume',
]);

const CODEX_HANDSHAKE_METHODS = new Set([
  'initialize',
  'initialized',
  'account/read',
  'account/attest',
  'thread/start',
  'thread/resume',
]);

export class BackendAgentConnection implements AgentConnection {
  readonly transport: string;
  readonly serviceId: string;
  readonly classifier: FrameClassifier;

  private readonly backend: AgentBackend;
  private readonly sessionField: 'sessionId' | 'threadId';
  private readonly log: any;
  private readonly handlers = new Set<(_frame: AgentFrame) => void>();
  private detachBackend: (() => void) | null = null;
  private frameSequence = 0;

  constructor(options: BackendAgentConnectionOptions) {
    if (!options?.backend) {
      throw new Error('BackendAgentConnection requires backend');
    }
    this.backend = options.backend;
    this.transport = options.transport ?? options.backend.transport;
    this.serviceId = options.backend.serviceId;
    this.sessionField
      = options.sessionField ?? (this.transport === 'codex-app-server' ? 'threadId' : 'sessionId');
    this.log = options.logger;
    this.classifier = this.buildClassifier();
    this.detachBackend = this.backend.onFrame?.((frame) => this.emitFrame(frame)) ?? null;
  }

  async start(): Promise<void> {
    await this.backend.start();
  }

  isReady(): boolean {
    return this.backend.isProcessAlive?.() ?? true;
  }

  isProcessAlive(): boolean {
    return this.backend.isProcessAlive?.() ?? true;
  }

  async health(): Promise<ConnectionHealth> {
    const health = await this.backend.health();
    return {
      status: health.status,
      ...(health.pid !== undefined ? { pid: health.pid } : {}),
      ...(health.cliVersion ? { cliVersion: health.cliVersion } : {}),
      restartCount: health.restartCount,
      ...(health.uptimeMs !== undefined ? { uptimeMs: health.uptimeMs } : {}),
      ...(health.authenticated !== undefined ? { authenticated: health.authenticated } : {}),
      ...(health.lastError ? { lastError: health.lastError } : {}),
    };
  }

  /** 创建（或按记录重建）原生会话；绑定结果就是返回的原生会话号。 */
  async newSession(input: NewSessionInput): Promise<SessionOpenResult> {
    const binding = await this.backend.openSession({
      agentId: input.agentId,
      serviceId: input.serviceId,
      workspacePath: input.workspacePath,
      ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    } as OpenSessionInput);
    return { providerSessionId: binding.providerSessionId, raw: binding };
  }

  /** 纯挂接：Agent 说“没有这个会话”时抛 not_found 语义的错。 */
  async resumeSession(input: {
    agentId: string;
    providerSessionId: string;
    workspacePath: string;
  }): Promise<void> {
    await this.backend.resumeSession({
      agentId: input.agentId,
      serviceId: this.serviceId,
      transport: this.backend.transport,
      providerSessionId: input.providerSessionId,
      workspacePath: input.workspacePath,
      state: 'starting',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as SessionBinding);
  }

  async prompt(input: PromptInput): Promise<PromptReply> {
    const result = await this.backend.runTurn({
      agentId: input.agentId,
      serviceId: this.serviceId,
      input: input.input as AgentInput[],
      taskId: input.taskId ?? null,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    } as AgentTurnInput);
    return {
      status: result.status,
      content: result.content ?? '',
      ...(result.usage ? { usage: result.usage } : {}),
      ...(result.turnId ? { turnId: result.turnId } : {}),
      ...(result.metadata?.stopReason ? { stopReason: String(result.metadata.stopReason) } : {}),
      ...(result.status === 'failed'
        ? {
            error: errorMessage(result.metadata?.error ?? 'provider turn failed'),
            errorDetails: serializeErrorDetails(result.metadata?.error ?? 'provider turn failed', {
              stage: 'prompt', serviceId: this.serviceId, transport: this.transport,
              providerSessionId: result.providerSessionId, turnId: result.turnId,
              stopReason: result.metadata?.stopReason,
            }),
          }
        : {}),
      raw: result,
    };
  }

  async steer(input: PromptInput): Promise<void> {
    await this.backend.steer(input.agentId, input.input as AgentInput[]);
  }

  cancel(agentId: string): Promise<boolean> {
    return this.backend.interrupt(agentId);
  }

  /** 现有后端按策略自动答复权限请求；这里保留人工答复入口（未接线时为 no-op）。 */
  answerRequest(_requestId: number, _response: unknown): Promise<void> {
    return Promise.resolve();
  }

  onFrame(handler: (_frame: AgentFrame) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async close(): Promise<void> {
    this.detachBackend?.();
    this.detachBackend = null;
    await this.backend.close();
  }

  // ── 帧翻译 ──────────────────────────────────────────────────────────

  private emitFrame(wire: WireMessage): void {
    const frame = makeFrame({
      direction: wire.direction,
      kind: wire.kind,
      method: wire.method,
      params: wire.params,
      requestId: wire.requestId,
      sessionId: this.sessionIdOfWire(wire),
      handshake: this.isHandshakeWire(wire),
      textChunk: this.isTextChunkWire(wire),
      at: wire.at,
    });
    frame.frameId = ++this.frameSequence;
    for (const handler of this.handlers) {
      try {
        handler(frame);
      } catch (error) {
        void this.log?.warn?.('帧处理失败', {
          method: wire.method,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private sessionIdOfWire(wire: WireMessage): string | null {
    const params = wire.params as Record<string, any> | undefined;
    if (!params || typeof params !== 'object') {
      return null;
    }
    const direct = params[this.sessionField];
    if (typeof direct === 'string' && direct) {
      return direct;
    }
    if (typeof params.sessionId === 'string' && params.sessionId) {
      return params.sessionId;
    }
    if (typeof params.threadId === 'string' && params.threadId) {
      return params.threadId;
    }
    if (wire.kind === 'response' && params?.thread?.id) {
      return String(params.thread.id);
    }
    return null;
  }

  private isHandshakeWire(wire: WireMessage): boolean {
    const methods = this.sessionField === 'threadId' ? CODEX_HANDSHAKE_METHODS : ACP_HANDSHAKE_METHODS;
    return methods.has(wire.method);
  }

  private isTextChunkWire(wire: WireMessage): boolean {
    const params = wire.params as Record<string, any> | undefined;
    if (wire.method === 'item/agentMessage/delta') {
      return typeof params?.delta === 'string';
    }
    if (wire.method === 'session/update') {
      const update = params?.update;
      return (
        update?.sessionUpdate === 'agent_message_chunk' || update?.kind === 'agent_message_chunk'
      );
    }
    return false;
  }

  private buildClassifier(): FrameClassifier {
    return {
      sessionIdOf: (frame) => this.sessionIdOfWire(frame as unknown as WireMessage),
      isHandshake: (frame) => this.isHandshakeWire(frame as unknown as WireMessage),
      isTextChunk: (frame) => this.isTextChunkWire(frame as unknown as WireMessage),
    };
  }
}
