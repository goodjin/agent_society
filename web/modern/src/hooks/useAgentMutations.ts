import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '../types';
import { agentsApi } from '../services/api';

interface CreateAgentData {
  name: string;
  role: string;
  capabilities: string[];
  config?: Record<string, unknown>;
}

interface UpdateAgentData {
  id: string;
  name?: string;
  role?: string;
  capabilities?: string[];
  config?: Record<string, unknown>;
}

/**
 * Hook for agent mutations (create, update, delete)
 */
export function useAgentMutations() {
  const queryClient = useQueryClient();

  /**
   * Create a new agent
   */
  const createAgent = useMutation({
    mutationFn: async (data: CreateAgentData): Promise<Agent> => {
      const response = await fetch('/api/agents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create agent');
      }

      return response.json();
    },
    onSuccess: () => {
      // Invalidate and refetch agents queries
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      queryClient.invalidateQueries({ queryKey: ['agent-stats'] });
    },
  });

  /**
   * Update an existing agent
   */
  const updateAgent = useMutation({
    mutationFn: async (data: UpdateAgentData): Promise<Agent> => {
      const { id, ...updateData } = data;
      const response = await fetch(`/api/agents/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updateData),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update agent');
      }

      return response.json();
    },
    onSuccess: (_data, variables) => {
      // Invalidate agents queries and specific agent query
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      queryClient.invalidateQueries({ queryKey: ['agent', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['agent-stats'] });
    },
  });

  /**
   * Delete an agent
   */
  const deleteAgent = useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const response = await fetch(`/api/agents/${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete agent');
      }
    },
    onSuccess: (_, id) => {
      // Invalidate agents queries and remove specific agent from cache
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      queryClient.invalidateQueries({ queryKey: ['agent', id] });
      queryClient.invalidateQueries({ queryKey: ['agent-stats'] });
    },
  });

  /**
   * Start an agent
   */
  const startAgent = useMutation({
    mutationFn: async (id: string): Promise<Agent> => {
      const response = await agentsApi.resume(id);
      if (!response.success) {
        throw new Error(response.error || 'Failed to resume agent');
      }
      return { id } as Agent;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      queryClient.invalidateQueries({ queryKey: ['agent', variables] });
      queryClient.invalidateQueries({ queryKey: ['agent-stats'] });
    },
  });

  /**
   * Stop an agent
   */
  const stopAgent = useMutation({
    mutationFn: async (id: string): Promise<Agent> => {
      const response = await agentsApi.pause(id);
      if (!response.success) {
        throw new Error(response.error || 'Failed to pause agent');
      }
      return { id } as Agent;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      queryClient.invalidateQueries({ queryKey: ['agent', variables] });
      queryClient.invalidateQueries({ queryKey: ['agent-stats'] });
    },
  });

  const terminateAgent = useMutation({
    mutationFn: async (id: string): Promise<Agent> => {
      const response = await agentsApi.terminate(id);
      if (!response.success) {
        throw new Error(response.error || 'Failed to terminate agent');
      }
      return { id } as Agent;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      queryClient.invalidateQueries({ queryKey: ['agent', variables] });
      queryClient.invalidateQueries({ queryKey: ['agent-stats'] });
    },
  });

  return {
    createAgent,
    updateAgent,
    deleteAgent,
    startAgent,
    stopAgent,
    pauseAgent: stopAgent,
    resumeAgent: startAgent,
    terminateAgent,
  };
}
