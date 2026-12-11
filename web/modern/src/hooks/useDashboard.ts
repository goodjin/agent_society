import { useQuery } from '@tanstack/react-query';
import { logsApi } from '../services/api';

export function useLogs(limit = 300, autoRefresh = true) {
  return useQuery({
    queryKey: ['system-logs', limit],
    queryFn: async () => {
      const response = await fetch(`/api/system/logs?limit=${limit}`);
      if (!response.ok) {
        throw new Error('Failed to fetch system logs');
      }
      return response.json();
    },
    refetchInterval: autoRefresh ? 5000 : false,
  });
}

export function useAgentSessionLogs(
  filters: {
    agentId?: string;
    taskId?: string;
    search?: string;
    limit?: string;
  } = {}
) {
  return useQuery({
    queryKey: ['agent-session-logs', filters],
    queryFn: async () => {
      const response = await logsApi.getAgentSessions(filters);
      if (!response.success || !response.data) {
        throw new Error(response.error || 'Failed to fetch agent session logs');
      }
      return response.data;
    },
  });
}

export function useAgentSessionLogDetail(sessionId?: string) {
  return useQuery({
    queryKey: ['agent-session-log-detail', sessionId],
    enabled: Boolean(sessionId),
    queryFn: async () => {
      if (!sessionId) {
        throw new Error('Missing session id');
      }
      const response = await logsApi.getAgentSessionDetail(sessionId);
      if (!response.success || !response.data) {
        throw new Error(
          response.error || 'Failed to fetch agent session log detail'
        );
      }
      return response.data;
    },
  });
}
