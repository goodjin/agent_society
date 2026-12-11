// Global type definitions for Agent Society Web

export interface Agent {
  id: string;
  name: string;
  role: string;
  status: 'active' | 'inactive' | 'busy' | 'error';
  capabilities: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface Message {
  id: string;
  agentId: string;
  content: string;
  contentPreview?: string;
  timestamp: Date;
  type: 'user' | 'agent' | 'system' | 'tool' | 'error';
  taskId?: string; // 任务 ID，用于按任务分类和过滤消息
  from?: string | null;
  to?: string | null;
  artifactReferences?: ArtifactReference[];
}

export type ContextRecordKind =
  | 'system_prompt'
  | 'context_status'
  | 'user_input'
  | 'agent_input'
  | 'assistant_reply'
  | 'assistant_reasoning'
  | 'tool_intent'
  | 'tool_observation'
  | 'tool_execution_summary'
  | 'runtime_guardrail'
  | 'history_summary'
  | 'task_state';

export interface StructuredContextRecord {
  id: string;
  turnId: string | null;
  agentId: string | null;
  taskId: string | null;
  kind: ContextRecordKind | string;
  role: string;
  source: {
    type?: string | null;
    id?: string | null;
    [key: string]: any;
  };
  sequence: number;
  turnSequence?: number;
  content: string;
  semanticDescription?: string;
  payload?: unknown;
  raw?: unknown;
  metadata: Record<string, unknown>;
  references: Record<string, unknown>;
  createdAt?: string;
}

export interface StructuredConversationTurn {
  id: string;
  agentId: string | null;
  taskId: string | null;
  startedAt?: string;
  endedAt?: string;
  outcome?: string;
  trigger?: {
    type?: string;
    messageId?: string | null;
    sourceId?: string | null;
  };
  recordIds?: string[];
  recordCount?: number;
  records: StructuredContextRecord[];
  metadata?: Record<string, unknown>;
}

export interface CompressionSummary {
  id: string;
  agentId: string;
  rangeKey?: string;
  range?: {
    startIndex?: number;
    endIndex?: number;
    startTurnId?: string | null;
    endTurnId?: string | null;
    turnIds?: string[];
  };
  content: string;
  createdAt?: string;
  metadata?: Record<string, unknown>;
}

export interface StructuredMessagesPayload {
  messages: Message[];
  turns: StructuredConversationTurn[];
  records: StructuredContextRecord[];
  compressionSummaries: CompressionSummary[];
  structured?: {
    available: boolean;
    source: 'conversation_manager' | 'legacy_messages' | string;
    reason?: string;
  };
  /** 会话（turn）级分页信息：服务端开启 turnLimit 时返回 */
  turnPagination?: TurnPagination;
  /** 平铺消息分页信息（服务端 pagination 原样透传） */
  messagesPagination?: {
    limit: number;
    offset: number;
    hasMore: boolean;
  };
  /** 平铺消息总数 */
  messagesTotal?: number;
}

export interface TurnPagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface AgentSessionLogSummary {
  sessionId: string;
  agentId: string;
  taskId?: string | null;
  firstTurnSequence?: number | null;
  lastTurnSequence?: number | null;
  turnCount: number;
  recordCount: number;
  compressionSummaryCount: number;
  startedAt?: string | null;
  updatedAt?: string | null;
  lastOutcome?: string | null;
}

export interface AgentSessionLogsPayload {
  sessions: AgentSessionLogSummary[];
  count: number;
  total: number;
  structured?: {
    available: boolean;
    source: string;
    reason?: string;
  };
  pagination?: {
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

export interface AgentSessionLogDetail {
  session: AgentSessionLogSummary;
  turns: StructuredConversationTurn[];
  records: StructuredContextRecord[];
  compressionSummaries: CompressionSummary[];
  count?: number;
  total?: number;
}

export interface Task {
  id: string;
  name: string;
  description: string;
  objective?: string;
  status:
    | 'pending'
    | 'running'
    | 'waiting'
    | 'paused'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'timeout'
    | 'active'
    | 'terminated';
  subStatus?: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  completedAt?: Date | string;
  agentId?: string;
  agentName?: string;
  customName?: string;
  roleId?: string;
  roleName?: string;
  artifactsCount?: number;
  artifacts?: Artifact[];
  messages?: Message[];
  progress?: {
    percentage?: number;
    currentItem?: string;
    totalItems?: number;
    completedItems?: number;
    [key: string]: any;
  };
  workspacePath?: string;
  dataDirId?: string;
  dataDirPath?: string;
  taskBrief?: {
    objective?: string;
    constraints?: string[];
    inputs?: string;
    outputs?: string;
    completion_criteria?: string;
    [key: string]: unknown;
  };
  ownerAgentId?: string;
  ownerRoleId?: string;
  ownerStrategy?: string;
  ownerChain?: Array<{
    agentId: string;
    roleId?: string | null;
    roleName?: string | null;
    strategy?: string | null;
  }>;
  messageCount?: number;
  resultSummary?: string | null;
  availableActions?: string[];
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  participants: Agent[];
  createdAt: Date;
  updatedAt: Date;
}

export interface Artifact {
  id: string;
  name: string;
  type: string;
  content?: string;
  size?: number;
  createdAt?: Date | string;
  taskId?: string;
  agentId?: string;
  [key: string]: any;
}

export interface ArtifactReference {
  kind: 'artifact_reference';
  id: string;
  ref: string;
  type: string;
  name: string;
  ownerId?: string | null;
  taskId?: string | null;
  version?: string | null;
  contentType?: string;
  size?: number;
  isBinary?: boolean;
  createdAt?: string | null;
  expiresAt?: string | null;
  metadata?: Record<string, unknown>;
}

// Export event types
export * from './events';
