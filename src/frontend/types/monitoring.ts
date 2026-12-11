/**
 * Monitoring-related type definitions for frontend
 */

/**
 * Metric data point
 */
export interface MetricDataPoint {
  timestamp: number;
  value: number;
  labels?: Record<string, string>;
}

/**
 * Resource usage metrics
 */
export interface ResourceMetrics {
  cpu: {
    usagePercent: number;
    loadAverage: number[];
  };
  memory: {
    used: number;
    total: number;
    percent: number;
  };
  disk: {
    used: number;
    total: number;
    percent: number;
  };
  network?: {
    bytesIn: number;
    bytesOut: number;
    packetsIn: number;
    packetsOut: number;
  };
  timestamp: number;
}

/**
 * Agent performance metrics
 */
export interface AgentMetrics {
  agentId: string;
  taskId?: string;
  messagesProcessed: number;
  toolsExecuted: number;
  llmCalls: number;
  averageResponseTime: number;
  errorCount: number;
  lastActivityTime: number;
}

/**
 * System health status
 */
export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';

/**
 * System health check
 */
export interface HealthCheck {
  status: HealthStatus;
  checks: {
    name: string;
    status: HealthStatus;
    message?: string;
    timestamp: number;
  }[];
  timestamp: number;
}

/**
 * Alert severity
 */
export type AlertSeverity = 'info' | 'warning' | 'error' | 'critical';

/**
 * Alert status
 */
export type AlertStatus = 'active' | 'acknowledged' | 'resolved';

/**
 * Alert
 */
export interface Alert {
  id: string;
  severity: AlertSeverity;
  status: AlertStatus;
  title: string;
  message: string;
  source: string;
  createdAt: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Performance statistics
 */
export interface PerformanceStats {
  totalAgents: number;
  activeAgents: number;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  totalArtifacts: number;
  totalMessages: number;
  uptime: number;
  timestamp: number;
}

/**
 * Time range for queries
 */
export type TimeRange = '1h' | '6h' | '24h' | '7d' | '30d' | 'custom';

/**
 * Metrics query options
 */
export interface MetricsQueryOptions {
  timeRange?: TimeRange;
  startTime?: number;
  endTime?: number;
  aggregation?: 'avg' | 'min' | 'max' | 'sum';
  interval?: number;
}
