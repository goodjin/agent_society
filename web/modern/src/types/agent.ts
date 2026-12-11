export interface Agent {
  id: string;
  name: string;
  role: string;
  status: 'active' | 'idle' | 'error' | 'offline';
  messageCount: number;
  lastActiveTime: string;
  capabilities?: string[];
  createdAt: string;
  roleId?: string;
  roleName?: string;
  parentAgentId?: string | null;
  agentName?: string | null;
  customName?: string | null;
  lifecycleStatus?: string;
  computeStatus?: string;
  loaded?: boolean;
  recoverable?: boolean;
  recoveryStatus?: string;
  lastLoadedAt?: string | null;
  lastUnloadedAt?: string | null;
  lastRecoveredAt?: string | null;
  terminatedAt?: string | null;
  agentLoopId?: 'provider' | 'codex' | 'grok' | 'claude' | null;
  agentLoopServiceId?: string | null;
  availableActions?: string[];
  unavailableReasons?: Record<string, string>;
  [key: string]: unknown;
}

export interface AgentFilters {
  search: string;
  role: string;
  status: string;
  timeRange: string;
}

export interface DashboardStats {
  totalAgents: number;
  activeAgents: number;
  totalTasks: number;
  completedTasks: number;
  successRate: number;
  avgResponseTime: number;
}

export interface ActivityEvent {
  id: string;
  type: 'agent_created' | 'task_completed' | 'error' | 'system_update';
  message: string;
  timestamp: string;
  agentId?: string;
}
