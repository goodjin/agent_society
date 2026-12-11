import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Task } from '../types';
import { tasksApi } from '../services/api';

interface CreateTaskData {
  title: string;
  description: string;
  assignee?: string;
  priority?: 'low' | 'medium' | 'high';
  dueDate?: string;
}

interface UpdateTaskData {
  id: string;
  title?: string;
  description?: string;
  status?: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';
  assignee?: string;
  priority?: 'low' | 'medium' | 'high';
  progress?: number;
  dueDate?: string;
}

/**
 * Hook for task mutations (create, update, delete, cancel, retry)
 */
export function useTaskMutations() {
  const queryClient = useQueryClient();

  /**
   * Create a new task
   */
  const createTask = useMutation({
    mutationFn: async (data: CreateTaskData): Promise<Task> => {
      const response = await fetch('/api/tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create task');
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task-stats'] });
      queryClient.invalidateQueries({ queryKey: ['recent-tasks'] });
    },
  });

  /**
   * Update an existing task
   */
  const updateTask = useMutation({
    mutationFn: async (data: UpdateTaskData): Promise<Task> => {
      const { id, ...updateData } = data;
      const response = await fetch(`/api/tasks/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updateData),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update task');
      }

      return response.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['task-stats'] });
    },
  });

  /**
   * Delete a task
   */
  const deleteTask = useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const response = await fetch(`/api/tasks/${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete task');
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      if (typeof variables === 'string') {
        queryClient.invalidateQueries({ queryKey: ['task', variables] });
      }
    },
  });

  /**
   * Cancel a task
   */
  const cancelTask = useMutation({
    mutationFn: async (id: string): Promise<Task> => {
      const response = await tasksApi.cancel(id);
      if (!response.success || !response.data?.task) {
        throw new Error(response.error || 'Failed to cancel task');
      }
      return response.data.task;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', variables] });
      queryClient.invalidateQueries({ queryKey: ['task-stats'] });
    },
  });

  const pauseTask = useMutation({
    mutationFn: async (id: string): Promise<Task> => {
      const response = await tasksApi.pause(id);
      if (!response.success || !response.data?.task) {
        throw new Error(response.error || 'Failed to pause task');
      }
      return response.data.task;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', variables] });
      queryClient.invalidateQueries({ queryKey: ['task-stats'] });
    },
  });

  const resumeTask = useMutation({
    mutationFn: async (id: string): Promise<Task> => {
      const response = await tasksApi.resume(id);
      if (!response.success || !response.data?.task) {
        throw new Error(response.error || 'Failed to resume task');
      }
      return response.data.task;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', variables] });
      queryClient.invalidateQueries({ queryKey: ['task-stats'] });
    },
  });

  /**
   * Retry a failed task
   */
  const retryTask = useMutation({
    mutationFn: async (id: string): Promise<Task> => {
      const response = await tasksApi.retry(id);
      if (!response.success || !response.data?.task) {
        throw new Error(response.error || 'Failed to retry task');
      }
      return response.data.task;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', variables] });
      queryClient.invalidateQueries({ queryKey: ['task-stats'] });
    },
  });

  /**
   * Assign task to an agent
   */
  const assignTask = useMutation({
    mutationFn: async ({
      taskId,
      agentId,
    }: {
      taskId: string;
      agentId: string;
    }): Promise<Task> => {
      const response = await fetch(`/api/tasks/${taskId}/assign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ agentId }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to assign task');
      }

      return response.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', variables.taskId] });
    },
  });

  return {
    createTask,
    updateTask,
    deleteTask,
    cancelTask,
    pauseTask,
    resumeTask,
    retryTask,
    assignTask,
  };
}
