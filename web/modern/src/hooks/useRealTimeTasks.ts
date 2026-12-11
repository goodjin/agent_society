// React hook for real-time task data updates

import { useState, useEffect, useCallback } from 'react';
import { useWebSocket } from './useWebSocket';
import { EventType } from '../types/events';
import type { TaskCreatedPayload, TaskUpdatedPayload, TaskCompletedPayload, TaskFailedPayload } from '../types/events';
import type { Task } from '../types';

interface UseRealTimeTasksOptions {
  enabled?: boolean;
  initialTasks?: Task[];
  filterByAgent?: string;
}

interface UseRealTimeTasksReturn {
  tasks: Task[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  getTaskById: (id: string) => Task | undefined;
}

/**
 * Real-time task data hook
 * Automatically updates task list when WebSocket events are received
 */
export function useRealTimeTasks(
  wsUrl: string,
  options: UseRealTimeTasksOptions = {}
): UseRealTimeTasksReturn {
  const { enabled = true, initialTasks = [], filterByAgent } = options;

  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const { isConnected, subscribe, unsubscribe } = useWebSocket(
    { url: wsUrl },
    { autoConnect: enabled }
  );

  // Filter tasks by agent if specified
  const filteredTasks = filterByAgent
    ? tasks.filter((task) => task.agentName === filterByAgent)
    : tasks;

  // Handle task created event
  const handleTaskCreated = useCallback((payload: unknown) => {
    const data = payload as TaskCreatedPayload;
    const newTask: Task = {
      id: data.task.id,
      name: data.task.name,
      description: data.task.description,
      status: data.task.status as Task['status'],
      agentName: data.task.agentName,
      createdAt: new Date(data.task.createdAt),
      updatedAt: new Date(),
      progress: undefined,
    };
    setTasks((prev) => [...prev, newTask]);
  }, []);

  // Handle task updated event
  const handleTaskUpdated = useCallback((payload: unknown) => {
    const data = payload as TaskUpdatedPayload;
    setTasks((prev) =>
      prev.map((task) =>
        task.id === data.id ? { ...task, ...data.changes } as Task : task
      )
    );
  }, []);

  // Handle task completed event
  const handleTaskCompleted = useCallback((payload: unknown) => {
    const data = payload as TaskCompletedPayload;
    setTasks((prev) =>
      prev.map((task) =>
        task.id === data.id
          ? { ...task, status: 'completed' as const, updatedAt: new Date(data.completedAt) }
          : task
      )
    );
  }, []);

  // Handle task failed event
  const handleTaskFailed = useCallback((payload: unknown) => {
    const data = payload as TaskFailedPayload;
    setTasks((prev) =>
      prev.map((task) =>
        task.id === data.id
          ? { ...task, status: 'failed' as const, updatedAt: new Date(data.failedAt) }
          : task
      )
    );
  }, []);

  // Handle task deleted event
  const handleTaskDeleted = useCallback((payload: unknown) => {
    const data = payload as { id: string };
    setTasks((prev) => prev.filter((task) => task.id !== data.id));
  }, []);

  // Subscribe to task events
  useEffect(() => {
    if (!enabled || !isConnected) return;

    const subscriptions = [
      subscribe(EventType.TASK_CREATED, handleTaskCreated),
      subscribe(EventType.TASK_UPDATED, handleTaskUpdated),
      subscribe(EventType.TASK_COMPLETED, handleTaskCompleted),
      subscribe(EventType.TASK_FAILED, handleTaskFailed),
      subscribe(EventType.TASK_DELETED, handleTaskDeleted),
    ];

    return () => {
      subscriptions.forEach((id) => unsubscribe(id));
    };
  }, [enabled, isConnected, subscribe, unsubscribe, handleTaskCreated, handleTaskUpdated, handleTaskCompleted, handleTaskFailed, handleTaskDeleted]);

  // Refresh function to manually reload tasks
  const refresh = useCallback(() => {
    setLoading(true);
    setError(null);

    // This would typically make an API call to fetch tasks
    // For now, we just reset loading state
    setTimeout(() => {
      setLoading(false);
    }, 500);
  }, []);

  // Get task by ID helper
  const getTaskById = useCallback(
    (id: string): Task | undefined => {
      return tasks.find((task) => task.id === id);
    },
    [tasks]
  );

  return {
    tasks: filteredTasks,
    loading,
    error,
    refresh,
    getTaskById,
  };
}

export default useRealTimeTasks;
