/**
 * Monitoring Configuration Module
 *
 * Provides centralized configuration for the monitoring system.
 */

export * from './monitoring_config.js';

// Re-export main functions for convenience
export {
  DEFAULT_MONITORING_CONFIG,
  createDefaultAlertRules,
  validateMonitoringConfig,
  mergeMonitoringConfig
} from './monitoring_config.js';

export type {
  MonitoringSystemConfig
} from './monitoring_config.js';
