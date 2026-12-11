/**
 * Monitoring Service
 * Handles all monitoring-related API calls
 */

import { apiClient } from './api';
import type {
  ResourceMetrics,
  AgentMetrics,
  HealthCheck,
  Alert,
  PerformanceStats,
  MetricsQueryOptions,
} from '../types';

/**
 * Monitoring service endpoints
 */
const MONITORING_ENDPOINTS = {
  // Health
  HEALTH: '/health',
  HEALTH_DASHBOARD: '/monitoring/health',

  // Metrics
  RESOURCE_METRICS: '/monitoring/metrics/resources',
  AGENT_METRICS: '/monitoring/metrics/agents',
  AGENT_METRICS_BY_ID: (id: string) => `/monitoring/metrics/agents/${id}`,
  PERFORMANCE_STATS: '/monitoring/stats',

  // Alerts
  ALERTS: '/monitoring/alerts',
  ALERT: (id: string) => `/monitoring/alerts/${id}`,
  ACKNOWLEDGE_ALERT: (id: string) => `/monitoring/alerts/${id}/acknowledge`,
  RESOLVE_ALERT: (id: string) => `/monitoring/alerts/${id}/resolve`,
};

/**
 * Get system health status
 */
export async function getHealth(): Promise<HealthCheck> {
  const response = await apiClient.get<HealthCheck>(MONITORING_ENDPOINTS.HEALTH);
  return response.data as HealthCheck;
}

/**
 * Get health dashboard data
 */
export async function getHealthDashboard(): Promise<HealthCheck> {
  const response = await apiClient.get<HealthCheck>(MONITORING_ENDPOINTS.HEALTH_DASHBOARD);
  return response.data as HealthCheck;
}

/**
 * Get resource metrics (CPU, memory, disk, network)
 */
export async function getResourceMetrics(
  options?: MetricsQueryOptions
): Promise<ResourceMetrics[]> {
  const params = options ? {
    timeRange: options.timeRange,
    startTime: options.startTime,
    endTime: options.endTime,
    aggregation: options.aggregation,
    interval: options.interval,
  } : undefined;

  const response = await apiClient.get<{ metrics: ResourceMetrics[] }>(
    MONITORING_ENDPOINTS.RESOURCE_METRICS,
    { params }
  );
  return response.data?.metrics || [];
}

/**
 * Get current resource metrics
 */
export async function getCurrentResourceMetrics(): Promise<ResourceMetrics> {
  const response = await apiClient.get<ResourceMetrics>(
    MONITORING_ENDPOINTS.RESOURCE_METRICS
  );
  return response.data as ResourceMetrics;
}

/**
 * Get metrics for all agents
 */
export async function getAgentMetrics(
  options?: MetricsQueryOptions
): Promise<AgentMetrics[]> {
  const params = options ? {
    timeRange: options.timeRange,
    startTime: options.startTime,
    endTime: options.endTime,
    aggregation: options.aggregation,
    interval: options.interval,
  } : undefined;

  const response = await apiClient.get<{ metrics: AgentMetrics[] }>(
    MONITORING_ENDPOINTS.AGENT_METRICS,
    { params }
  );
  return response.data?.metrics || [];
}

/**
 * Get metrics for a specific agent
 */
export async function getAgentMetricsById(
  agentId: string,
  options?: MetricsQueryOptions
): Promise<AgentMetrics[]> {
  const params = options ? {
    timeRange: options.timeRange,
    startTime: options.startTime,
    endTime: options.endTime,
    aggregation: options.aggregation,
    interval: options.interval,
  } : undefined;

  const response = await apiClient.get<{ metrics: AgentMetrics[] }>(
    MONITORING_ENDPOINTS.AGENT_METRICS_BY_ID(agentId),
    { params }
  );
  return response.data?.metrics || [];
}

/**
 * Get performance statistics
 */
export async function getPerformanceStats(): Promise<PerformanceStats> {
  const response = await apiClient.get<PerformanceStats>(
    MONITORING_ENDPOINTS.PERFORMANCE_STATS
  );
  return response.data as PerformanceStats;
}

/**
 * Get all alerts
 */
export async function getAlerts(params?: {
  severity?: string;
  status?: string;
  limit?: number;
}): Promise<Alert[]> {
  const response = await apiClient.get<{ alerts: Alert[] }>(
    MONITORING_ENDPOINTS.ALERTS,
    { params }
  );
  return response.data?.alerts || [];
}

/**
 * Get a single alert by ID
 */
export async function getAlert(alertId: string): Promise<Alert> {
  const response = await apiClient.get<Alert>(MONITORING_ENDPOINTS.ALERT(alertId));
  return response.data as Alert;
}

/**
 * Acknowledge an alert
 */
export async function acknowledgeAlert(alertId: string): Promise<Alert> {
  const response = await apiClient.post<Alert>(
    MONITORING_ENDPOINTS.ACKNOWLEDGE_ALERT(alertId),
    {}
  );
  return response.data as Alert;
}

/**
 * Resolve an alert
 */
export async function resolveAlert(alertId: string): Promise<Alert> {
  const response = await apiClient.post<Alert>(
    MONITORING_ENDPOINTS.RESOLVE_ALERT(alertId),
    {}
  );
  return response.data as Alert;
}

/**
 * Monitoring service object
 */
export const monitoringService = {
  getHealth,
  getHealthDashboard,
  getResourceMetrics,
  getCurrentResourceMetrics,
  getAgentMetrics,
  getAgentMetricsById,
  getPerformanceStats,
  getAlerts,
  getAlert,
  acknowledgeAlert,
  resolveAlert,
};
