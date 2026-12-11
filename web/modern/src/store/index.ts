// Simple global state management (can be replaced with Zustand/Redux later)

export type Listener = () => void;

export class Store<T> {
  private state: T;
  private listeners: Listener[] = [];

  constructor(initialState: T) {
    this.state = initialState;
  }

  getState(): T {
    return this.state;
  }

  setState(newState: Partial<T>): void {
    this.state = { ...this.state, ...newState };
    this.notify();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

// Example store for agents
export const agentStore = new Store({
  agents: [],
  loading: false,
  error: null as string | null,
});

// Example store for conversations
export const conversationStore = new Store({
  conversations: [],
  currentConversation: null as string | null,
  loading: false,
});

// Store for toast notifications
export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
  duration?: number;
}

export const toastStore = new Store({
  toasts: [] as ToastItem[],
});

// Toast utility functions
export const toast = {
  success: (message: string, duration?: number) => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    toastStore.setState({
      toasts: [...toastStore.getState().toasts, { id, type: 'success', message, duration }],
    });
    return id;
  },
  error: (message: string, duration?: number) => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    toastStore.setState({
      toasts: [...toastStore.getState().toasts, { id, type: 'error', message, duration }],
    });
    return id;
  },
  warning: (message: string, duration?: number) => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    toastStore.setState({
      toasts: [...toastStore.getState().toasts, { id, type: 'warning', message, duration }],
    });
    return id;
  },
  info: (message: string, duration?: number) => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    toastStore.setState({
      toasts: [...toastStore.getState().toasts, { id, type: 'info', message, duration }],
    });
    return id;
  },
  remove: (id: string) => {
    toastStore.setState({
      toasts: toastStore.getState().toasts.filter((t) => t.id !== id),
    });
  },
};
