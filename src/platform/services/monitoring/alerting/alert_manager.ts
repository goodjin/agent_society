// @ts-nocheck
/**
 * Alert Manager
 *
 * Manages alert rules, evaluates conditions, sends notifications,
 * and tracks alert history with escalation support.
 */

import type {
  AlertRule,
  AlertCondition,
  AlertNotification,
  PerformanceMetricsData,
  BusinessMetricsData
} from '../apm/types.js';
import type { ModuleLogger } from '../../../utils/logger/logger.js';

/**
 * Alert notification callback
 */
type AlertNotificationCallback = (notification: AlertNotification) => void | Promise<void>;

/**
 * Escalation level
 */
interface EscalationLevel {
  level: number;
  severity: 'info' | 'warning' | 'critical';
  delay: number; // milliseconds
  recipients: string[];
}

/**
 * Alert manager
 */
export class AlertManager {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, AlertRule>} */
  private rules = new Map<string, AlertRule>();

  /** @type {AlertNotification[]} */
  private notificationHistory: AlertNotification[] = [];

  /** @type {Map<string, AlertNotificationCallback[]>} */
  private notificationCallbacks = new Map<string, AlertNotificationCallback[]>();

  /** @type {Map<string, number>} */
  private lastAlertTime = new Map<string, number>();

  /** @type {Map<string, number>} */
  private escalationTimers = new Map<string, NodeJS.Timeout>();

  /** @type {Map<string, EscalationLevel[]>} */
  private escalationChains = new Map<string, EscalationLevel[]>();

  /** @type {number} */
  private maxHistorySize;

  /**
   * @param {{logger?: ModuleLogger, maxHistorySize?: number}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.maxHistorySize = options.maxHistorySize || 1000;
  }

  /**
   * Add an alert rule
   * @param {AlertRule} rule
   */
  addRule(rule: AlertRule): void {
    this.rules.set(rule.id, rule);
    void this.log?.info?.('Alert rule added', { ruleId: rule.id, name: rule.name });
  }

  /**
   * Remove an alert rule
   * @param {string} ruleId
   */
  removeRule(ruleId: string): void {
    this.rules.delete(ruleId);
    void this.log?.info?.('Alert rule removed', { ruleId });
  }

  /**
   * Update an alert rule
   * @param {string} ruleId
   * @param {Partial<AlertRule>} updates
   */
  updateRule(ruleId: string, updates: Partial<AlertRule>): void {
    const rule = this.rules.get(ruleId);
    if (rule) {
      Object.assign(rule, updates);
      void this.log?.info?.('Alert rule updated', { ruleId });
    }
  }

  /**
   * Enable or disable a rule
   * @param {string} ruleId
   * @param {boolean} enabled
   */
  setRuleEnabled(ruleId: string, enabled: boolean): void {
    const rule = this.rules.get(ruleId);
    if (rule) {
      rule.enabled = enabled;
      void this.log?.info?.('Alert rule state changed', { ruleId, enabled });
    }
  }

  /**
   * Evaluate performance metrics against alert rules
   * @param {PerformanceMetricsData} metrics
   */
  evaluatePerformanceMetrics(metrics: PerformanceMetricsData): void {
    for (const rule of this.rules.values()) {
      if (!rule.enabled || rule.type !== 'performance') {
        continue;
      }

      this._evaluateRule(rule, metrics);
    }
  }

  /**
   * Evaluate business metrics against alert rules
   * @param {BusinessMetricsData} metrics
   */
  evaluateBusinessMetrics(metrics: BusinessMetricsData): void {
    for (const rule of this.rules.values()) {
      if (!rule.enabled || rule.type !== 'business') {
        continue;
      }

      this._evaluateRule(rule, metrics);
    }
  }

  /**
   * Evaluate custom metrics against alert rules
   * @param {string} ruleId
   * @param {Record<string, number>} metrics
   */
  evaluateCustomMetrics(ruleId: string, metrics: Record<string, number>): void {
    const rule = this.rules.get(ruleId);
    if (!rule || !rule.enabled || rule.type !== 'custom') {
      return;
    }

    this._evaluateRule(rule, metrics);
  }

  /**
   * Register a notification callback
   * @param {string} ruleId
   * @param {AlertNotificationCallback} callback
   */
  onNotification(ruleId: string, callback: AlertNotificationCallback): void {
    if (!this.notificationCallbacks.has(ruleId)) {
      this.notificationCallbacks.set(ruleId, []);
    }
    this.notificationCallbacks.get(ruleId)!.push(callback);
  }

  /**
   * Setup escalation chain for a rule
   * @param {string} ruleId
   * @param {EscalationLevel[]} levels
   */
  setupEscalation(ruleId: string, levels: EscalationLevel[]): void {
    this.escalationChains.set(ruleId, levels);
    void this.log?.info?.('Escalation chain configured', { ruleId, levels: levels.length });
  }

  /**
   * Acknowledge a notification
   * @param {string} notificationId
   */
  acknowledgeNotification(notificationId: string): void {
    const notification = this.notificationHistory.find(n => n.id === notificationId);
    if (notification) {
      notification.acknowledged = true;

      // Cancel escalation if any
      const timer = this.escalationTimers.get(notificationId);
      if (timer) {
        clearTimeout(timer);
        this.escalationTimers.delete(notificationId);
      }

      void this.log?.info?.('Notification acknowledged', { notificationId });
    }
  }

  /**
   * Get alert history
   * @param {{limit?: number, ruleId?: string, severity?: string}} options
   * @returns {AlertNotification[]}
   */
  getAlertHistory(options = {}): AlertNotification[] {
    let history = this.notificationHistory;

    if (options.ruleId) {
      history = history.filter(n => n.ruleId === options.ruleId);
    }

    if (options.severity) {
      history = history.filter(n => n.severity === options.severity);
    }

    // Sort by timestamp descending
    history = history.sort((a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    if (options.limit) {
      history = history.slice(0, options.limit);
    }

    return history;
  }

  /**
   * Get active alerts (unacknowledged notifications from last hour)
   * @returns {AlertNotification[]}
   */
  getActiveAlerts(): AlertNotification[] {
    const oneHourAgo = Date.now() - 3600000;
    return this.notificationHistory.filter(
      n => !n.acknowledged && new Date(n.timestamp).getTime() > oneHourAgo
    );
  }

  /**
   * Get all rules
   * @returns {AlertRule[]}
   */
  getRules(): AlertRule[] {
    return Array.from(this.rules.values());
  }

  /**
   * Get a rule by ID
   * @param {string} ruleId
   * @returns {AlertRule | undefined}
   */
  getRule(ruleId: string): AlertRule | undefined {
    return this.rules.get(ruleId);
  }

  /**
   * Evaluate a rule against metrics
   * @param {AlertRule} rule
   * @param {any} data
   * @private
   */
  _evaluateRule(rule: AlertRule, data: any): void {
    // Check cooldown
    const lastAlert = this.lastAlertTime.get(rule.id);
    if (lastAlert && Date.now() - lastAlert < rule.cooldown) {
      return;
    }

    // Check all conditions
    const triggered: AlertCondition[] = [];

    for (const condition of rule.conditions) {
      if (this._evaluateCondition(condition, data)) {
        triggered.push(condition);
      }
    }

    // If all conditions triggered, send alert
    if (triggered.length === rule.conditions.length && rule.conditions.length > 0) {
      this._sendAlert(rule, data, triggered);
    }
  }

  /**
   * Evaluate a single condition
   * @param {AlertCondition} condition
   * @param {any} data
   * @returns {boolean}
   * @private
   */
  _evaluateCondition(condition: AlertCondition, data: any): boolean {
    const value = this._getMetricValue(data, condition.metric);

    if (value === undefined) {
      return false;
    }

    switch (condition.operator) {
      case 'gt':
        return value > condition.threshold;
      case 'lt':
        return value < condition.threshold;
      case 'eq':
        return value === condition.threshold;
      case 'gte':
        return value >= condition.threshold;
      case 'lte':
        return value <= condition.threshold;
      default:
        return false;
    }
  }

  /**
   * Get metric value from data object
   * @param {any} data
   * @param {string} metricPath
   * @returns {number | undefined}
   * @private
   */
  _getMetricValue(data: any, metricPath: string): number | undefined {
    const parts = metricPath.split('.');
    let value = data;

    for (const part of parts) {
      if (value && typeof value === 'object' && part in value) {
        value = value[part];
      } else {
        return undefined;
      }
    }

    return typeof value === 'number' ? value : undefined;
  }

  /**
   * Send an alert
   * @param {AlertRule} rule
   * @param {any} data
   * @param {AlertCondition[]} triggeredConditions
   * @private
   */
  _sendAlert(rule: AlertRule, data: any, triggeredConditions: AlertCondition[]): void {
    const notification: AlertNotification = {
      id: `alert-${rule.id}-${Date.now()}`,
      ruleId: rule.id,
      ruleName: rule.name,
      severity: rule.severity,
      message: this._generateAlertMessage(rule, triggeredConditions),
      timestamp: new Date().toISOString(),
      data,
      acknowledged: false
    };

    // Add to history
    this.notificationHistory.push(notification);
    if (this.notificationHistory.length > this.maxHistorySize) {
      this.notificationHistory.shift();
    }

    // Update last alert time
    this.lastAlertTime.set(rule.id, Date.now());

    // Log alert
    void this.log?.warn?.('Alert triggered', {
      ruleId: rule.id,
      severity: rule.severity,
      message: notification.message
    });

    // Call notification callbacks
    const callbacks = this.notificationCallbacks.get(rule.id) || [];
    for (const callback of callbacks) {
      try {
        void callback(notification);
      } catch (err) {
        void this.log?.error?.('Notification callback failed', {
          ruleId: rule.id,
          error: err
        });
      }
    }

    // Setup escalation if configured
    this._setupEscalation(rule, notification);
  }

  /**
   * Generate alert message
   * @param {AlertRule} rule
   * @param {AlertCondition[]} triggeredConditions
   * @returns {string}
   * @private
   */
  _generateAlertMessage(rule: AlertRule, triggeredConditions: AlertCondition[]): string {
    const conditions = triggeredConditions
      .map(c => `${c.metric} ${c.operator} ${c.threshold}`)
      .join(', ');
    return `Alert: ${rule.name} - Conditions met: ${conditions}`;
  }

  /**
   * Setup escalation for an alert
   * @param {AlertRule} rule
   * @param {AlertNotification} notification
   * @private
   */
  _setupEscalation(rule: AlertRule, notification: AlertNotification): void {
    const levels = this.escalationChains.get(rule.id);
    if (!levels || levels.length === 0) {
      return;
    }

    // Start escalation chain
    for (const level of levels) {
      const timer = setTimeout(() => {
        if (notification.acknowledged) {
          return;
        }

        // Send escalated notification
        const escalatedNotification: AlertNotification = {
          ...notification,
          id: `${notification.id}-escalation-${level.level}`,
          severity: level.severity,
          message: `[ESCALATION LEVEL ${level.level}] ${notification.message}`
        };

        void this.log?.warn?.('Alert escalated', {
          originalNotificationId: notification.id,
          level: level.level,
          severity: level.severity,
          recipients: level.recipients
        });

        // Call callbacks for escalation
        const callbacks = this.notificationCallbacks.get(rule.id) || [];
        for (const callback of callbacks) {
          try {
            void callback(escalatedNotification);
          } catch (err) {
            void this.log?.error?.('Escalation callback failed', {
              ruleId: rule.id,
              error: err
            });
          }
        }
      }, level.delay);

      this.escalationTimers.set(`${notification.id}-level-${level.level}`, timer);
    }
  }

  /**
   * Get statistics
   * @returns {{rules: number, activeAlerts: number, totalNotifications: number}}
   */
  getStats(): { rules: number; activeAlerts: number; totalNotifications: number } {
    return {
      rules: this.rules.size,
      activeAlerts: this.getActiveAlerts().length,
      totalNotifications: this.notificationHistory.length
    };
  }

  /**
   * Clear alert history
   */
  clearHistory(): void {
    this.notificationHistory = [];
    void this.log?.info?.('Alert history cleared');
  }
}

/**
 * Create an alert manager
 * @param {{logger?: ModuleLogger, maxHistorySize?: number}} options
 * @returns {AlertManager}
 */
export function createAlertManager(options = {}): AlertManager {
  return new AlertManager(options);
}

/**
 * Create common alert rules
 * @returns {AlertRule[]}
 */
export function createCommonAlertRules(): AlertRule[] {
  return [
    {
      id: 'high-error-rate',
      name: 'High Error Rate',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'errorRate', operator: 'gt', threshold: 5 }
      ],
      severity: 'warning',
      cooldown: 300000 // 5 minutes
    },
    {
      id: 'critical-error-rate',
      name: 'Critical Error Rate',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'errorRate', operator: 'gt', threshold: 10 }
      ],
      severity: 'critical',
      cooldown: 60000 // 1 minute
    },
    {
      id: 'high-latency',
      name: 'High Latency',
      type: 'performance',
      enabled: true,
      conditions: [
        { metric: 'latency.p99', operator: 'gt', threshold: 1000 }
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
        { metric: 'tasks.completionRate', operator: 'lt', threshold: 80 }
      ],
      severity: 'warning',
      cooldown: 600000 // 10 minutes
    },
    {
      id: 'high-tool-failure',
      name: 'High Tool Failure Rate',
      type: 'business',
      enabled: true,
      conditions: [
        { metric: 'tools.failedCalls', operator: 'gt', threshold: 10 }
      ],
      severity: 'warning',
      cooldown: 300000
    }
  ];
}
