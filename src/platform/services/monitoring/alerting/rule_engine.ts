/**
 * Alert Rule Engine
 *
 * Evaluates alert rules against metrics, supports grouping,
 * suppression, and intelligent threshold management.
 */

import type {
  AlertRule,
  AlertCondition,
  AlertRuleType,
  AlertNotification
} from '../apm/types.js';
import type { ModuleLogger } from '../../../utils/logger/logger.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * Alert state
 */
export type AlertState = 'firing' | 'resolved' | 'suppressed' | 'pending';

/**
 * Alert group
 */
export interface AlertGroup {
  id: string;
  name: string;
  rules: string[]; // rule IDs
  wait: number; // group wait time in ms
  groupBy: string[]; // fields to group by
  notifications: string[]; // notification channel IDs
}

/**
 * Alert suppression rule
 */
export interface AlertSuppression {
  id: string;
  name: string;
  condition: SuppressionCondition;
  duration: number; // milliseconds
  active: boolean;
}

/**
 * Suppression condition
 */
export interface SuppressionCondition {
  matchLabels: Record<string, string>;
  matchExpressions?: Array<{
    key: string;
    operator: 'Equals' | 'NotEquals' | 'Matches' | 'DoesNotMatch';
    values: string[];
  }>;
}

/**
 * Active alert instance
 */
export interface ActiveAlert {
  id: string;
  ruleId: string;
  state: AlertState;
  start_time: string;
  lastUpdate: string;
  value: number;
  message: string;
  suppressionId?: string;
  groupId?: string;
  annotations: Record<string, string>;
}

/**
 * Rule engine configuration
 */
export interface RuleEngineConfig {
  evaluationInterval?: number; // milliseconds
  logger?: ModuleLogger;
}

/**
 * Alert rule engine
 */
export class AlertRuleEngine {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, AlertRule>} */
  private rules = new Map<string, AlertRule>();

  /** @type {Map<string, AlertGroup>} */
  private groups = new Map<string, AlertGroup>();

  /** @type {Map<string, AlertSuppression>} */
  private suppressions = new Map<string, AlertSuppression>();

  /** @type {Map<string, ActiveAlert>} */
  private activeAlerts = new Map<string, ActiveAlert>();

  /** @type {Map<string, NodeJS.Timeout>} */
  private pendingTimers = new Map<string, NodeJS.Timeout>();

  /** @type {NodeJS.Timeout | null} */
  private evaluationTimer: NodeJS.Timeout | null = null;

  /** @type {number} */
  private evaluationInterval: number;

  /** @type {(notification: AlertNotification) => void | Promise<void>} */
  private notificationCallback?: (notification: AlertNotification) => void | Promise<void>;

  /**
   * @param {RuleEngineConfig} config
   */
  constructor(config: RuleEngineConfig = {}) {
    this.log = config.logger || console;
    this.evaluationInterval = config.evaluationInterval || 30000; // 30 seconds

    void this.log?.info?.('AlertRuleEngine initialized', {
      evaluationInterval: this.evaluationInterval
    });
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

    // Clear any active alerts for this rule
    for (const [alertId, alert] of this.activeAlerts.entries()) {
      if (alert.ruleId === ruleId) {
        this.activeAlerts.delete(alertId);
      }
    }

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
   * Get a rule
   * @param {string} ruleId
   * @returns {AlertRule | undefined}
   */
  getRule(ruleId: string): AlertRule | undefined {
    return this.rules.get(ruleId);
  }

  /**
   * Get all rules
   * @returns {AlertRule[]}
   */
  getAllRules(): AlertRule[] {
    return Array.from(this.rules.values());
  }

  /**
   * Add an alert group
   * @param {AlertGroup} group
   */
  addGroup(group: AlertGroup): void {
    this.groups.set(group.id, group);
    void this.log?.info?.('Alert group added', { groupId: group.id, name: group.name });
  }

  /**
   * Remove an alert group
   * @param {string} groupId
   */
  removeGroup(groupId: string): void {
    this.groups.delete(groupId);
    void this.log?.info?.('Alert group removed', { groupId });
  }

  /**
   * Add a suppression rule
   * @param {AlertSuppression} suppression
   */
  addSuppression(suppression: AlertSuppression): void {
    this.suppressions.set(suppression.id, suppression);
    void this.log?.info?.('Alert suppression added', {
      suppressionId: suppression.id,
      name: suppression.name
    });
  }

  /**
   * Remove a suppression rule
   * @param {string} suppressionId
   */
  removeSuppression(suppressionId: string): void {
    this.suppressions.delete(suppressionId);
    void this.log?.info?.('Alert suppression removed', { suppressionId });
  }

  /**
   * Set notification callback
   * @param {(notification: AlertNotification) => void | Promise<void>} callback
   */
  onNotification(callback: (notification: AlertNotification) => void | Promise<void>): void {
    this.notificationCallback = callback;
  }

  /**
   * Evaluate metrics against rules
   * @param {string} ruleId
   * @param {Record<string, number>} metrics
   * @param {Record<string, string>} labels
   */
  async evaluate(ruleId: string, metrics: Record<string, number>, labels: Record<string, string> = {}): Promise<void> {
    const rule = this.rules.get(ruleId);
    if (!rule || !rule.enabled) {
      return;
    }

    // Check if alert should be suppressed
    const suppression = this._checkSuppression(labels);
    if (suppression) {
      void this.log?.debug?.('Alert suppressed', { ruleId, suppressionId: suppression.id });
      return;
    }

    // Evaluate conditions
    const triggered = this._evaluateConditions(rule, metrics);

    if (triggered) {
      await this._handleFiringAlert(rule, metrics, labels);
    } else {
      await this._handleResolvedAlert(ruleId);
    }
  }

  /**
   * Get active alerts
   * @param {{ruleId?: string, state?: AlertState}} options
   * @returns {ActiveAlert[]}
   */
  getActiveAlerts(options: { ruleId?: string; state?: AlertState } = {}): ActiveAlert[] {
    let alerts = Array.from(this.activeAlerts.values());

    if (options.ruleId) {
      alerts = alerts.filter(a => a.ruleId === options.ruleId);
    }

    if (options.state) {
      alerts = alerts.filter(a => a.state === options.state);
    }

    return alerts.sort((a, b) =>
      new Date(b.start_time).getTime() - new Date(a.start_time).getTime()
    );
  }

  /**
   * Acknowledge an alert
   * @param {string} alertId
   */
  acknowledgeAlert(alertId: string): void {
    const alert = this.activeAlerts.get(alertId);
    if (alert) {
      alert.state = 'resolved';
      void this.log?.info?.('Alert acknowledged', { alertId });
    }
  }

  /**
   * Get statistics
   * @returns {{rules: number, groups: number, suppressions: number, activeAlerts: number}}
   */
  getStats(): {
    rules: number;
    groups: number;
    suppressions: number;
    activeAlerts: number;
  } {
    return {
      rules: this.rules.size,
      groups: this.groups.size,
      suppressions: this.suppressions.size,
      activeAlerts: this.activeAlerts.size
    };
  }

  /**
   * Evaluate conditions against metrics
   * @param {AlertRule} rule
   * @param {Record<string, number>} metrics
   * @returns {boolean}
   * @private
   */
  _evaluateConditions(rule: AlertRule, metrics: Record<string, number>): boolean {
    for (const condition of rule.conditions) {
      const value = metrics[condition.metric];

      if (value === undefined) {
        continue; // Metric not available
      }

      let triggered = false;

      switch (condition.operator) {
        case 'gt':
          triggered = value > condition.threshold;
          break;
        case 'lt':
          triggered = value < condition.threshold;
          break;
        case 'eq':
          triggered = value === condition.threshold;
          break;
        case 'gte':
          triggered = value >= condition.threshold;
          break;
        case 'lte':
          triggered = value <= condition.threshold;
          break;
      }

      if (triggered) {
        return true;
      }
    }

    return false;
  }

  /**
   * Check if alert should be suppressed
   * @param {Record<string, string>} labels
   * @returns {AlertSuppression | undefined}
   * @private
   */
  _checkSuppression(labels: Record<string, string>): AlertSuppression | undefined {
    for (const suppression of this.suppressions.values()) {
      if (!suppression.active) {
        continue;
      }

      // Check match labels
      let matches = true;
      for (const [key, value] of Object.entries(suppression.condition.matchLabels)) {
        if (labels[key] !== value) {
          matches = false;
          break;
        }
      }

      if (matches) {
        return suppression;
      }
    }

    return undefined;
  }

  /**
   * Handle firing alert
   * @param {AlertRule} rule
   * @param {Record<string, number>} metrics
   * @param {Record<string, string>} labels
   * @private
   */
  async _handleFiringAlert(
    rule: AlertRule,
    metrics: Record<string, number>,
    labels: Record<string, string>
  ): Promise<void> {
    const existingAlert = Array.from(this.activeAlerts.values()).find(a => a.ruleId === rule.id);

    if (existingAlert) {
      // Update existing alert
      existingAlert.lastUpdate = new Date().toISOString();
      existingAlert.value = metrics[rule.conditions[0].metric] || 0;

      // Transition from pending to firing
      if (existingAlert.state === 'pending') {
        existingAlert.state = 'firing';
        await this._sendNotification(rule, existingAlert, labels);
      }
    } else {
      // Create new alert (start as pending)
      const alert: ActiveAlert = {
        id: uuidv4(),
        ruleId: rule.id,
        state: 'pending',
        start_time: new Date().toISOString(),
        lastUpdate: new Date().toISOString(),
        value: metrics[rule.conditions[0].metric] || 0,
        message: `${rule.name}: ${rule.conditions[0].metric} ${rule.conditions[0].operator} ${rule.conditions[0].threshold}`,
        annotations: labels
      };

      this.activeAlerts.set(alert.id, alert);

      // Check if we should skip pending state
      const condition = rule.conditions[0];
      if (!condition.duration || condition.duration === 0) {
        alert.state = 'firing';
        await this._sendNotification(rule, alert, labels);
      } else {
        // Set timer to transition to firing
        const timer = setTimeout(async () => {
          alert.state = 'firing';
          await this._sendNotification(rule, alert, labels);
          this.pendingTimers.delete(alert.id);
        }, condition.duration);

        this.pendingTimers.set(alert.id, timer);
      }

      void this.log?.warn?.('Alert triggered', { alertId: alert.id, ruleId: rule.id, state: alert.state });
    }
  }

  /**
   * Handle resolved alert
   * @param {string} ruleId
   * @private
   */
  async _handleResolvedAlert(ruleId: string): Promise<void> {
    const alert = Array.from(this.activeAlerts.values()).find(a => a.ruleId === ruleId);

    if (alert && alert.state !== 'resolved') {
      alert.state = 'resolved';

      // Clear pending timer if any
      const timer = this.pendingTimers.get(alert.id);
      if (timer) {
        clearTimeout(timer);
        this.pendingTimers.delete(alert.id);
      }

      void this.log?.info?.('Alert resolved', { alertId: alert.id, ruleId });
    }
  }

  /**
   * Send notification
   * @param {AlertRule} rule
   * @param {ActiveAlert} alert
   * @param {Record<string, string>} labels
   * @private
   */
  async _sendNotification(
    rule: AlertRule,
    alert: ActiveAlert,
    labels: Record<string, string>
  ): Promise<void> {
    if (!this.notificationCallback) {
      return;
    }

    // Check if alert belongs to a group
    const group = Array.from(this.groups.values()).find(g => g.rules.includes(rule.id));

    if (group) {
      // Group notification logic
      await this._sendGroupNotification(group, rule, alert, labels);
    } else {
      // Individual notification
      const notification: AlertNotification = {
        id: alert.id,
        ruleId: rule.id,
        ruleName: rule.name,
        severity: rule.severity,
        message: alert.message,
        timestamp: alert.start_time,
        data: {
          value: alert.value,
          labels,
          annotations: alert.annotations
        },
        acknowledged: false
      };

      try {
        await this.notificationCallback(notification);
      } catch (err) {
        void this.log?.error?.('Notification failed', { alertId: alert.id, error: err });
      }
    }
  }

  /**
   * Send group notification
   * @param {AlertGroup} group
   * @param {AlertRule} rule
   * @param {ActiveAlert} alert
   * @param {Record<string, string>} labels
   * @private
   */
  async _sendGroupNotification(
    group: AlertGroup,
    rule: AlertRule,
    alert: ActiveAlert,
    labels: Record<string, string>
  ): Promise<void> {
    // Wait for group wait time to batch notifications
    setTimeout(async () => {
      const notification: AlertNotification = {
        id: alert.id,
        ruleId: rule.id,
        ruleName: `[${group.name}] ${rule.name}`,
        severity: rule.severity,
        message: alert.message,
        timestamp: alert.start_time,
        data: {
          value: alert.value,
          labels,
          annotations: alert.annotations,
          groupId: group.id
        },
        acknowledged: false
      };

      try {
        await this.notificationCallback!(notification);
      } catch (err) {
        void this.log?.error?.('Group notification failed', { alertId: alert.id, error: err });
      }
    }, group.wait);
  }

  /**
   * Clear all active alerts
   */
  clearAlerts(): void {
    // Clear all pending timers
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();

    // Clear active alerts
    this.activeAlerts.clear();

    void this.log?.info?.('All alerts cleared');
  }
}

/**
 * Create an alert rule engine
 * @param {RuleEngineConfig} config
 * @returns {AlertRuleEngine}
 */
export function createAlertRuleEngine(config: RuleEngineConfig = {}): AlertRuleEngine {
  return new AlertRuleEngine(config);
}

/**
 * Create default alert groups
 * @returns {AlertGroup[]}
 */
export function createDefaultAlertGroups(): AlertGroup[] {
  return [
    {
      id: 'system-alerts',
      name: 'System Alerts',
      rules: ['high-cpu', 'high-memory', 'disk-full'],
      wait: 10000, // 10 seconds
      groupBy: ['host'],
      notifications: ['email', 'slack']
    },
    {
      id: 'performance-alerts',
      name: 'Performance Alerts',
      rules: ['high-latency', 'high-error-rate'],
      wait: 30000, // 30 seconds
      groupBy: ['endpoint'],
      notifications: ['email', 'pagerduty']
    }
  ];
}
