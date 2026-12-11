/**
 * Message-related type definitions for frontend
 */

import type { MessageEnvelope } from '../../types';

/**
 * Message direction
 */
export type MessageDirection = 'inbound' | 'outbound';

/**
 * Message status
 */
export type MessageStatus = 'pending' | 'delivered' | 'failed' | 'delayed';

/**
 * Message with additional metadata
 */
export interface Message extends MessageEnvelope {
  direction?: MessageDirection;
  status?: MessageStatus;
  error?: string;
}

/**
 * Message send result
 */
export interface MessageSendResult {
  messageId: string;
  scheduledDeliveryTime?: string;
  rejected?: boolean;
  reason?: string;
  interruptionTriggered?: boolean;
}

/**
 * Message send input
 */
export interface SendMessageInput {
  to: string;
  payload: unknown;
  taskId?: string;
  delayMs?: number;
}

/**
 * Message queue state
 */
export interface MessageQueueState {
  queues: Record<string, MessageEnvelope[]>;
  pendingCount: number;
  delayedMessagesCount: number;
}

/**
 * Message delivery receipt
 */
export interface MessageDeliveryReceipt {
  messageId: string;
  status: MessageStatus;
  deliveredAt?: string;
  scheduledFor?: string;
  error?: string;
}
