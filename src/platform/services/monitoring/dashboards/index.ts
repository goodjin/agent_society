/**
 * Dashboards Module
 *
 * Provides Grafana dashboard configurations and real-time monitoring.
 */

export * from './grafana_provider.js';
export * from './realtime_monitor.js';

// Re-export main classes for convenience
export {
  GrafanaDashboardProvider,
  createGrafanaDashboardProvider,
  createAllDefaultDashboards
} from './grafana_provider.js';

export {
  RealtimeMonitor,
  createRealtimeMonitor,
  createMetricStream
} from './realtime_monitor.js';

export type {
  PanelType,
  DashboardPanel,
  PanelTarget,
  GrafanaDashboard,
  DashboardVariable,
  DashboardProviderConfig
} from './grafana_provider.js';

export type {
  RealtimeMetric,
  MetricSubscriber,
  RealtimeMonitorConfig
} from './realtime_monitor.js';
