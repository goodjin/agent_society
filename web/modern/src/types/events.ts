// WebSocket and real-time event type definitions

/**
 * WebSocket connection states
 */
export type ConnectionState =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'reconnecting'
  | 'error';

/**
 * Base WebSocket message structure
 */
export interface WSMessage {
  type: string;
  payload: unknown;
  timestamp?: string;
  id?: string;
}

/**
 * Event types for WebSocket messages
 */
export const EventType = {
  // Agent events
  AGENT_CREATED: 'agent:created',
  AGENT_UPDATED: 'agent:updated',
  AGENT_DELETED: 'agent:deleted',
  AGENT_STATUS_CHANGED: 'agent:status_changed',

  // Task events
  TASK_CREATED: 'task:created',
  TASK_UPDATED: 'task:updated',
  TASK_DELETED: 'task:deleted',
  TASK_COMPLETED: 'task:completed',
  TASK_FAILED: 'task:failed',

  // Message events
  MESSAGE_SENT: 'message:sent',
  MESSAGE_RECEIVED: 'message:received',
  MESSAGE_PROCESSED: 'message:processed',

  // System events
  SYSTEM_METRICS: 'system:metrics',
  SYSTEM_ALERT: 'system:alert',
  SYSTEM_STATUS: 'system:status',

  // Connection events
  CONNECTION_ESTABLISHED: 'connection:established',
  CONNECTION_CLOSED: 'connection:closed',
  CONNECTION_ERROR: 'connection:error',

  // Conversation events
  CONVERSATION_CREATED: 'conversation:created',
  CONVERSATION_UPDATED: 'conversation:updated',
  CONVERSATION_DELETED: 'conversation:deleted',

  // Artifact events
  ARTIFACT_CREATED: 'artifact:created',
  ARTIFACT_UPDATED: 'artifact:updated',
  ARTIFACT_DELETED: 'artifact:deleted',
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];

/**
 * Agent event payloads
 */
export interface AgentCreatedPayload {
  agent: {
    id: string;
    name: string;
    role: string;
    status: string;
    capabilities: string[];
    createdAt: string;
  };
}

export interface AgentUpdatedPayload {
  id: string;
  changes: Partial<{
    name: string;
    role: string;
    status: string;
    capabilities: string[];
  }>;
}

export interface AgentStatusChangedPayload {
  id: string;
  oldStatus: string;
  newStatus: string;
  timestamp: string;
}

/**
 * Task event payloads
 */
export interface TaskCreatedPayload {
  task: {
    id: string;
    name: string;
    description: string;
    objective?: string;
    status: string;
    agentName?: string;
    customName?: string;
    createdAt: string;
  };
}

export interface TaskUpdatedPayload {
  id: string;
  changes: Partial<{
    name: string;
    description: string;
    status: string;
    progress: {
      percentage?: number;
      currentItem?: string;
      totalItems?: number;
      completedItems?: number;
    };
  }>;
}

export interface TaskCompletedPayload {
  id: string;
  result?: unknown;
  completedAt: string;
}

export interface TaskFailedPayload {
  id: string;
  error: string;
  failedAt: string;
}

/**
 * Message event payloads
 */
export interface MessageSentPayload {
  id: string;
  agentId: string;
  content: string;
  timestamp: string;
  taskId?: string;  // 任务 ID
}

export interface MessageReceivedPayload {
  id: string;
  senderId: string;
  content: string;
  timestamp: string;
  taskId?: string;  // 任务 ID
}

/**
 * System event payloads
 */
export interface SystemMetricsPayload {
  timestamp: string;
  metrics: {
    cpu: number;
    memory: number;
    activeAgents: number;
    totalMessages: number;
    totalTasks: number;
    successRate: number;
    avgResponseTime: number;
  };
}

export interface SystemAlertPayload {
  id: string;
  level: 'info' | 'warning' | 'error' | 'critical';
  message: string;
  timestamp: string;
  source?: string;
}

export interface SystemStatusPayload {
  status: 'healthy' | 'degraded' | 'down';
  uptime: number;
  version: string;
}

/**
 * Conversation event payloads
 */
export interface ConversationCreatedPayload {
  conversation: {
    id: string;
    title: string;
    participants: string[];
    createdAt: string;
  };
}

export interface ConversationUpdatedPayload {
  id: string;
  changes: Partial<{
    title: string;
    status: string;
  }>;
}

/**
 * Artifact event payloads
 */
export interface ArtifactCreatedPayload {
  artifact: {
    id: string;
    name: string;
    type: string;
    size: number;
    createdAt: string;
  };
}

export interface ArtifactUpdatedPayload {
  id: string;
  changes: Partial<{
    name: string;
    content: string;
  }>;
}

/**
 * Connection event payloads
 */
export interface ConnectionEstablishedPayload {
  sessionId: string;
  serverTime: string;
}

export interface ConnectionClosedPayload {
  code: number;
  reason?: string;
}

export interface ConnectionErrorPayload {
  message: string;
  code?: string;
  retryable: boolean;
}

/**
 * Union type of all event payloads
 */
export type EventPayload =
  | AgentCreatedPayload
  | AgentUpdatedPayload
  | AgentStatusChangedPayload
  | TaskCreatedPayload
  | TaskUpdatedPayload
  | TaskCompletedPayload
  | TaskFailedPayload
  | MessageSentPayload
  | MessageReceivedPayload
  | SystemMetricsPayload
  | SystemAlertPayload
  | SystemStatusPayload
  | ConversationCreatedPayload
  | ConversationUpdatedPayload
  | ArtifactCreatedPayload
  | ArtifactUpdatedPayload
  | ConnectionEstablishedPayload
  | ConnectionClosedPayload
  | ConnectionErrorPayload;

/**
 * Typed event message
 */
export interface TypedWSMessage<T extends EventType> extends WSMessage {
  type: T;
  payload: EventPayload;
}

/**
 * Event handler type
 */
export type EventHandler<T = EventPayload> = (payload: T) => void;

/**
 * Event subscription
 */
export interface EventSubscription {
  eventType: EventType;
  handler: EventHandler;
  id: string;
}

/**
 * WebSocket configuration
 */
export interface WebSocketConfig {
  url: string;
  reconnectInterval?: number;
  maxReconnectAttempts?: number;
  heartbeatInterval?: number;
  protocols?: string | string[];
}

/**
 * Connection status
 */
export interface ConnectionStatus {
  state: ConnectionState;
  connectedAt?: Date;
  lastError?: string;
  reconnectAttempts: number;
  sessionId?: string;
}
