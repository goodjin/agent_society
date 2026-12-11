/**
 * Agent 连接（connection）
 *
 * 宿主与某个 Agent 进程之间的一条连接。它只做三件事：
 * 1. 管进程（准备、握手一次、崩溃重启）；
 * 2. 说协议（ACP / Codex app-server 的方法调用）；
 * 3. 把每一帧递上来（方向、id、method、params 的信封）。
 *
 * 会话的槽位、账本、绑定、提示队列都不在这一层——那都是宿主的事。
 */

import type { AgentFrame } from './frames.js';

export interface SessionOpenResult {
  providerSessionId: string;
  raw?: unknown;
}

export interface PromptReply {
  status: 'completed' | 'interrupted' | 'failed';
  /** 这一轮的文字汇总（连接侧聚合；账本里另有逐帧视图）。 */
  content?: string;
  stopReason?: string;
  usage?: unknown;
  turnId?: string;
  error?: string;
  errorDetails?: Record<string, unknown>;
  raw?: unknown;
}

export interface ConnectionHealth {
  status: 'starting' | 'ready' | 'degraded' | 'failed' | 'stopped';
  pid?: number;
  cliVersion?: string;
  restartCount?: number;
  uptimeMs?: number;
  authenticated?: boolean;
  lastError?: string;
}

/** 协议差异都在这里：怎么从一帧里认出会话号，哪些帧是握手。 */
export interface FrameClassifier {
  sessionIdOf: (_frame: AgentFrame) => string | null;
  isHandshake?: (_frame: AgentFrame) => boolean;
  isTextChunk?: (_frame: AgentFrame) => boolean;
}

export interface NewSessionInput {
  agentId: string;
  serviceId: string;
  workspacePath: string;
  systemPrompt?: string;
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface PromptInput {
  agentId: string;
  providerSessionId: string;
  input: unknown;
  taskId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AgentConnection {
  readonly transport: string;
  readonly serviceId: string;
  readonly classifier: FrameClassifier;

  /** 三段之首：准备 Agent 进程并完成初始化（握手只做一次，不是每个会话做一次）。 */
  start(): Promise<void>;
  /** 连接是否已经握过手。 */
  isReady(): boolean;
  isProcessAlive(): boolean;
  health(): Promise<ConnectionHealth>;

  /** 创建原生会话。 */
  newSession(_input: NewSessionInput): Promise<SessionOpenResult>;
  /** 挂接一个原生会话；Agent 说“没有这个会话”时抛出带 not_found 语义的错。 */
  resumeSession(_input: {
    agentId: string;
    providerSessionId: string;
    workspacePath: string;
  }): Promise<void>;
  /** 发提示并等这一轮结束（轮次汇总由连接负责）。 */
  prompt(_input: PromptInput): Promise<PromptReply>;
  steer(_input: PromptInput): Promise<void>;
  cancel(_agentId: string): Promise<boolean>;
  /** 答复 Agent 发来的请求（权限、用户输入）。 */
  answerRequest?(_requestId: number, _response: unknown): Promise<void>;

  /** 所有帧（含出向）都递上来；返回退订函数。 */
  onFrame(_handler: (_frame: AgentFrame) => void): () => void;

  close(): Promise<void>;
}

export function isSessionNotFoundError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /not[_ ]?found|no such session|unknown session|session[_ ]?(does[_ ]?not|doesn't) exist/i.test(
    message
  );
}
