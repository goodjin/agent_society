import type { WireMessage } from './json_rpc_peer.js';

export const LLM_TRANSPORTS = Object.freeze({
  OPENAI_COMPATIBLE: 'openai-compatible',
  CODEX_APP_SERVER: 'codex-app-server',
  GROK_ACP: 'grok-acp',
  CLAUDE_ACP: 'claude-acp',
  DSH_ACP: 'dsh-acp',
} as const);

const PROVIDER_MANAGED_TRANSPORTS: ReadonlySet<string> = new Set([
  LLM_TRANSPORTS.CODEX_APP_SERVER,
  LLM_TRANSPORTS.GROK_ACP,
  LLM_TRANSPORTS.CLAUDE_ACP,
  LLM_TRANSPORTS.DSH_ACP,
]);

export type LlmTransport = (typeof LLM_TRANSPORTS)[keyof typeof LLM_TRANSPORTS];
export type ConversationMode = 'runtime-managed' | 'provider-managed';

export type SessionBindingState =
  | 'starting'
  | 'ready'
  | 'running'
  | 'interrupted'
  | 'recovering'
  | 'failed';

export interface SessionBinding {
  agentId: string;
  serviceId: string;
  transport: LlmTransport;
  providerSessionId: string;
  providerSessionRootId?: string;
  workspacePath: string;
  state: SessionBindingState;
  createdAt: string;
  updatedAt: string;
  lastTurnId?: string;
  protocolVersion?: string;
  cliVersion?: string;
}

export interface BackendHealth {
  status: 'starting' | 'ready' | 'degraded' | 'failed' | 'stopped';
  transport: LlmTransport;
  serviceId: string;
  pid?: number;
  cliVersion?: string;
  activeSessions: number;
  activeTurns: number;
  restartCount: number;
  uptimeMs?: number;
  authenticated?: boolean;
  accountType?: string;
  lastError?: string;
}

export interface AgentInput {
  type: 'text' | 'image' | 'file';
  text?: string;
  path?: string;
  mimeType?: string;
}

export interface OpenSessionInput {
  agentId: string;
  serviceId: string;
  workspacePath: string;
  model?: string;
  systemPrompt?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentTurnInput {
  agentId: string;
  serviceId: string;
  input: AgentInput[];
  taskId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AgentTurnUsage {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
  totalTokens?: number;
}

export interface AgentTurnResult {
  agentId: string;
  serviceId: string;
  providerSessionId: string;
  turnId?: string;
  content: string;
  status: 'completed' | 'interrupted' | 'failed';
  usage?: AgentTurnUsage;
  metadata?: Record<string, unknown>;
}

export interface AgentBackend {
  readonly transport: LlmTransport;
  readonly conversationMode: ConversationMode;
  readonly serviceId: string;
  start(): Promise<void>;
  health(): Promise<BackendHealth>;
  openSession(_input: OpenSessionInput): Promise<SessionBinding>;
  resumeSession(_binding: SessionBinding): Promise<SessionBinding>;
  runTurn(_input: AgentTurnInput): Promise<AgentTurnResult>;
  steer(_agentId: string, _input: AgentInput[]): Promise<void>;
  interrupt(_agentId: string): Promise<boolean>;
  close(): Promise<void>;
  /**
   * 宿主订阅线上每一帧（方向、id、method、params 的信封）。
   * 协议后端把帧递上来，槽位、账本、归属都在宿主那一层做。
   */
  onFrame?(_handler: (_frame: WireMessage) => void): () => void;
  /** 进程是否还活着（宿主据此决定走挂接还是重建）。 */
  isProcessAlive?(): boolean;
}

export function normalizeLlmTransport(value: unknown): LlmTransport {
  if (typeof value === 'string' && PROVIDER_MANAGED_TRANSPORTS.has(value)) {
    return value as LlmTransport;
  }
  return LLM_TRANSPORTS.OPENAI_COMPATIBLE;
}

export function isProviderManagedTransport(value: unknown): boolean {
  return PROVIDER_MANAGED_TRANSPORTS.has(normalizeLlmTransport(value));
}
