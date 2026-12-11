/**
 * Alerting Module
 *
 * Provides alert management, rule evaluation, notification delivery,
 * escalation support, and reporting capabilities.
 */

export * from './alert_manager.js';
export * from './rule_engine.js';
export * from './alert_history.js';
export * from './alert_reporter.js';
export * from './notifiers/index.js';

// Re-export main classes for convenience
export {
  AlertManager,
  createAlertManager,
  createCommonAlertRules
} from './alert_manager.js';

export {
  AlertRuleEngine,
  createAlertRuleEngine,
  createDefaultAlertGroups
} from './rule_engine.js';

export type {
  AlertState,
  AlertGroup,
  AlertSuppression,
  SuppressionCondition,
  ActiveAlert,
  RuleEngineConfig
} from './rule_engine.js';

export {
  AlertHistoryManager,
  createAlertHistoryManager
} from './alert_history.js';

export type {
  AlertHistoryEntry,
  HistoryQueryOptions,
  AlertStatistics
} from './alert_history.js';

export {
  AlertReporter,
  createAlertReporter
} from './alert_reporter.js';

export type {
  ReportTimeRange,
  ReportFormat,
  ReportConfig,
  AlertReport
} from './alert_reporter.js';

export {
  NotificationManager,
  createNotificationManager
} from './notifiers/index.js';

export type {
  NotificationManagerConfig
} from './notifiers/index.js';
