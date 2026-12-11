// React hook for real-time agent data updates

import { useState, useEffect, useCallback } from 'react';
import { useWebSocket } from './useWebSocket';
import { EventType } from '../types/events';
import type { AgentCreatedPayload, AgentUpdatedPayload, AgentStatusChangedPayload } from '../types/events';
import type { Agent } from '../types/agent';

interface UseRealTimeAgentsOptions {
  enabled?: boolean;
  initialAgents?: Agent[];
}

interface UseRealTimeAgentsReturn {
  agents: Agent[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/**
 * Real-time agent data hook
 * Automatically updates agent list when WebSocket events are received
 */
export function useRealTimeAgents(
  wsUrl: string,
  options: UseRealTimeAgentsOptions = {}
): UseRealTimeAgentsReturn {
  const { enabled = true, initialAgents = [] } = options;

  const [agents, setAgents] = useState<Agent[]>(initialAgents);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const { isConnected, subscribe, unsubscribe } = useWebSocket(
    { url: wsUrl },
    { autoConnect: enabled }
  );

  // Handle agent created event
  const handleAgentCreated = useCallback((payload: unknown) => {
    const data = payload as AgentCreatedPayload;
    const newAgent: Agent = {
      ...data.agent,
      messageCount: 0,
      lastActiveTime: data.agent.createdAt,
    } as Agent;
    setAgents((prev) => [...prev, newAgent]);
  }, []);

  // Handle agent updated event
  const handleAgentUpdated = useCallback((payload: unknown) => {
    const data = payload as AgentUpdatedPayload;
    setAgents((prev) =>
      prev.map((agent) =>
        agent.id === data.id ? { ...agent, ...data.changes } as Agent : agent
      )
    );
  }, []);

  // Handle agent status changed event
  const handleAgentStatusChanged = useCallback((payload: unknown) => {
    const data = payload as AgentStatusChangedPayload;
    setAgents((prev) =>
      prev.map((agent) =>
        agent.id === data.id ? { ...agent, status: data.newStatus as any } : agent
      )
    );
  }, []);

  // Handle agent deleted event
  const handleAgentDeleted = useCallback((payload: unknown) => {
    const data = payload as { id: string };
    setAgents((prev) => prev.filter((agent) => agent.id !== data.id));
  }, []);

  // Subscribe to agent events
  useEffect(() => {
    if (!enabled || !isConnected) return;

    const subscriptions = [
      subscribe(EventType.AGENT_CREATED, handleAgentCreated),
      subscribe(EventType.AGENT_UPDATED, handleAgentUpdated),
      subscribe(EventType.AGENT_STATUS_CHANGED, handleAgentStatusChanged),
      subscribe(EventType.AGENT_DELETED, handleAgentDeleted),
    ];

    return () => {
      subscriptions.forEach((id) => unsubscribe(id));
    };
  }, [enabled, isConnected, subscribe, unsubscribe, handleAgentCreated, handleAgentUpdated, handleAgentStatusChanged, handleAgentDeleted]);

  // Refresh function to manually reload agents
  const refresh = useCallback(() => {
    setLoading(true);
    setError(null);

    // This would typically make an API call to fetch agents
    // For now, we just reset loading state
    setTimeout(() => {
      setLoading(false);
    }, 500);
  }, []);

  return {
    agents,
    loading,
    error,
    refresh,
  };
}

export default useRealTimeAgents;
