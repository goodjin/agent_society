import { useQuery } from '@tanstack/react-query';
import type { Agent } from '../types';

interface AgentFilters {
  status?: 'active' | 'inactive' | 'busy' | 'error';
  role?: string;
  search?: string;
}

interface AgentResponse {
  agents: Agent[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Hook for fetching agents with pagination and filtering
 */
export function useAgents(page = 1, pageSize = 10, filters?: AgentFilters) {

  const queryParams = new URLSearchParams();
  queryParams.append('page', page.toString());
  queryParams.append('pageSize', pageSize.toString());
  if (filters?.status) queryParams.append('status', filters.status);
  if (filters?.role) queryParams.append('role', filters.role);
  if (filters?.search) queryParams.append('search', filters.search);

  return useQuery({
    queryKey: ['agents', page, pageSize, filters],
    queryFn: async (): Promise<AgentResponse> => {
      const response = await fetch(`/api/agents?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error('Failed to fetch agents');
      }
      return response.json();
    },
    staleTime: 30000, // 30 seconds
    gcTime: 300000, // 5 minutes
    retry: 2,
  });
}

/**
 * Hook for fetching a single agent by ID
 */
export function useAgent(id: string) {
  return useQuery({
    queryKey: ['agent', id],
    queryFn: async (): Promise<Agent> => {
      const response = await fetch(`/api/agents/${id}`);
      if (!response.ok) {
        throw new Error('Failed to fetch agent');
      }
      return response.json();
    },
    enabled: !!id,
    staleTime: 60000, // 1 minute
  });
}

/**
 * Hook for fetching agent statistics
 */
export function useAgentStats() {
  return useQuery({
    queryKey: ['agent-stats'],
    queryFn: async () => {
      const response = await fetch('/api/agents/stats');
      if (!response.ok) {
        throw new Error('Failed to fetch agent statistics');
      }
      return response.json();
    },
    staleTime: 60000, // 1 minute
  });
}
