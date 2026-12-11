/**
 * Agent 宿主层（hostd 的对应物）
 *
 * 一个后端一个进程，会话是槽位；宿主持有事实（会话记录、帧账本、Agent 连接、
 * 帧归属），上层拿的是投影。
 */

export {
  makeFrame,
  toLedgerEntry,
  fromLedgerEntry,
  type AgentFrame,
  type FrameDirection,
  type FrameKind,
  type FrameInput,
  type LedgerEntry,
} from './frames.js';

export {
  applyChannelEvent,
  downgradeOnStartup,
  canAcceptPrompt,
  isChannelState,
  CHANNEL_STATES,
  type ChannelState,
  type ChannelEvent,
} from './channel_state.js';

export {
  SessionLedger,
  DEFAULT_COALESCE_MS,
  entryToFrame,
  type LedgerPull,
  type LedgerSnapshot,
  type SessionLedgerOptions,
} from './session_ledger.js';

export {
  SessionSlot,
  RECOVERY_OUTCOMES,
  type PendingRequest,
  type PendingRequestKind,
  type PromptJob,
  type PromptRoundResult,
  type RecoveryOutcome,
  type SlotDeps,
  type SlotHooks,
  type SlotPhase,
} from './session_slot.js';

export {
  FrameRouter,
  type FrameOwner,
  type RouteKind,
  type RouteResult,
  type RouterDiagnostics,
} from './frame_router.js';

export {
  SessionRegistry,
  type RecoveryReport,
  type SessionRecord,
} from './session_registry.js';

export {
  isSessionNotFoundError,
  type AgentConnection,
  type ConnectionHealth,
  type FrameClassifier,
  type NewSessionInput,
  type PromptInput,
  type PromptReply,
  type SessionOpenResult,
} from './agent_connection.js';

export {
  AgentHost,
  type AgentHostOptions,
  type CreateSessionInput,
  type HostTimeouts,
} from './agent_host.js';

export {
  BackendAgentConnection,
  type BackendAgentConnectionOptions,
} from './backend_connection.js';
