/**
 * Task Service
 * Handles all task-related API calls
 */

import { apiClient } from './api';
import type {
  Task,
  TaskDetail,
  CreateTaskInput,
  ResendTaskInput,
  TaskStatus,
} from '../types';

/**
 * Task service endpoints
 */
const TASK_ENDPOINTS = {
  LIST_TASKS: '/tasks',
  GET_TASK: (id: string) => `/tasks/${id}`,
  CREATE_TASK: '/tasks',
  RESEND_TASK: (id: string) => `/tasks/${id}/resend`,
  CANCEL_TASK: (id: string) => `/tasks/${id}/cancel`,
  DELETE_TASK: (id: string) => `/tasks/${id}`,
};

/**
 * Get all tasks
 */
export async function listTasks(params?: {
  status?: TaskStatus;
  limit?: number;
  offset?: number;
}): Promise<Task[]> {
  const response = await apiClient.get<{ tasks: Task[] }>(TASK_ENDPOINTS.LIST_TASKS, { params });
  // Handle both wrapped response { tasks: [...] } and direct array response
  if (!response.data) return [];
  if (Array.isArray(response.data)) return response.data as unknown as Task[];
  return response.data.tasks || [];
}

/**
 * Get a single task by ID
 */
export async function getTask(taskId: string): Promise<TaskDetail> {
  const response = await apiClient.get<TaskDetail>(TASK_ENDPOINTS.GET_TASK(taskId));
  return response.data as TaskDetail;
}

/**
 * Create a new task
 */
export async function createTask(input: CreateTaskInput): Promise<Task> {
  const response = await apiClient.post<Task>(TASK_ENDPOINTS.CREATE_TASK, input);
  return response.data as Task;
}

/**
 * Resend a task with additional prompt
 */
export async function resendTask(taskId: string, input: ResendTaskInput): Promise<{
  success: boolean;
  messageId: string;
  message: string;
}> {
  const response = await apiClient.post<{
    success: boolean;
    messageId: string;
    message: string;
  }>(TASK_ENDPOINTS.RESEND_TASK(taskId), input);
  return response.data as {
    success: boolean;
    messageId: string;
    message: string;
  };
}

/**
 * Cancel a task
 */
export async function cancelTask(taskId: string): Promise<{
  success: boolean;
  message: string;
}> {
  const response = await apiClient.post<{
    success: boolean;
    message: string;
  }>(TASK_ENDPOINTS.CANCEL_TASK(taskId), {});
  return response.data as {
    success: boolean;
    message: string;
  };
}

/**
 * Delete a task
 */
export async function deleteTask(taskId: string): Promise<{
  success: boolean;
  message: string;
}> {
  const response = await apiClient.delete<{
    success: boolean;
    message: string;
  }>(TASK_ENDPOINTS.DELETE_TASK(taskId));
  return response.data as {
    success: boolean;
    message: string;
  };
}

/**
 * Get data directories
 */
export async function getDataDirs(): Promise<Array<{
  id: string;
  name: string;
  description: string;
  path: string;
}>> {
  const response = await apiClient.get<{
    dataDirs: Array<{
      id: string;
      name: string;
      description: string;
      path: string;
    }>;
  }>('/config/datadirs');
  // Handle both wrapped response { dataDirs: [...] } and direct array response
  if (!response.data) return [];
  if (Array.isArray(response.data)) return response.data as unknown as Array<{
    id: string;
    name: string;
    description: string;
    path: string;
  }>;
  return response.data.dataDirs || [];
}

/**
 * Task service object
 */
export const taskService = {
  listTasks,
  getTask,
  createTask,
  resendTask,
  cancelTask,
  deleteTask,
  getDataDirs,
};
