// React hook for WebSocket connection management

import { useEffect, useState, useCallback, useRef } from 'react';
import { EventType } from '../types/events';
import type {
  ConnectionStatus,
  EventHandler,
  WebSocketConfig,
  EventPayload,
} from '../types/events';
import { getWebSocket, initWebSocket } from '../services/websocket';

interface UseWebSocketOptions {
  autoConnect?: boolean;
  onMessage?: EventHandler;
  onStatusChange?: (status: ConnectionStatus) => void;
}

interface UseWebSocketReturn {
  status: ConnectionStatus;
  connect: () => void;
  disconnect: () => void;
  send: (type: string, payload: unknown) => boolean;
  subscribe: (eventType: EventType, handler: EventHandler) => string;
  unsubscribe: (subscriptionId: string) => void;
  isConnected: boolean;
}

/**
 * WebSocket connection management hook
 */
export function useWebSocket(
  config: WebSocketConfig,
  options: UseWebSocketOptions = {}
): UseWebSocketReturn {
  const { autoConnect = true, onMessage, onStatusChange } = options;

  const [status, setStatus] = useState<ConnectionStatus>({
    state: 'disconnected',
    reconnectAttempts: 0,
  });

  const wsRef = useRef(getWebSocket());
  const subscriptionsRef = useRef<Map<string, string>>(new Map());
  const onStatusChangeRef = useRef(onStatusChange);
  const onMessageRef = useRef(onMessage);

  // Update refs when callbacks change
  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
    onMessageRef.current = onMessage;
  });

  // Initialize WebSocket service
  useEffect(() => {
    if (!wsRef.current) {
      wsRef.current = initWebSocket(config);
    }

    return () => {
      // Cleanup on unmount
      const subscriptions = subscriptionsRef.current;
      const ws = wsRef.current;
      if (ws) {
        subscriptions.forEach((subscriptionId) => {
          ws.unsubscribe(subscriptionId);
        });
        subscriptions.clear();
      }
    };
  }, []);

  // Auto-connect if enabled
  useEffect(() => {
    if (autoConnect && wsRef.current) {
      wsRef.current.connect();
    }
  }, [autoConnect]);

  // Subscribe to connection status changes
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;

    const statusCheckInterval = setInterval(() => {
      const currentStatus = ws.getStatus();
      setStatus(currentStatus);

      if (onStatusChangeRef.current) {
        onStatusChangeRef.current(currentStatus);
      }
    }, 1000); // Check every 1 second instead of 100ms

    return () => clearInterval(statusCheckInterval);
  }, []);

  // Subscribe to all messages if onMessage is provided
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || !onMessage) return;

    const subscriptionId = ws.subscribe('MESSAGE_RECEIVED', (payload) => {
      if (onMessageRef.current) {
        onMessageRef.current(payload as EventPayload);
      }
    });

    return () => {
      ws.unsubscribe(subscriptionId);
    };
  }, []);

  const connect = useCallback(() => {
    wsRef.current?.connect();
  }, []);

  const disconnect = useCallback(() => {
    wsRef.current?.disconnect();
  }, []);

  const send = useCallback((type: string, payload: unknown): boolean => {
    return wsRef.current?.send({ type, payload, timestamp: new Date().toISOString() }) ?? false;
  }, []);

  const subscribe = useCallback((eventType: string, handler: EventHandler): string => {
    const ws = wsRef.current;
    if (!ws) {
      console.warn('[useWebSocket] WebSocket service not initialized');
      return '';
    }

    const subscriptionId = ws.subscribe(eventType, handler);
    subscriptionsRef.current.set(subscriptionId, subscriptionId);

    return subscriptionId;
  }, []);

  const unsubscribe = useCallback((subscriptionId: string) => {
    const ws = wsRef.current;
    if (!ws) return;

    ws.unsubscribe(subscriptionId);
    subscriptionsRef.current.delete(subscriptionId);
  }, []);

  return {
    status,
    connect,
    disconnect,
    send,
    subscribe,
    unsubscribe,
    isConnected: status.state === 'connected',
  };
}

export default useWebSocket;
