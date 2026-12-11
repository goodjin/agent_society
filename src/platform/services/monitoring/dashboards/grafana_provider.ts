/**
 * Grafana Dashboard Provider
 *
 * Generates Grafana dashboard configurations for monitoring metrics.
 */

import type { ModuleLogger } from '../../../utils/logger/logger.js';

/**
 * Grafana dashboard panel type
 */
export type PanelType =
  | 'graph'
  | 'stat'
  | 'table'
  | 'heatmap'
  | 'gauge'
  | 'bargauge'
  | 'timeseries';

/**
 * Dashboard panel configuration
 */
export interface DashboardPanel {
  id: number;
  title: string;
  type: PanelType;
  targets: PanelTarget[];
  gridPos?: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  options?: Record<string, any>;
  fieldConfig?: Record<string, any>;
}

/**
 * Panel target (query)
 */
export interface PanelTarget {
  expr: string;
  legendFormat?: string;
  refId: string;
}

/**
 * Grafana dashboard configuration
 */
export interface GrafanaDashboard {
  uid?: string;
  title: string;
  tags: string[];
  timezone: string;
  panels: DashboardPanel[];
  refresh?: string;
  time?: {
    from: string;
    to: string;
  };
  variables?: DashboardVariable[];
}

/**
 * Dashboard variable
 */
export interface DashboardVariable {
  name: string;
  type: string;
  query: string;
  multi?: boolean;
  includeAll?: boolean;
}

/**
 * Dashboard provider configuration
 */
export interface DashboardProviderConfig {
  datasource?: string;
  logger?: ModuleLogger;
}

/**
 * Grafana dashboard provider
 */
export class GrafanaDashboardProvider {
  /** @type {ModuleLogger} */
  private log;

  /** @type {string} */
  private datasource;

  /** @type {Map<string, GrafanaDashboard>} */
  private dashboards = new Map<string, GrafanaDashboard>();

  /**
   * @param {DashboardProviderConfig} config
   */
  constructor(config: DashboardProviderConfig = {}) {
    this.log = config.logger || console;
    this.datasource = config.datasource || 'Prometheus';

    void this.log?.info?.('GrafanaDashboardProvider initialized', {
      datasource: this.datasource
    });
  }

  /**
   * Create a system overview dashboard
   * @returns {GrafanaDashboard}
   */
  createSystemOverviewDashboard(): GrafanaDashboard {
    const dashboard: GrafanaDashboard = {
      uid: 'system-overview',
      title: 'AI Society - System Overview',
      tags: ['system', 'overview'],
      timezone: 'browser',
      refresh: '30s',
      time: {
        from: 'now-1h',
        to: 'now'
      },
      panels: [
        // CPU Usage Panel
        {
          id: 1,
          title: 'CPU Usage',
          type: 'timeseries',
          gridPos: { x: 0, y: 0, w: 12, h: 8 },
          targets: [
            {
              expr: 'cpu_usage_percent',
              legendFormat: 'CPU Usage',
              refId: 'A'
            },
            {
              expr: 'cpu_load_1m',
              legendFormat: 'Load Average (1m)',
              refId: 'B'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'percent',
              min: 0,
              max: 100
            }
          }
        },
        // Memory Usage Panel
        {
          id: 2,
          title: 'Memory Usage',
          type: 'timeseries',
          gridPos: { x: 12, y: 0, w: 12, h: 8 },
          targets: [
            {
              expr: 'memory_usage_percent',
              legendFormat: 'Memory Usage',
              refId: 'A'
            },
            {
              expr: 'heap_memory_usage_percent',
              legendFormat: 'Heap Memory',
              refId: 'B'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'percent',
              min: 0,
              max: 100
            }
          }
        },
        // Disk Usage Panel
        {
          id: 3,
          title: 'Disk Usage',
          type: 'bargauge',
          gridPos: { x: 0, y: 8, w: 8, h: 8 },
          targets: [
            {
              expr: 'disk_usage_percent',
              legendFormat: '{{path}}',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'percent',
              min: 0,
              max: 100,
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: 0, color: 'green' },
                  { value: 70, color: 'yellow' },
                  { value: 90, color: 'red' }
                ]
              }
            }
          }
        },
        // Network Traffic Panel
        {
          id: 4,
          title: 'Network Traffic',
          type: 'timeseries',
          gridPos: { x: 8, y: 8, w: 16, h: 8 },
          targets: [
            {
              expr: 'network_rx_bytes',
              legendFormat: 'RX Bytes',
              refId: 'A'
            },
            {
              expr: 'network_tx_bytes',
              legendFormat: 'TX Bytes',
              refId: 'B'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'bytes'
            }
          }
        },
        // Active Connections Panel
        {
          id: 5,
          title: 'Network Connections',
          type: 'stat',
          gridPos: { x: 0, y: 16, w: 6, h: 4 },
          targets: [
            {
              expr: 'network_connections_established',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              color: { mode: 'palette-classic' }
            }
          }
        },
        // Network Latency Panel
        {
          id: 6,
          title: 'Network Latency',
          type: 'gauge',
          gridPos: { x: 6, y: 16, w: 6, h: 4 },
          targets: [
            {
              expr: 'network_latency_avg',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'ms',
              min: 0,
              max: 1000
            }
          }
        }
      ]
    };

    this.dashboards.set(dashboard.uid!, dashboard);
    return dashboard;
  }

  /**
   * Create a performance monitoring dashboard
   * @returns {GrafanaDashboard}
   */
  createPerformanceDashboard(): GrafanaDashboard {
    const dashboard: GrafanaDashboard = {
      uid: 'performance',
      title: 'AI Society - Performance Metrics',
      tags: ['performance', 'apm'],
      timezone: 'browser',
      refresh: '30s',
      time: {
        from: 'now-1h',
        to: 'now'
      },
      panels: [
        // QPS Panel
        {
          id: 1,
          title: 'Queries Per Second',
          type: 'timeseries',
          gridPos: { x: 0, y: 0, w: 12, h: 8 },
          targets: [
            {
              expr: 'performance_qps',
              legendFormat: 'QPS',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'reqps'
            }
          }
        },
        // Latency Panel
        {
          id: 2,
          title: 'Request Latency',
          type: 'timeseries',
          gridPos: { x: 12, y: 0, w: 12, h: 8 },
          targets: [
            {
              expr: 'performance_latency_p50',
              legendFormat: 'P50',
              refId: 'A'
            },
            {
              expr: 'performance_latency_p90',
              legendFormat: 'P90',
              refId: 'B'
            },
            {
              expr: 'performance_latency_p95',
              legendFormat: 'P95',
              refId: 'C'
            },
            {
              expr: 'performance_latency_p99',
              legendFormat: 'P99',
              refId: 'D'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'ms'
            }
          }
        },
        // Error Rate Panel
        {
          id: 3,
          title: 'Error Rate',
          type: 'timeseries',
          gridPos: { x: 0, y: 8, w: 12, h: 8 },
          targets: [
            {
              expr: 'performance_error_rate',
              legendFormat: 'Error Rate',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'percent',
              min: 0,
              max: 100
            }
          }
        },
        // Request Count Panel
        {
          id: 4,
          title: 'Total Requests',
          type: 'stat',
          gridPos: { x: 12, y: 8, w: 6, h: 4 },
          targets: [
            {
              expr: 'sum(performance_request_count)',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short'
            }
          }
        },
        // Error Count Panel
        {
          id: 5,
          title: 'Total Errors',
          type: 'stat',
          gridPos: { x: 18, y: 8, w: 6, h: 4 },
          targets: [
            {
              expr: 'sum(performance_error_count)',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              color: { mode: 'thresholds' },
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: 0, color: 'green' },
                  { value: 10, color: 'yellow' },
                  { value: 100, color: 'red' }
                ]
              }
            }
          }
        }
      ]
    };

    this.dashboards.set(dashboard.uid!, dashboard);
    return dashboard;
  }

  /**
   * Create a business metrics dashboard
   * @returns {GrafanaDashboard}
   */
  createBusinessDashboard(): GrafanaDashboard {
    const dashboard: GrafanaDashboard = {
      uid: 'business',
      title: 'AI Society - Business Metrics',
      tags: ['business', 'agents'],
      timezone: 'browser',
      refresh: '30s',
      time: {
        from: 'now-1h',
        to: 'now'
      },
      panels: [
        // Agent Status Panel
        {
          id: 1,
          title: 'Agent Status',
          type: 'stat',
          gridPos: { x: 0, y: 0, w: 8, h: 4 },
          targets: [
            {
              expr: 'business_agents_total',
              legendFormat: 'Total',
              refId: 'A'
            },
            {
              expr: 'business_agents_active',
              legendFormat: 'Active',
              refId: 'B'
            },
            {
              expr: 'business_agents_idle',
              legendFormat: 'Idle',
              refId: 'C'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short'
            }
          }
        },
        // Task Completion Rate Panel
        {
          id: 2,
          title: 'Task Completion Rate',
          type: 'gauge',
          gridPos: { x: 8, y: 0, w: 8, h: 4 },
          targets: [
            {
              expr: 'business_tasks_completion_rate',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'percent',
              min: 0,
              max: 100,
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: 0, color: 'red' },
                  { value: 70, color: 'yellow' },
                  { value: 90, color: 'green' }
                ]
              }
            }
          }
        },
        // Tool Failure Rate Panel
        {
          id: 3,
          title: 'Tool Failure Rate',
          type: 'gauge',
          gridPos: { x: 16, y: 0, w: 8, h: 4 },
          targets: [
            {
              expr: 'business_tools_failed_calls',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'percent',
              min: 0,
              max: 100
            }
          }
        },
        // Task Progress Panel
        {
          id: 4,
          title: 'Task Progress',
          type: 'bargauge',
          gridPos: { x: 0, y: 4, w: 12, h: 8 },
          targets: [
            {
              expr: 'business_tasks_completed',
              legendFormat: 'Completed',
              refId: 'A'
            },
            {
              expr: 'business_tasks_in_progress',
              legendFormat: 'In Progress',
              refId: 'B'
            },
            {
              expr: 'business_tasks_failed',
              legendFormat: 'Failed',
              refId: 'C'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              color: { mode: 'palette-classic' }
            }
          }
        },
        // Tool Execution Time Panel
        {
          id: 5,
          title: 'Average Tool Execution Time',
          type: 'timeseries',
          gridPos: { x: 12, y: 4, w: 12, h: 8 },
          targets: [
            {
              expr: 'business_tools_avg_execution_time',
              legendFormat: 'Avg Time',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'ms'
            }
          }
        }
      ]
    };

    this.dashboards.set(dashboard.uid!, dashboard);
    return dashboard;
  }

  /**
   * Create an alerts dashboard
   * @returns {GrafanaDashboard}
   */
  createAlertsDashboard(): GrafanaDashboard {
    const dashboard: GrafanaDashboard = {
      uid: 'alerts',
      title: 'AI Society - Alerts',
      tags: ['alerts', 'monitoring'],
      timezone: 'browser',
      refresh: '30s',
      time: {
        from: 'now-24h',
        to: 'now'
      },
      panels: [
        // Active Alerts Panel
        {
          id: 1,
          title: 'Active Alerts',
          type: 'stat',
          gridPos: { x: 0, y: 0, w: 6, h: 4 },
          targets: [
            {
              expr: 'alerting_active_alerts',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              color: { mode: 'thresholds' },
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: 0, color: 'green' },
                  { value: 1, color: 'yellow' },
                  { value: 5, color: 'red' }
                ]
              }
            }
          }
        },
        // Critical Alerts Panel
        {
          id: 2,
          title: 'Critical Alerts',
          type: 'stat',
          gridPos: { x: 6, y: 0, w: 6, h: 4 },
          targets: [
            {
              expr: 'alerting_active_alerts{severity="critical"}',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              color: { mode: 'thresholds' },
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: 0, color: 'green' },
                  { value: 1, color: 'red' }
                ]
              }
            }
          }
        },
        // Warning Alerts Panel
        {
          id: 3,
          title: 'Warning Alerts',
          type: 'stat',
          gridPos: { x: 12, y: 0, w: 6, h: 4 },
          targets: [
            {
              expr: 'alerting_active_alerts{severity="warning"}',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              color: { mode: 'thresholds' },
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: 0, color: 'green' },
                  { value: 1, color: 'yellow' }
                ]
              }
            }
          }
        },
        // Total Notifications Panel
        {
          id: 4,
          title: 'Total Notifications (24h)',
          type: 'stat',
          gridPos: { x: 18, y: 0, w: 6, h: 4 },
          targets: [
            {
              expr: 'alerting_total_notifications',
              refId: 'A'
            }
          ],
          fieldConfig: {
            defaults: {
              unit: 'short'
            }
          }
        },
        // Alert History Panel
        {
          id: 5,
          title: 'Alert History',
          type: 'table',
          gridPos: { x: 0, y: 4, w: 24, h: 12 },
          targets: [
            {
              expr: 'alerting_history',
              refId: 'A',
              legendFormat: ''
            }
          ],
          options: {
            showHeader: true
          },
          fieldConfig: {
            defaults: {
              custom: {
                align: 'left'
              }
            }
          }
        }
      ]
    };

    this.dashboards.set(dashboard.uid!, dashboard);
    return dashboard;
  }

  /**
   * Get a dashboard by UID
   * @param {string} uid
   * @returns {GrafanaDashboard | undefined}
   */
  getDashboard(uid: string): GrafanaDashboard | undefined {
    return this.dashboards.get(uid);
  }

  /**
   * Get all dashboards
   * @returns {GrafanaDashboard[]}
   */
  getAllDashboards(): GrafanaDashboard[] {
    return Array.from(this.dashboards.values());
  }

  /**
   * Export dashboard as JSON
   * @param {string} uid
   * @returns {string}
   */
  exportDashboard(uid: string): string {
    const dashboard = this.dashboards.get(uid);
    if (!dashboard) {
      throw new Error(`Dashboard not found: ${uid}`);
    }

    return JSON.stringify(dashboard, null, 2);
  }

  /**
   * Export all dashboards
   * @returns {Map<string, string>}
   */
  exportAllDashboards(): Map<string, string> {
    const exports = new Map<string, string>();

    for (const [uid, dashboard] of this.dashboards.entries()) {
      exports.set(uid, JSON.stringify(dashboard, null, 2));
    }

    return exports;
  }
}

/**
 * Create a Grafana dashboard provider
 * @param {DashboardProviderConfig} config
 * @returns {GrafanaDashboardProvider}
 */
export function createGrafanaDashboardProvider(config: DashboardProviderConfig = {}): GrafanaDashboardProvider {
  return new GrafanaDashboardProvider(config);
}

/**
 * Create all default dashboards
 * @param {DashboardProviderConfig} config
 * @returns {GrafanaDashboard[]}
 */
export function createAllDefaultDashboards(config: DashboardProviderConfig = {}): GrafanaDashboard[] {
  const provider = new GrafanaDashboardProvider(config);

  return [
    provider.createSystemOverviewDashboard(),
    provider.createPerformanceDashboard(),
    provider.createBusinessDashboard(),
    provider.createAlertsDashboard()
  ];
}
