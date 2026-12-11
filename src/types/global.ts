/**
 * Global type definitions for AI Society
 */

/**
 * Logger interface for async logging operations
 */
export interface Logger {
  debug(message: string, data?: unknown): Promise<void>;
  info(message: string, data?: unknown): Promise<void>;
  warn(message: string, data?: unknown): Promise<void>;
  error(message: string, data?: unknown): Promise<void>;
}

/**
 * Module logger factory
 */
export interface ModuleLogger {
  debug(message: string, data?: unknown): Promise<void>;
  info(message: string, data?: unknown): Promise<void>;
  warn(message: string, data?: unknown): Promise<void>;
  error(message: string, data?: unknown): Promise<void>;
}

/**
 * Validation result type
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Generic map entry for serialization
 */
export type MapEntry<K, V> = [K, V];

/**
 * Message envelope with metadata
 */
export interface MessageEnvelope {
  id: string;
  createdAt: string;
  enqueuedAt?: string;
  to: string;
  from: string;
  payload: unknown;
  taskId?: string | null;
}

/**
 * Delayed message envelope
 */
export interface DelayedMessageEnvelope extends MessageEnvelope {
  deliverAt: number;
}


/**
 * Agent compute status
 */
export type AgentComputeStatus =
  | 'idle'
  | 'waiting_llm'
  | 'processing'
  | 'stopping'
  | 'stopped'
  | 'terminating';

/**
 * Agent lifecycle status
 */
export type AgentStatus = 'active' | 'paused' | 'stopped' | 'terminated';

/**
 * Role status
 */
export type RoleStatus = 'active' | 'deleted';

/**
 * Generic error type
 */
export interface ErrorInfo {
  errorType: string;
  message: string;
  timestamp: string;
  [key: string]: unknown;
}

/**
 * Tool call event
 */
export interface ToolCallEvent {
  agentId: string;
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  taskId: string | null;
}

/**
 * LLM retry event
 */
export interface LlmRetryEvent {
  agentId: string;
  attempt: number;
  maxRetries: number;
  delayMs: number;
  errorMessage: string;
  timestamp: string;
}

/**
 * Compute status change event
 */
export interface ComputeStatusChangeEvent {
  agentId: string;
  status: AgentComputeStatus;
  timestamp: string;
}

/**
 * JSON serializable value
 */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * Success result type
 */
export interface SuccessResult<T> {
  ok: true;
  value: T;
}

/**
 * Error result type
 */
export interface ErrorResult<E = Error> {
  ok: false;
  error: E;
}

/**
 * Generic result type (union of success and error)
 */
export type Result<T, E = Error> = SuccessResult<T> | ErrorResult<E>;
