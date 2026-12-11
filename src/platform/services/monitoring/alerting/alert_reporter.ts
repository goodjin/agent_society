/**
 * Alert Reporter
 *
 * Generates alert reports and summaries.
 */

import type { AlertHistoryEntry, AlertStatistics } from './alert_history.js';
import type { ModuleLogger } from '../../../utils/logger/logger.js';

/**
 * Report time range
 */
export type ReportTimeRange = 'hour' | 'day' | 'week' | 'month' | 'custom';

/**
 * Report format
 */
export type ReportFormat = 'json' | 'html' | 'markdown' | 'text';

/**
 * Report configuration
 */
export interface ReportConfig {
  timeRange: ReportTimeRange;
  startTime?: Date;
  endTime?: Date;
  format: ReportFormat;
  includeDetails?: boolean;
  groupBy?: 'severity' | 'rule' | 'time';
}

/**
 * Alert report data
 */
export interface AlertReport {
  generatedAt: string;
  timeRange: {
    start: string;
    end: string;
    type: ReportTimeRange;
  };
  summary: {
    total: number;
    critical: number;
    warning: number;
    info: number;
    acknowledged: number;
    unacknowledged: number;
  };
  statistics: {
    avgDuration: number;
    maxDuration: number;
    minDuration: number;
    byRule: Record<string, number>;
    bySeverity: Record<string, number>;
  };
  topAlerts: AlertHistoryEntry[];
  details?: AlertHistoryEntry[];
}

/**
 * Alert reporter
 */
export class AlertReporter {
  /** @type {ModuleLogger} */
  private log;

  /**
   * @param {ModuleLogger} logger
   */
  constructor(logger?: ModuleLogger) {
    this.log = logger || console;
  }

  /**
   * Generate alert report
   * @param {AlertHistoryEntry[]} alerts
   * @param {ReportConfig} config
   * @returns {AlertReport}
   */
  generateReport(alerts: AlertHistoryEntry[], config: ReportConfig): AlertReport {
    const { startTime, endTime } = this._getTimeRange(config.timeRange, config.startTime, config.endTime);

    // Filter alerts by time range
    const filteredAlerts = alerts.filter(a => {
      const timestamp = new Date(a.timestamp).getTime();
      return timestamp >= startTime.getTime() && timestamp <= endTime.getTime();
    });

    // Generate report
    const report: AlertReport = {
      generatedAt: new Date().toISOString(),
      timeRange: {
        start: startTime.toISOString(),
        end: endTime.toISOString(),
        type: config.timeRange
      },
      summary: this._generateSummary(filteredAlerts),
      statistics: this._generateStatistics(filteredAlerts),
      topAlerts: this._getTopAlerts(filteredAlerts),
      details: config.includeDetails ? filteredAlerts : undefined
    };

    void this.log?.info?.('Alert report generated', {
      timeRange: config.timeRange,
      totalAlerts: report.summary.total
    });

    return report;
  }

  /**
   * Format report
   * @param {AlertReport} report
   * @param {ReportFormat} format
   * @returns {string}
   */
  formatReport(report: AlertReport, format: ReportFormat): string {
    switch (format) {
      case 'json':
        return this._formatAsJSON(report);
      case 'html':
        return this._formatAsHTML(report);
      case 'markdown':
        return this._formatAsMarkdown(report);
      case 'text':
        return this._formatAsText(report);
      default:
        throw new Error(`Unsupported format: ${format}`);
    }
  }

  /**
   * Get time range
   * @param {ReportTimeRange} timeRange
   * @param {Date} customStart
   * @param {Date} customEnd
   * @returns {{startTime: Date, endTime: Date}}
   * @private
   */
  _getTimeRange(
    timeRange: ReportTimeRange,
    customStart?: Date,
    customEnd?: Date
  ): { startTime: Date; endTime: Date } {
    const now = new Date();
    let startTime: Date;
    let endTime: Date = now;

    if (timeRange === 'custom' && customStart && customEnd) {
      return { startTime: customStart, endTime: customEnd };
    }

    switch (timeRange) {
      case 'hour':
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
        break;
      case 'day':
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case 'week':
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }

    return { startTime, endTime };
  }

  /**
   * Generate summary
   * @param {AlertHistoryEntry[]} alerts
   * @returns {AlertReport['summary']}
   * @private
   */
  _generateSummary(alerts: AlertHistoryEntry[]): AlertReport['summary'] {
    const summary = {
      total: alerts.length,
      critical: 0,
      warning: 0,
      info: 0,
      acknowledged: 0,
      unacknowledged: 0
    };

    for (const alert of alerts) {
      summary[alert.severity]++;
      if (alert.acknowledged) {
        summary.acknowledged++;
      } else {
        summary.unacknowledged++;
      }
    }

    return summary;
  }

  /**
   * Generate statistics
   * @param {AlertHistoryEntry[]} alerts
   * @returns {AlertReport['statistics']}
   * @private
   */
  _generateStatistics(alerts: AlertHistoryEntry[]): AlertReport['statistics'] {
    const stats: AlertReport['statistics'] = {
      avgDuration: 0,
      maxDuration: 0,
      minDuration: 0,
      byRule: {},
      bySeverity: {}
    };

    const durations: number[] = [];

    for (const alert of alerts) {
      // Count by rule
      stats.byRule[alert.ruleName] = (stats.byRule[alert.ruleName] || 0) + 1;

      // Count by severity
      stats.bySeverity[alert.severity] = (stats.bySeverity[alert.severity] || 0) + 1;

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
   * Get top alerts
   * @param {AlertHistoryEntry[]} alerts
   * @returns {AlertHistoryEntry[]}
   * @private
   */
  _getTopAlerts(alerts: AlertHistoryEntry[]): AlertHistoryEntry[] {
    // Sort by severity (critical first) and then by time
    const sorted = [...alerts].sort((a, b) => {
      const severityOrder = { critical: 0, warning: 1, info: 2 };
      const aSeverity = severityOrder[a.severity as keyof typeof severityOrder] ?? 3;
      const bSeverity = severityOrder[b.severity as keyof typeof severityOrder] ?? 3;

      if (aSeverity !== bSeverity) {
        return aSeverity - bSeverity;
      }

      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });

    return sorted.slice(0, 20);
  }

  /**
   * Format as JSON
   * @param {AlertReport} report
   * @returns {string}
   * @private
   */
  _formatAsJSON(report: AlertReport): string {
    return JSON.stringify(report, null, 2);
  }

  /**
   * Format as HTML
   * @param {AlertReport} report
   * @returns {string}
   * @private
   */
  _formatAsHTML(report: AlertReport): string {
    const topAlertsRows = report.topAlerts.map(alert => `
      <tr>
        <td>${alert.timestamp}</td>
        <td><span class="severity-${alert.severity}">${alert.severity}</span></td>
        <td>${alert.ruleName}</td>
        <td>${alert.message}</td>
      </tr>
    `).join('');

    return `
<!DOCTYPE html>
<html>
<head>
  <title>Alert Report - ${report.timeRange.type}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    h1 { color: #333; }
    .summary { display: flex; gap: 20px; margin: 20px 0; }
    .summary-card { flex: 1; padding: 15px; background: #f5f5f5; border-radius: 5px; }
    .summary-card h3 { margin: 0 0 10px 0; }
    .summary-card .value { font-size: 24px; font-weight: bold; }
    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
    th, td { padding: 10px; text-align: left; border-bottom: 1px solid #ddd; }
    th { background: #f0f0f0; }
    .severity-critical { color: #dc3545; font-weight: bold; }
    .severity-warning { color: #ffc107; font-weight: bold; }
    .severity-info { color: #17a2b8; font-weight: bold; }
  </style>
</head>
<body>
  <h1>Alert Report - ${report.timeRange.type.toUpperCase()}</h1>
  <p>Generated: ${report.generatedAt}</p>
  <p>Time Range: ${report.timeRange.start} to ${report.timeRange.end}</p>

  <div class="summary">
    <div class="summary-card">
      <h3>Total Alerts</h3>
      <div class="value">${report.summary.total}</div>
    </div>
    <div class="summary-card">
      <h3>Critical</h3>
      <div class="value" style="color: #dc3545;">${report.summary.critical}</div>
    </div>
    <div class="summary-card">
      <h3>Warning</h3>
      <div class="value" style="color: #ffc107;">${report.summary.warning}</div>
    </div>
    <div class="summary-card">
      <h3>Info</h3>
      <div class="value" style="color: #17a2b8;">${report.summary.info}</div>
    </div>
  </div>

  <h2>Top Alerts</h2>
  <table>
    <thead>
      <tr>
        <th>Time</th>
        <th>Severity</th>
        <th>Rule</th>
        <th>Message</th>
      </tr>
    </thead>
    <tbody>
      ${topAlertsRows}
    </tbody>
  </table>
</body>
</html>
    `;
  }

  /**
   * Format as Markdown
   * @param {AlertReport} report
   * @returns {string}
   * @private
   */
  _formatAsMarkdown(report: AlertReport): string {
    const topAlertsTable = report.topAlerts.map(alert => {
      const emoji = alert.severity === 'critical' ? '🔴' : alert.severity === 'warning' ? '🟡' : '🔵';
      return `| ${alert.timestamp} | ${emoji} ${alert.severity} | ${alert.ruleName} | ${alert.message} |`;
    }).join('\n');

    return `
# Alert Report - ${report.timeRange.type.toUpperCase()}

**Generated:** ${report.generatedAt}
**Time Range:** ${report.timeRange.start} to ${report.timeRange.end}

## Summary

| Metric | Count |
|--------|-------|
| Total Alerts | ${report.summary.total} |
| Critical | ${report.summary.critical} |
| Warning | ${report.summary.warning} |
| Info | ${report.summary.info} |
| Acknowledged | ${report.summary.acknowledged} |
| Unacknowledged | ${report.summary.unacknowledged} |

## Statistics

- **Average Duration:** ${report.statistics.avgDuration.toFixed(0)} ms
- **Max Duration:** ${report.statistics.maxDuration} ms
- **Min Duration:** ${report.statistics.minDuration} ms

## Top Alerts

| Time | Severity | Rule | Message |
|------|----------|------|---------|
${topAlertsTable}
    `.trim();
  }

  /**
   * Format as text
   * @param {AlertReport} report
   * @returns {string}
   * @private
   */
  _formatAsText(report: AlertReport): string {
    const lines: string[] = [];

    lines.push('='.repeat(60));
    lines.push(`ALERT REPORT - ${report.timeRange.type.toUpperCase()}`);
    lines.push('='.repeat(60));
    lines.push(`Generated: ${report.generatedAt}`);
    lines.push(`Time Range: ${report.timeRange.start} to ${report.timeRange.end}`);
    lines.push('');

    lines.push('-'.repeat(60));
    lines.push('SUMMARY');
    lines.push('-'.repeat(60));
    lines.push(`Total Alerts: ${report.summary.total}`);
    lines.push(`Critical: ${report.summary.critical}`);
    lines.push(`Warning: ${report.summary.warning}`);
    lines.push(`Info: ${report.summary.info}`);
    lines.push(`Acknowledged: ${report.summary.acknowledged}`);
    lines.push(`Unacknowledged: ${report.summary.unacknowledged}`);
    lines.push('');

    lines.push('-'.repeat(60));
    lines.push('STATISTICS');
    lines.push('-'.repeat(60));
    lines.push(`Average Duration: ${report.statistics.avgDuration.toFixed(0)} ms`);
    lines.push(`Max Duration: ${report.statistics.maxDuration} ms`);
    lines.push(`Min Duration: ${report.statistics.minDuration} ms`);
    lines.push('');

    lines.push('-'.repeat(60));
    lines.push('TOP ALERTS');
    lines.push('-'.repeat(60));

    for (const alert of report.topAlerts) {
      const emoji = alert.severity === 'critical' ? '🔴' : alert.severity === 'warning' ? '🟡' : '🔵';
      lines.push(`${emoji} [${alert.severity.toUpperCase()}] ${alert.ruleName}`);
      lines.push(`  Time: ${alert.timestamp}`);
      lines.push(`  Message: ${alert.message}`);
      lines.push('');
    }

    return lines.join('\n');
  }
}

/**
 * Create an alert reporter
 * @param {ModuleLogger} logger
 * @returns {AlertReporter}
 */
export function createAlertReporter(logger?: ModuleLogger): AlertReporter {
  return new AlertReporter(logger);
}
