// @ts-nocheck
/**
 * Message-related type definitions
 */

import type { MessageEnvelope, DelayedMessageEnvelope } from './global.js';

// Re-export common types
export type { MessageEnvelope, DelayedMessageEnvelope };

/**
 * Message send result
 */
export interface SendMessageResult {
  messageId: string;
  scheduledDeliveryTime?: string;
  rejected?: boolean;
  reason?: string;
  interruptionTriggered?: boolean;
}

/**
 * Message send options
 */
export interface MessageSendOptions {
  to: string;
  from: string;
  payload: unknown;
  taskId?: string;
  delayMs?: number | string;
}

/**
 * Message bus options
 */
export interface MessageBusOptions {
  logger?: import('./global.js').Logger;
  getAgentStatus?: (agentId: string) => string;
  isAgentActivelyProcessing?: (agentId: string) => boolean;
  onInterruptionNeeded?: (agentId: string, message: unknown) => void;
  messageStore?: MessageStore;
  processedTracker?: ProcessedMessageTracker;
}

/**
 * Message store interface for persistence
 */
export interface MessageStore {
  save(queues: Record<string, MessageEnvelope[]>, delayedMessages: DelayedMessageEnvelope[]): Promise<void>;
  saveNow(queues: Record<string, MessageEnvelope[]>, delayedMessages: DelayedMessageEnvelope[]): Promise<void>;
  load(): Promise<{ queues: Record<string, MessageEnvelope[]>; delayedMessages: DelayedMessageEnvelope[] }>;
  clear(): Promise<{ ok: boolean; error?: string }>;
  flush(): Promise<void>;
}

/**
 * Processed message tracker interface
 */
export interface ProcessedMessageTracker {
  isProcessed(messageId: string): boolean;
  markProcessed(messageId: string): void;
  clear(): Promise<void>;
  getStats(): { totalProcessed: number };
}

/**
 * Message queue state
 */
export interface MessageQueueState {
  queues: Record<string, MessageEnvelope[]>;
  delayedMessages: DelayedMessageEnvelope[];
  pendingCount: number;
}

/**
 * Message restoration result
 */
export interface MessageRestoreResult {
  restored: number;
  skippedProcessed: number;
  errors: string[];
}

/**
 * Delayed delivery listener
 */
export type DelayedDeliveryListener = (message: MessageEnvelope) => void;

/**
 * Message wait options
 */
export interface MessageWaitOptions {
  timeoutMs?: number;
}

/**
 * Message bus statistics
 */
export interface MessageBusStats {
  pendingMessagesCount: number;
  delayedMessagesCount: number;
  agentsWithPendingMessages: Set<string>;
  queueDepth: Record<string, number>;
}

/**
 * Message priority levels
 */
export enum MessagePriority {
  LOW = 0,
  NORMAL = 1,
  HIGH = 2,
  URGENT = 3
}

/**
 * Priority message envelope
 */
export interface PriorityMessageEnvelope extends MessageEnvelope {
  priority: MessagePriority;
}

/**
 * Message delivery status
 */
export type MessageDeliveryStatus = 'pending' | 'delivered' | 'failed' | 'delayed';

/**
 * Message delivery receipt
 */
export interface MessageDeliveryReceipt {
  messageId: string;
  status: MessageDeliveryStatus;
  deliveredAt?: string;
  scheduledFor?: string;
  error?: string;
}
