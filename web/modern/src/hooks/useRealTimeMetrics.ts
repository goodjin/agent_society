// React hook for real-time monitoring metrics

import { useState, useEffect, useCallback } from 'react';
import { useWebSocket } from './useWebSocket';
import { EventType } from '../types/events';
import type { SystemMetricsPayload, SystemAlertPayload } from '../types/events';

interface SystemMetrics {
  timestamp: string;
  cpu: number;
  memory: number;
  activeAgents: number;
  totalMessages: number;
  totalTasks: number;
  successRate: number;
  avgResponseTime: number;
}

interface SystemAlert {
  id: string;
  level: 'info' | 'warning' | 'error' | 'critical';
  message: string;
  timestamp: string;
  source?: string;
}

interface UseRealTimeMetricsOptions {
  enabled?: boolean;
  maxAlerts?: number;
}

interface UseRealTimeMetricsReturn {
  metrics: SystemMetrics | null;
  alerts: SystemAlert[];
  loading: boolean;
  connected: boolean;
  clearAlerts: () => void;
  acknowledgeAlert: (id: string) => void;
}

/**
 * Real-time monitoring metrics hook
 * Automatically updates metrics and alerts when WebSocket events are received
 */
export function useRealTimeMetrics(
  wsUrl: string,
  options: UseRealTimeMetricsOptions = {}
): UseRealTimeMetricsReturn {
  const { enabled = true, maxAlerts = 100 } = options;

  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [alerts, setAlerts] = useState<SystemAlert[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [acknowledgedAlerts, setAcknowledgedAlerts] = useState<Set<string>>(new Set());

  const { isConnected, subscribe, unsubscribe } = useWebSocket(
    { url: wsUrl },
    { autoConnect: enabled }
  );

  // Handle system metrics event
  const handleMetrics = useCallback((payload: unknown) => {
    const data = payload as SystemMetricsPayload;
    setMetrics({
      timestamp: data.timestamp,
      ...data.metrics,
    });
    setLoading(false);
  }, []);

  // Handle system alert event
  const handleAlert = useCallback((payload: unknown) => {
    const data = payload as SystemAlertPayload;
    setAlerts((prev) => {
      const newAlerts = [
        {
          id: data.id,
          level: data.level,
          message: data.message,
          timestamp: data.timestamp,
          source: data.source,
        },
        ...prev,
      ];

      // Keep only the most recent alerts
      return newAlerts.slice(0, maxAlerts);
    });
  }, [maxAlerts]);

  // Handle system status event
  const handleSystemStatus = useCallback((payload: unknown) => {
    const data = payload as { status: string; uptime: number; version: string };
    console.log('[useRealTimeMetrics] System status:', data);
  }, []);

  // Subscribe to metrics and alert events
  useEffect(() => {
    if (!enabled || !isConnected) return;

    setLoading(true);

    const subscriptions = [
      subscribe(EventType.SYSTEM_METRICS, handleMetrics),
      subscribe(EventType.SYSTEM_ALERT, handleAlert),
      subscribe(EventType.SYSTEM_STATUS, handleSystemStatus),
    ];

    return () => {
      subscriptions.forEach((id) => unsubscribe(id));
    };
  }, [enabled, isConnected, subscribe, unsubscribe, handleMetrics, handleAlert, handleSystemStatus]);

  // Clear all alerts
  const clearAlerts = useCallback(() => {
    setAlerts([]);
    setAcknowledgedAlerts(new Set());
  }, []);

  // Acknowledge a specific alert
  const acknowledgeAlert = useCallback((id: string) => {
    setAcknowledgedAlerts((prev) => new Set([...prev, id]));
  }, []);

  // Filter out acknowledged alerts
  const activeAlerts = alerts.filter((alert) => !acknowledgedAlerts.has(alert.id));

  return {
    metrics,
    alerts: activeAlerts,
    loading,
    connected: isConnected,
    clearAlerts,
    acknowledgeAlert,
  };
}

export default useRealTimeMetrics;
