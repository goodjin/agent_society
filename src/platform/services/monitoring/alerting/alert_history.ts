/**
 * Alert History Manager
 *
 * Manages alert history, provides querying and reporting capabilities.
 */

import type { AlertNotification } from '../apm/types.js';
import type { ModuleLogger } from '../../../utils/logger/logger.js';

/**
 * Alert history entry
 */
export interface AlertHistoryEntry extends AlertNotification {
  resolvedAt?: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  duration?: number; // milliseconds
  escalationLevel?: number;
  labels?: Record<string, string>;
}

/**
 * History query options
 */
export interface HistoryQueryOptions {
  ruleId?: string;
  severity?: string;
  startTime?: Date;
  endTime?: Date;
  acknowledged?: boolean;
  limit?: number;
  offset?: number;
}

/**
 * Alert statistics
 */
export interface AlertStatistics {
  total: number;
  bySeverity: Record<string, number>;
  byRule: Record<string, number>;
  acknowledged: number;
  unacknowledged: number;
  avgDuration: number;
  maxDuration: number;
  minDuration: number;
}

/**
 * Alert history manager
 */
export class AlertHistoryManager {
  /** @type {ModuleLogger} */
  private log;

  /** @type {AlertHistoryEntry[]} */
  private history: AlertHistoryEntry[] = [];

  /** @type {number} */
  private maxHistorySize: number;

  /**
   * @param {{logger?: ModuleLogger, maxHistorySize?: number}} options
   */
  constructor(options: { logger?: ModuleLogger; maxHistorySize?: number } = {}) {
    this.log = options.logger || console;
    this.maxHistorySize = options.maxHistorySize || 10000;

    void this.log?.info?.('AlertHistoryManager initialized', {
      maxHistorySize: this.maxHistorySize
    });
  }

  /**
   * Add an alert to history
   * @param {AlertNotification} alert
   */
  add(alert: AlertNotification): void {
    const entry: AlertHistoryEntry = { ...alert };
    this.history.push(entry);

    // Trim if over size limit
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }

    void this.log?.debug?.('Alert added to history', {
      alertId: alert.id,
      ruleId: alert.ruleId,
      severity: alert.severity
    });
  }

  /**
   * Resolve an alert
   * @param {string} alertId
   */
  resolve(alertId: string): void {
    const alert = this.history.find(a => a.id === alertId);
    if (alert) {
      alert.resolvedAt = new Date().toISOString();

      if (alert.timestamp) {
        alert.duration = new Date(alert.resolvedAt).getTime() - new Date(alert.timestamp).getTime();
      }

      void this.log?.info?.('Alert resolved', { alertId, duration: alert.duration });
    }
  }

  /**
   * Acknowledge an alert
   * @param {string} alertId
   * @param {string} acknowledgedBy
   */
  acknowledge(alertId: string, acknowledgedBy: string): void {
    const alert = this.history.find(a => a.id === alertId);
    if (alert) {
      alert.acknowledged = true;
      alert.acknowledgedBy = acknowledgedBy;
      alert.acknowledgedAt = new Date().toISOString();

      void this.log?.info?.('Alert acknowledged', {
        alertId,
        acknowledgedBy
      });
    }
  }

  /**
   * Query alert history
   * @param {HistoryQueryOptions} options
   * @returns {AlertHistoryEntry[]}
   */
  query(options: HistoryQueryOptions = {}): AlertHistoryEntry[] {
    let results = [...this.history];

    // Filter by rule ID
    if (options.ruleId) {
      results = results.filter(a => a.ruleId === options.ruleId);
    }

    // Filter by severity
    if (options.severity) {
      results = results.filter(a => a.severity === options.severity);
    }

    // Filter by time range
    if (options.startTime) {
      results = results.filter(a => new Date(a.timestamp) >= options.startTime!);
    }

    if (options.endTime) {
      results = results.filter(a => new Date(a.timestamp) <= options.endTime!);
    }

    // Filter by acknowledgment status
    if (options.acknowledged !== undefined) {
      results = results.filter(a => a.acknowledged === options.acknowledged);
    }

    // Sort by timestamp descending
    results.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // Pagination
    if (options.offset) {
      results = results.slice(options.offset);
    }

    if (options.limit) {
      results = results.slice(0, options.limit);
    }

    return results;
  }

  /**
   * Get statistics
   * @param {{startTime?: Date, endTime?: Date}} options
   * @returns {AlertStatistics}
   */
  getStatistics(options: { startTime?: Date; endTime?: Date } = {}): AlertStatistics {
    const alerts = this.query(options);

    const stats: AlertStatistics = {
      total: alerts.length,
      bySeverity: {},
      byRule: {},
      acknowledged: 0,
      unacknowledged: 0,
      avgDuration: 0,
      maxDuration: 0,
      minDuration: 0
    };

    const durations: number[] = [];

    for (const alert of alerts) {
      // Count by severity
      stats.bySeverity[alert.severity] = (stats.bySeverity[alert.severity] || 0) + 1;

      // Count by rule
      stats.byRule[alert.ruleId] = (stats.byRule[alert.ruleId] || 0) + 1;

      // Count acknowledged
      if (alert.acknowledged) {
        stats.acknowledged++;
      } else {
        stats.unacknowledged++;
      }

      // Collect durations
      if (alert.duration) {
        durations.push(alert.duration);
      }
    }

    // Calculate duration statistics
    if (durations.length > 0) {
      stats.avgDuration = durations.reduce((a, b) => a + b, 0) / durations.length;
      stats.maxDuration = Math.max(...durations);
      stats.minDuration = Math.min(...durations);
    }

    return stats;
  }

  /**
   * Get active alerts (not resolved)
   * @returns {AlertHistoryEntry[]}
   */
  getActiveAlerts(): AlertHistoryEntry[] {
    return this.history.filter(a => !a.resolvedAt);
  }

  /**
   * Get recent alerts
   * @param {number} count
   * @returns {AlertHistoryEntry[]}
   */
  getRecentAlerts(count: number = 100): AlertHistoryEntry[] {
    return this.query({ limit: count });
  }

  /**
   * Clear old history
   * @param {number} daysToKeep
   */
  clearOldHistory(daysToKeep: number = 30): void {
    const cutoff = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000);
    const beforeCount = this.history.length;

    this.history = this.history.filter(a => new Date(a.timestamp) >= cutoff);

    const removedCount = beforeCount - this.history.length;
    void this.log?.info?.('Old history cleared', { removedCount, remainingCount: this.history.length });
  }

  /**
   * Clear all history
   */
  clearAll(): void {
    const count = this.history.length;
    this.history = [];
    void this.log?.info?.('All history cleared', { count });
  }

  /**
   * Export history as JSON
   * @param {HistoryQueryOptions} options
   * @returns {string}
   */
  exportAsJSON(options: HistoryQueryOptions = {}): string {
    const alerts = this.query(options);
    return JSON.stringify(alerts, null, 2);
  }

  /**
   * Get history size
   * @returns {number}
   */
  size(): number {
    return this.history.length;
  }
}

/**
 * Create an alert history manager
 * @param {{logger?: ModuleLogger, maxHistorySize?: number}} options
 * @returns {AlertHistoryManager}
 */
export function createAlertHistoryManager(options: { logger?: ModuleLogger; maxHistorySize?: number } = {}): AlertHistoryManager {
  return new AlertHistoryManager(options);
}
