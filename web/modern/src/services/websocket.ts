// WebSocket service for real-time communication

import type {
  WSMessage,
  ConnectionState,
  ConnectionStatus,
  EventHandler,
  EventSubscription,
  WebSocketConfig,
  EventPayload,
} from '../types/events';
import { EventType } from '../types/events';

class WebSocketService {
  private ws: WebSocket | null = null;
  private config: WebSocketConfig;
  private status: ConnectionStatus;
  private subscriptions: Map<string, EventSubscription[]>;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  private messageQueue: WSMessage[];
  private isManualClose: boolean;

  constructor(config: WebSocketConfig) {
    this.config = {
      reconnectInterval: 3000,
      maxReconnectAttempts: 10,
      heartbeatInterval: 30000,
      ...config,
    };

    this.status = {
      state: 'disconnected',
      reconnectAttempts: 0,
    };

    this.subscriptions = new Map();
    this.messageQueue = [];
    this.isManualClose = false;
  }

  /**
   * Connect to WebSocket server
   */
  connect(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      console.warn('[WebSocket] Already connected');
      return;
    }

    this.updateStatus('connecting');
    this.isManualClose = false;

    try {
      this.ws = new WebSocket(this.config.url, this.config.protocols);

      this.ws.onopen = this.handleOpen.bind(this);
      this.ws.onclose = this.handleClose.bind(this);
      this.ws.onerror = this.handleError.bind(this);
      this.ws.onmessage = this.handleMessage.bind(this);
    } catch (error) {
      console.error('[WebSocket] Connection error:', error);
      this.handleErrorEvent(error instanceof Error ? error.message : 'Unknown error');
    }
  }

  /**
   * Disconnect from WebSocket server
   */
  disconnect(): void {
    this.isManualClose = true;
    this.clearReconnectTimeout();
    this.clearHeartbeat();

    if (this.ws) {
      this.ws.close(1000, 'Client disconnecting');
      this.ws = null;
    }

    this.updateStatus('disconnected');
  }

  /**
   * Send message through WebSocket
   */
  send(message: WSMessage): boolean {
    if (!this.isConnected()) {
      console.warn('[WebSocket] Cannot send message: not connected');
      this.messageQueue.push(message);
      return false;
    }

    try {
      this.ws!.send(JSON.stringify(message));
      return true;
    } catch (error) {
      console.error('[WebSocket] Send error:', error);
      return false;
    }
  }

  /**
   * Subscribe to event type
   */
  subscribe(eventType: string, handler: EventHandler): string {
    const subscriptionId = `${eventType}-${Date.now()}-${Math.random()}`;

    const subscription: EventSubscription = {
      eventType: eventType as any,
      handler,
      id: subscriptionId,
    };

    if (!this.subscriptions.has(eventType)) {
      this.subscriptions.set(eventType, []);
    }

    this.subscriptions.get(eventType)!.push(subscription);

    return subscriptionId;
  }

  /**
   * Unsubscribe from event
   */
  unsubscribe(subscriptionId: string): void {
    for (const [eventType, subscriptions] of this.subscriptions.entries()) {
      const index = subscriptions.findIndex((sub) => sub.id === subscriptionId);
      if (index !== -1) {
        subscriptions.splice(index, 1);
        if (subscriptions.length === 0) {
          this.subscriptions.delete(eventType);
        }
        break;
      }
    }
  }

  /**
   * Unsubscribe all handlers for an event type
   */
  unsubscribeAll(eventType: string): void {
    this.subscriptions.delete(eventType);
  }

  /**
   * Get current connection status
   */
  getStatus(): ConnectionStatus {
    return { ...this.status };
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.status.state === 'connected';
  }

  /**
   * Handle WebSocket open event
   */
  private handleOpen(): void {
    console.log('[WebSocket] Connected');
    this.updateStatus('connected');
    this.status.reconnectAttempts = 0;
    this.startHeartbeat();
    this.flushMessageQueue();
  }

  /**
   * Handle WebSocket close event
   */
  private handleClose(event: CloseEvent): void {
    console.log('[WebSocket] Closed:', event.code, event.reason);
    this.clearHeartbeat();

    if (this.isManualClose) {
      this.updateStatus('disconnected');
    } else {
      this.updateStatus('reconnecting');
      this.scheduleReconnect();
    }

    this.notifySubscribers('CONNECTION_CLOSED', {
      code: event.code,
      reason: event.reason,
    });
  }

  /**
   * Handle WebSocket error event
   */
  private handleError(event: Event): void {
    console.error('[WebSocket] Error:', event);
    this.handleErrorEvent('WebSocket connection error');
  }

  /**
   * Handle incoming message
   */
  private handleMessage(event: MessageEvent): void {
    try {
      const message: WSMessage = JSON.parse(event.data);
      this.notifySubscribers(message.type as keyof typeof EventType, message.payload);
    } catch (error) {
      console.error('[WebSocket] Message parse error:', error);
    }
  }

  /**
   * Notify all subscribers of an event
   */
  private notifySubscribers(eventType: string, payload: unknown): void {
    const subscriptions = this.subscriptions.get(eventType);
    if (subscriptions) {
      subscriptions.forEach((subscription) => {
        try {
          subscription.handler(payload as EventPayload);
        } catch (error) {
          console.error('[WebSocket] Handler error:', error);
        }
      });
    }
  }

  /**
   * Handle connection error
   */
  private handleErrorEvent(message: string): void {
    this.updateStatus('error', message);
    this.notifySubscribers('CONNECTION_ERROR', {
      message,
      retryable: !this.isManualClose,
    });
  }

  /**
   * Schedule reconnection attempt
   */
  private scheduleReconnect(): void {
    if (
      this.status.reconnectAttempts >= (this.config.maxReconnectAttempts || 10)
    ) {
      console.error('[WebSocket] Max reconnect attempts reached');
      this.updateStatus('error', 'Max reconnect attempts reached');
      return;
    }

    this.clearReconnectTimeout();

    this.reconnectTimeout = setTimeout(() => {
      console.log(`[WebSocket] Reconnect attempt ${this.status.reconnectAttempts + 1}`);
      this.status.reconnectAttempts++;
      this.connect();
    }, this.config.reconnectInterval);
  }

  /**
   * Start heartbeat
   */
  private startHeartbeat(): void {
    this.clearHeartbeat();

    this.heartbeatInterval = setInterval(() => {
      if (this.isConnected()) {
        this.send({
          type: 'ping',
          payload: { timestamp: Date.now() },
        });
      }
    }, this.config.heartbeatInterval);
  }

  /**
   * Clear heartbeat
   */
  private clearHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  /**
   * Clear reconnect timeout
   */
  private clearReconnectTimeout(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  /**
   * Flush queued messages
   */
  private flushMessageQueue(): void {
    while (this.messageQueue.length > 0 && this.isConnected()) {
      const message = this.messageQueue.shift();
      if (message) {
        this.send(message);
      }
    }
  }

  /**
   * Update connection status
   */
  private updateStatus(state: ConnectionState, error?: string): void {
    this.status.state = state;
    this.status.lastError = error;

    if (state === 'connected') {
      this.status.connectedAt = new Date();
    }
  }
}

// Singleton instance
let wsService: WebSocketService | null = null;

/**
 * Initialize WebSocket service
 */
export function initWebSocket(config: WebSocketConfig): WebSocketService {
  if (!wsService) {
    wsService = new WebSocketService(config);
  }
  return wsService;
}

/**
 * Get WebSocket service instance
 */
export function getWebSocket(): WebSocketService | null {
  return wsService;
}

/**
 * Cleanup WebSocket service
 */
export function cleanupWebSocket(): void {
  if (wsService) {
    wsService.disconnect();
    wsService = null;
  }
}

export { WebSocketService };
