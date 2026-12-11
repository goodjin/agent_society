import { useQuery } from '@tanstack/react-query';
import type { Task } from '../types';

interface TaskFilters {
  status?: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';
  assignee?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}

interface TaskResponse {
  tasks: Task[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Hook for fetching tasks with pagination and filtering
 */
export function useTasks(page = 1, pageSize = 10, filters?: TaskFilters) {
  const queryParams = new URLSearchParams();
  queryParams.append('page', page.toString());
  queryParams.append('pageSize', pageSize.toString());
  if (filters?.status) queryParams.append('status', filters.status);
  if (filters?.assignee) queryParams.append('assignee', filters.assignee);
  if (filters?.search) queryParams.append('search', filters.search);
  if (filters?.dateFrom) queryParams.append('dateFrom', filters.dateFrom);
  if (filters?.dateTo) queryParams.append('dateTo', filters.dateTo);

  return useQuery({
    queryKey: ['tasks', page, pageSize, filters],
    queryFn: async (): Promise<TaskResponse> => {
      const response = await fetch(`/api/tasks?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error('Failed to fetch tasks');
      }
      return response.json();
    },
    staleTime: 30000, // 30 seconds
    gcTime: 300000, // 5 minutes
    retry: 2,
  });
}

/**
 * Hook for fetching a single task by ID
 */
export function useTask(id: string) {
  return useQuery({
    queryKey: ['task', id],
    queryFn: async (): Promise<Task> => {
      const response = await fetch(`/api/tasks/${id}`);
      if (!response.ok) {
        throw new Error('Failed to fetch task');
      }
      return response.json();
    },
    enabled: !!id,
    staleTime: 60000, // 1 minute
  });
}

/**
 * Hook for fetching task statistics
 */
export function useTaskStats() {
  return useQuery({
    queryKey: ['task-stats'],
    queryFn: async () => {
      const response = await fetch('/api/tasks/stats');
      if (!response.ok) {
        throw new Error('Failed to fetch task statistics');
      }
      return response.json();
    },
    staleTime: 60000, // 1 minute
  });
}

/**
 * Hook for fetching recent tasks
 */
export function useRecentTasks(limit = 5) {
  return useQuery({
    queryKey: ['recent-tasks', limit],
    queryFn: async (): Promise<Task[]> => {
      const response = await fetch(`/api/tasks/recent?limit=${limit}`);
      if (!response.ok) {
        throw new Error('Failed to fetch recent tasks');
      }
      return response.json();
    },
    staleTime: 30000, // 30 seconds
  });
}
