/**
 * Monitoring System Configuration
 *
 * Centralized configuration for the entire monitoring and alerting system.
 */

import type {
  AlertRule,
  MetricsCollectorConfig,
  DashboardProviderConfig,
  RuleEngineConfig,
  NotificationManagerConfig
} from '../index.js';

/**
 * Complete monitoring system configuration
 */
export interface MonitoringSystemConfig {
  enabled: boolean;
  metrics: {
    collectors: {
      cpu: boolean;
      memory: boolean;
      disk: boolean;
      network: boolean;
    };
    aggregation: {
      enabled: boolean;
      windows: Array<{ duration: number; type: string }>;
      compressionThreshold: number;
      retentionDays: number;
    };
  };
  dashboards: {
    enabled: boolean;
    realtime: boolean;
  };
  alerting: {
    enabled: boolean;
    rules: AlertRule[];
    evaluationInterval: number;
  };
  notifications: {
    email: {
      enabled: boolean;
      smtp: {
        host: string;
        port: number;
        secure: boolean;
      };
      from: string;
      to: string[];
    };
    sms: {
      enabled: boolean;
      provider: string;
      recipients: string[];
    };
    chat: {
      enabled: boolean;
      platform: string;
      webhook: string;
    };
    webhook: {
      enabled: boolean;
      url: string;
    };
  };
}

/**
 * Default monitoring configuration
 */
export const DEFAULT_MONITORING_CONFIG: MonitoringSystemConfig = {
  enabled: true,
  metrics: {
    collectors: {
      cpu: true,
      memory: true,
      disk: true,
      network: true
    },
    aggregation: {
      enabled: true,
      windows: [
        { duration: 60000, type: 'avg' },      // 1 minute
        { duration: 300000, type: 'avg' },     // 5 minutes
        { duration: 900000, type: 'avg' },     // 15 minutes
        { duration: 3600000, type: 'avg' }     // 1 hour
      ],
      compressionThreshold: 1000,
      retentionDays: 7
    }
  },
  dashboards: {
    enabled: true,
    realtime: true
  },
  alerting: {
    enabled: true,
    rules: [],
    evaluationInterval: 30000 // 30 seconds
  },
  notifications: {
    email: {
      enabled: false,
      smtp: {
        host: 'localhost',
        port: 587,
        secure: false
      },
      from: 'alerts@example.com',
      to: ['admin@example.com']
    },
    sms: {
      enabled: false,
      provider: 'twilio',
      recipients: []
    },
    chat: {
      enabled: false,
      platform: 'dingtalk',
      webhook: ''
    },
    webhook: {
      enabled: false,
      url: ''
    }
  }
};

/**
 * Create default alert rules
 * @returns {AlertRule[]}
 */
export function createDefaultAlertRules(): AlertRule[] {
  return [
    {
      id: 'high-cpu-usage',
      name: 'High CPU Usage',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'cpu.usage', operator: 'gt', threshold: 80, duration: 300000 }
      ],
      severity: 'warning',
      cooldown: 300000
    },
    {
      id: 'critical-cpu-usage',
      name: 'Critical CPU Usage',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'cpu.usage', operator: 'gt', threshold: 95, duration: 60000 }
      ],
      severity: 'critical',
      cooldown: 60000
    },
    {
      id: 'high-memory-usage',
      name: 'High Memory Usage',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'memory.usage', operator: 'gt', threshold: 85, duration: 300000 }
      ],
      severity: 'warning',
      cooldown: 300000
    },
    {
      id: 'disk-space-low',
      name: 'Disk Space Low',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'disk.usage', operator: 'gt', threshold: 90, duration: 0 }
      ],
      severity: 'warning',
      cooldown: 3600000 // 1 hour
    },
    {
      id: 'high-error-rate',
      name: 'High Error Rate',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'errorRate', operator: 'gt', threshold: 5, duration: 60000 }
      ],
      severity: 'warning',
      cooldown: 300000
    },
    {
      id: 'critical-error-rate',
      name: 'Critical Error Rate',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'errorRate', operator: 'gt', threshold: 10, duration: 30000 }
      ],
      severity: 'critical',
      cooldown: 60000
    },
    {
      id: 'high-latency',
      name: 'High Latency',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'latency.p99', operator: 'gt', threshold: 1000, duration: 120000 }
      ],
      severity: 'warning',
      cooldown: 300000
    },
    {
      id: 'low-task-completion',
      name: 'Low Task Completion Rate',
      type: 'business',
      enabled: true,
      conditions: [
        { metric: 'tasks.completionRate', operator: 'lt', threshold: 80, duration: 600000 }
      ],
      severity: 'warning',
      cooldown: 600000
    }
  ];
}

/**
 * Validate monitoring configuration
 * @param {MonitoringSystemConfig} config
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateMonitoringConfig(config: MonitoringSystemConfig): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // Validate alert rules
  if (config.alerting.enabled && config.alerting.rules.length === 0) {
    errors.push('Alerting is enabled but no rules are defined');
  }

  // Validate email configuration
  if (config.notifications.email.enabled) {
    if (!config.notifications.email.smtp.host) {
      errors.push('Email notifications enabled but SMTP host is not configured');
    }
    if (!config.notifications.email.from) {
      errors.push('Email notifications enabled but sender address is not configured');
    }
    if (config.notifications.email.to.length === 0) {
      errors.push('Email notifications enabled but no recipients are configured');
    }
  }

  // Validate SMS configuration
  if (config.notifications.sms.enabled) {
    if (!config.notifications.sms.provider) {
      errors.push('SMS notifications enabled but provider is not configured');
    }
    if (config.notifications.sms.recipients.length === 0) {
      errors.push('SMS notifications enabled but no recipients are configured');
    }
  }

  // Validate chat configuration
  if (config.notifications.chat.enabled) {
    if (!config.notifications.chat.platform) {
      errors.push('Chat notifications enabled but platform is not configured');
    }
    if (!config.notifications.chat.webhook) {
      errors.push('Chat notifications enabled but webhook URL is not configured');
    }
  }

  // Validate webhook configuration
  if (config.notifications.webhook.enabled) {
    if (!config.notifications.webhook.url) {
      errors.push('Webhook notifications enabled but URL is not configured');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Merge custom config with defaults
 * @param {Partial<MonitoringSystemConfig>} custom
 * @returns {MonitoringSystemConfig}
 */
export function mergeMonitoringConfig(custom: Partial<MonitoringSystemConfig>): MonitoringSystemConfig {
  return {
    ...DEFAULT_MONITORING_CONFIG,
    ...custom,
    metrics: {
      ...DEFAULT_MONITORING_CONFIG.metrics,
      ...custom.metrics,
      aggregation: {
        ...DEFAULT_MONITORING_CONFIG.metrics.aggregation,
        ...custom.metrics?.aggregation
      }
    },
    dashboards: {
      ...DEFAULT_MONITORING_CONFIG.dashboards,
      ...custom.dashboards
    },
    alerting: {
      ...DEFAULT_MONITORING_CONFIG.alerting,
      ...custom.alerting
    },
    notifications: {
      ...DEFAULT_MONITORING_CONFIG.notifications,
      ...custom.notifications,
      email: {
        ...DEFAULT_MONITORING_CONFIG.notifications.email,
        ...custom.notifications?.email
      },
      sms: {
        ...DEFAULT_MONITORING_CONFIG.notifications.sms,
        ...custom.notifications?.sms
      },
      chat: {
        ...DEFAULT_MONITORING_CONFIG.notifications.chat,
        ...custom.notifications?.chat
      },
      webhook: {
        ...DEFAULT_MONITORING_CONFIG.notifications.webhook,
        ...custom.notifications?.webhook
      }
    }
  };
}
