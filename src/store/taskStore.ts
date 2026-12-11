/**
 * Task Store - Manages task-related state
 */

import { create } from 'zustand';
import type { Task, TaskDetail, TaskStatus } from '../frontend/types/task';

interface TaskState {
  // State
  tasks: Task[];
  selectedTaskId: string | null;
  selectedTaskDetail: TaskDetail | null;
  tasksByStatus: Record<TaskStatus, Task[]>;
  loading: boolean;
  error: string | null;

  // Actions
  setTasks: (tasks: Task[]) => void;
  setSelectedTask: (taskId: string | null) => void;
  setSelectedTaskDetail: (detail: TaskDetail | null) => void;
  updateTask: (taskId: string, updates: Partial<Task>) => void;
  addTask: (task: Task) => void;
  removeTask: (taskId: string) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  clearError: () => void;
}

export const useTaskStore = create<TaskState>((set) => ({
  // Initial state
  tasks: [],
  selectedTaskId: null,
  selectedTaskDetail: null,
  tasksByStatus: {
    active: [],
    completed: [],
    terminated: [],
    failed: [],
    pending: [],
  },
  loading: false,
  error: null,

  // Actions
  setTasks: (tasks) =>
    set((state) => {
      const tasksByStatus = {
        active: tasks.filter((t) => t.status === 'active'),
        completed: tasks.filter((t) => t.status === 'completed'),
        terminated: tasks.filter((t) => t.status === 'terminated'),
        failed: tasks.filter((t) => t.status === 'failed'),
        pending: tasks.filter((t) => t.status === 'pending'),
      };
      return { tasks, tasksByStatus };
    }),

  setSelectedTask: (taskId) => set({ selectedTaskId: taskId }),

  setSelectedTaskDetail: (detail) => set({ selectedTaskDetail: detail }),

  updateTask: (taskId, updates) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === taskId ? { ...task, ...updates } : task
      ),
      selectedTaskDetail:
        state.selectedTaskDetail?.id === taskId
          ? { ...state.selectedTaskDetail, ...updates }
          : state.selectedTaskDetail,
    })),

  addTask: (task) =>
    set((state) => ({
      tasks: [...state.tasks, task],
      tasksByStatus: {
        ...state.tasksByStatus,
        [task.status]: [...state.tasksByStatus[task.status], task],
      },
    })),

  removeTask: (taskId) =>
    set((state) => {
      const filteredTasks = state.tasks.filter((task) => task.id !== taskId);
      return {
        tasks: filteredTasks,
        selectedTaskId: state.selectedTaskId === taskId ? null : state.selectedTaskId,
        selectedTaskDetail:
          state.selectedTaskDetail?.id === taskId ? null : state.selectedTaskDetail,
      };
    }),

  setLoading: (loading) => set({ loading }),

  setError: (error) => set({ error }),

  clearError: () => set({ error: null }),
}));
