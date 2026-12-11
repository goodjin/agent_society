import { useQuery } from '@tanstack/react-query';

export type RuntimeHealthStatus = 'healthy' | 'degraded' | 'unavailable';
export type MetricAvailability = 'available' | 'missing' | 'unavailable';

export interface RuntimeFailure {
  id: string;
  level: 'error' | 'warning' | 'info';
  source: string;
  timestamp: string;
  summary: string;
}

export interface RuntimeHealthSummary {
  ok: boolean;
  generatedAt: string;
  status: RuntimeHealthStatus;
  runtime: {
    available: boolean;
    started: boolean;
    agentCount: number;
    llmStatus: string;
  };
  messages: {
    total: number;
    observed: number;
    throughputPerSecond: number;
    averageLatencyMs: number | null;
    errorRate: number;
  };
  tasks: {
    total: number;
    active: number;
    completed: number;
    failed: number;
    successRate: number;
    recentFailures: RuntimeFailure[];
  };
  errors: {
    total: number;
    recent: RuntimeFailure[];
  };
  resources: {
    status: MetricAvailability;
    sampledAt: string | null;
    cpu: { usage: number | null; cores: number | null };
    memory: { usage: number | null; used: number | null; total: number | null };
    disk: { usage: number | null; path: string | null };
    network: {
      interface: string | null;
      connections: unknown;
      latencyMs: number | null;
    };
  };
  performance: {
    status: MetricAvailability;
    totalRequests: number;
    errorCount: number;
    errorRate: number;
    throughputPerSecond: number;
    averageLatencyMs: number | null;
    endpoints: Array<{
      endpoint: string;
      method: string;
      requestCount: number;
      errorCount: number;
      qps: number;
      latency: Record<string, number> | null;
    }>;
  };
  baseline: {
    status: MetricAvailability;
    source: string | null;
    updatedAt?: string;
    message?: string;
    report: null | {
      schemaVersion: string | null;
      benchmark: string | null;
      passed: boolean;
      metrics: Record<string, any> | null;
      thresholds: Record<string, any> | null;
      failures: string[];
    };
  };
}

export interface SystemMetrics {
  cpu: {
    usage: number;
    cores: number;
  };
  memory: {
    used: number;
    total: number;
    percentage: number;
  };
  agents: {
    total: number;
    active: number;
    busy: number;
    inactive: number;
  };
  tasks: {
    total: number;
    pending: number;
    inProgress: number;
    completed: number;
    failed: number;
  };
  messages: {
    total: number;
    throughput: number;
  };
}

export interface PerformanceMetrics {
  responseTime: number;
  throughput: number;
  errorRate: number;
  uptime: number;
}

export interface AgentMetrics {
  agentId: string;
  agentName: string;
  tasksCompleted: number;
  tasksFailed: number;
  averageResponseTime: number;
  uptime: number;
  lastActivity: string;
}

export function isHealthDegraded(
  summary: RuntimeHealthSummary | null | undefined
) {
  return !summary || summary.status !== 'healthy';
}

export function formatMetricValue(value: number | null | undefined, unit = '') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '缺失';
  }
  return `${Math.round(Number(value) * 100) / 100}${unit}`;
}

export function buildMonitoringViewState(
  isLoading: boolean,
  error: unknown,
  summary: RuntimeHealthSummary | undefined
) {
  if (isLoading) {
    return 'loading';
  }
  if (error) {
    return 'error';
  }
  if (!summary) {
    return 'empty';
  }
  if (summary.status === 'unavailable') {
    return 'unavailable';
  }
  if (
    summary.status === 'degraded' ||
    summary.resources.status !== 'available' ||
    summary.performance.status !== 'available'
  ) {
    return 'degraded';
  }
  return 'healthy';
}

export async function fetchRuntimeHealthSummary(): Promise<RuntimeHealthSummary> {
  const response = await fetch('/api/monitoring/health');
  if (!response.ok) {
    throw new Error(`Failed to fetch runtime health: ${response.status}`);
  }
  return response.json();
}

export function useRuntimeHealth(refreshInterval = 5000) {
  return useQuery({
    queryKey: ['runtime-health-summary'],
    queryFn: fetchRuntimeHealthSummary,
    refetchInterval: refreshInterval,
    staleTime: 2000,
  });
}

export const useSystemMetrics = useRuntimeHealth;
export const usePerformanceMetrics = useRuntimeHealth;

export function useAgentMetrics(agentId?: string) {
  return useQuery({
    queryKey: ['agent-metrics', agentId],
    queryFn: async (): Promise<AgentMetrics[]> => {
      const url = agentId
        ? `/api/metrics/agents/${agentId}`
        : '/api/metrics/agents';
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch agent metrics');
      }
      return response.json();
    },
    enabled: !!agentId,
    refetchInterval: 5000,
    staleTime: 3000,
  });
}

export function useHistoricalMetrics(metric: string, timeRange = '1h') {
  return useQuery({
    queryKey: ['historical-metrics', metric, timeRange],
    queryFn: async () => {
      const response = await fetch(
        `/api/metrics/history?metric=${metric}&range=${timeRange}`
      );
      if (!response.ok) {
        throw new Error('Failed to fetch historical metrics');
      }
      return response.json();
    },
    refetchInterval: 10000,
    staleTime: 5000,
  });
}
