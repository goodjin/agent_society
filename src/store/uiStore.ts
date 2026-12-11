/**
 * UI Store - Manages UI-related state
 */

import { create } from 'zustand';

/**
 * Sidebar state
 */
export type SidebarPanel = 'agents' | 'tasks' | 'artifacts' | 'monitoring' | 'settings' | null;

/**
 * Theme mode
 */
export type ThemeMode = 'light' | 'dark' | 'auto';

/**
 * View mode
 */
export type ViewMode = 'grid' | 'list' | 'tree';

interface UIState {
  // Sidebar state
  sidebarOpen: boolean;
  sidebarPanel: SidebarPanel;
  sidebarWidth: number;

  // Theme state
  theme: ThemeMode;

  // View mode
  agentViewMode: ViewMode;
  taskViewMode: ViewMode;
  artifactViewMode: ViewMode;

  // Modal state
  activeModal: string | null;
  modalData: Record<string, unknown> | null;

  // Notification state
  notifications: Array<{
    id: string;
    type: 'info' | 'success' | 'warning' | 'error';
    title: string;
    message: string;
    timestamp: number;
    autoClose?: boolean;
  }>;

  // Loading state
  globalLoading: boolean;
  loadingMessage: string | null;

  // Error state
  globalError: string | null;

  // Actions
  setSidebarOpen: (open: boolean) => void;
  setSidebarPanel: (panel: SidebarPanel) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;

  setAgentViewMode: (mode: ViewMode) => void;
  setTaskViewMode: (mode: ViewMode) => void;
  setArtifactViewMode: (mode: ViewMode) => void;

  openModal: (modalId: string, data?: Record<string, unknown>) => void;
  closeModal: () => void;

  addNotification: (
    notification: Omit<UIState['notifications'][0], 'id' | 'timestamp'>
  ) => void;
  removeNotification: (id: string) => void;
  clearNotifications: () => void;

  setGlobalLoading: (loading: boolean, message?: string) => void;
  setGlobalError: (error: string | null) => void;
  clearGlobalError: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  // Initial state
  sidebarOpen: true,
  sidebarPanel: null,
  sidebarWidth: 280,
  theme: 'light',
  agentViewMode: 'list',
  taskViewMode: 'list',
  artifactViewMode: 'grid',
  activeModal: null,
  modalData: null,
  notifications: [],
  globalLoading: false,
  loadingMessage: null,
  globalError: null,

  // Sidebar actions
  setSidebarOpen: (open) => set({ sidebarOpen: open }),

  setSidebarPanel: (panel) => set({ sidebarPanel: panel, sidebarOpen: true }),

  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),

  setSidebarWidth: (width) => set({ sidebarWidth: width }),

  // Theme actions
  setTheme: (theme) => set({ theme }),

  toggleTheme: () =>
    set((state) => ({
      theme: state.theme === 'light' ? 'dark' : 'light',
    })),

  // View mode actions
  setAgentViewMode: (mode) => set({ agentViewMode: mode }),
  setTaskViewMode: (mode) => set({ taskViewMode: mode }),
  setArtifactViewMode: (mode) => set({ artifactViewMode: mode }),

  // Modal actions
  openModal: (modalId, data) =>
    set({
      activeModal: modalId,
      modalData: data || null,
    }),

  closeModal: () =>
    set({
      activeModal: null,
      modalData: null,
    }),

  // Notification actions
  addNotification: (notification) =>
    set((state) => ({
      notifications: [
        ...state.notifications,
        {
          ...notification,
          id: Math.random().toString(36).substring(2, 9),
          timestamp: Date.now(),
        },
      ],
    })),

  removeNotification: (id) =>
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== id),
    })),

  clearNotifications: () => set({ notifications: [] }),

  // Loading and error actions
  setGlobalLoading: (loading, message) =>
    set({
      globalLoading: loading,
      loadingMessage: message || null,
    }),

  setGlobalError: (error) => set({ globalError: error }),

  clearGlobalError: () => set({ globalError: null }),
}));
