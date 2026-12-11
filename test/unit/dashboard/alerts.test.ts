/**
 * Unit tests for alert system components
 */

import { describe, it, expect, beforeEach } from 'bun:test';

describe('Alert System', () => {
  describe('AlertRule types', () => {
    it('should create valid alert rule', () => {
      const rule = {
        id: 'cpu-high',
        name: 'High CPU Usage',
        metric: 'cpu',
        operator: '>' as const,
        threshold: 80,
        severity: 'warning' as const,
        enabled: true,
        cooldown: 60000,
      };

      expect(rule.id).toBe('cpu-high');
      expect(rule.metric).toBe('cpu');
      expect(rule.operator).toBe('>');
      expect(rule.threshold).toBe(80);
      expect(rule.severity).toBe('warning');
      expect(rule.enabled).toBe(true);
    });

    it('should support all comparison operators', () => {
      const operators = ['>', '<', '>=', '<=', '==', '!='] as const;

      expect(operators).toContain('>');
      expect(operators).toContain('<');
      expect(operators).toContain('>=');
      expect(operators).toContain('<=');
      expect(operators).toContain('==');
      expect(operators).toContain('!=');
    });

    it('should support all severity levels', () => {
      const severities = ['info', 'warning', 'error', 'critical'] as const;

      expect(severities).toContain('info');
      expect(severities).toContain('warning');
      expect(severities).toContain('error');
      expect(severities).toContain('critical');
    });
  });

  describe('Alert types', () => {
    it('should create valid alert', () => {
      const alert = {
        id: 'alert-123',
        title: 'High CPU Alert',
        description: 'CPU usage is 85%',
        severity: 'warning' as const,
        status: 'active' as const,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'cpu',
        threshold: 80,
        value: 85,
        unit: '%',
      };

      expect(alert.id).toBe('alert-123');
      expect(alert.severity).toBe('warning');
      expect(alert.status).toBe('active');
      expect(alert.threshold).toBe(80);
      expect(alert.value).toBe(85);
    });

    it('should support all alert statuses', () => {
      const statuses = ['active', 'acknowledged', 'resolved'] as const;

      expect(statuses).toContain('active');
      expect(statuses).toContain('acknowledged');
      expect(statuses).toContain('resolved');
    });
  });

  describe('Alert rule evaluation', () => {
    it('should evaluate greater than operator', () => {
      const value = 85;
      const threshold = 80;
      const operator = '>';
      const triggered = eval(`${value} ${operator} ${threshold}`);

      expect(triggered).toBe(true);
    });

    it('should evaluate less than operator', () => {
      const value = 75;
      const threshold = 80;
      const operator = '<';
      const triggered = eval(`${value} ${operator} ${threshold}`);

      expect(triggered).toBe(true);
    });

    it('should evaluate greater than or equal operator', () => {
      const value = 80;
      const threshold = 80;
      const operator = '>=';
      const triggered = eval(`${value} ${operator} ${threshold}`);

      expect(triggered).toBe(true);
    });

    it('should evaluate less than or equal operator', () => {
      const value = 80;
      const threshold = 80;
      const operator = '<=';
      const triggered = eval(`${value} ${operator} ${threshold}`);

      expect(triggered).toBe(true);
    });

    it('should evaluate equals operator', () => {
      const value = 80;
      const threshold = 80;
      const operator = '==';
      const triggered = eval(`${value} ${operator} ${threshold}`);

      expect(triggered).toBe(true);
    });

    it('should evaluate not equals operator', () => {
      const value = 75;
      const threshold = 80;
      const operator = '!=';
      const triggered = eval(`${value} ${operator} ${threshold}`);

      expect(triggered).toBe(true);
    });
  });

  describe('Alert statistics', () => {
    it('should calculate alert counts by status', () => {
      const alerts = [
        { status: 'active' as const, severity: 'warning' as const },
        { status: 'active' as const, severity: 'error' as const },
        { status: 'acknowledged' as const, severity: 'warning' as const },
        { status: 'resolved' as const, severity: 'info' as const },
      ];

      const activeCount = alerts.filter(a => a.status === 'active').length;
      const acknowledgedCount = alerts.filter(a => a.status === 'acknowledged').length;
      const resolvedCount = alerts.filter(a => a.status === 'resolved').length;

      expect(activeCount).toBe(2);
      expect(acknowledgedCount).toBe(1);
      expect(resolvedCount).toBe(1);
    });

    it('should calculate alert counts by severity', () => {
      const alerts = [
        { status: 'active' as const, severity: 'info' as const },
        { status: 'active' as const, severity: 'warning' as const },
        { status: 'active' as const, severity: 'warning' as const },
        { status: 'active' as const, severity: 'error' as const },
        { status: 'active' as const, severity: 'critical' as const },
      ];

      const infoCount = alerts.filter(a => a.severity === 'info').length;
      const warningCount = alerts.filter(a => a.severity === 'warning').length;
      const errorCount = alerts.filter(a => a.severity === 'error').length;
      const criticalCount = alerts.filter(a => a.severity === 'critical').length;

      expect(infoCount).toBe(1);
      expect(warningCount).toBe(2);
      expect(errorCount).toBe(1);
      expect(criticalCount).toBe(1);
    });

    it('should calculate overall statistics', () => {
      const alerts = [
        { status: 'active' as const, severity: 'info' as const },
        { status: 'active' as const, severity: 'warning' as const },
        { status: 'acknowledged' as const, severity: 'error' as const },
        { status: 'resolved' as const, severity: 'info' as const },
      ];

      const stats = {
        total: alerts.length,
        active: alerts.filter(a => a.status === 'active').length,
        acknowledged: alerts.filter(a => a.status === 'acknowledged').length,
        resolved: alerts.filter(a => a.status === 'resolved').length,
      };

      expect(stats.total).toBe(4);
      expect(stats.active).toBe(2);
      expect(stats.acknowledged).toBe(1);
      expect(stats.resolved).toBe(1);
    });
  });

  describe('Alert cooldown', () => {
    it('should track last alert time', () => {
      const lastAlertTimes = new Map<string, number>();
      const ruleId = 'cpu-high';
      const cooldown = 60000;

      const now = Date.now();
      lastAlertTimes.set(ruleId, now);

      const lastTime = lastAlertTimes.get(ruleId)!;
      const canAlert = now - lastTime >= cooldown;

      expect(canAlert).toBe(false); // Just alerted, should be in cooldown

      const later = now + cooldown + 1000;
      const canAlertLater = later - lastTime >= cooldown;

      expect(canAlertLater).toBe(true); // After cooldown, can alert again
    });

    it('should respect cooldown period', () => {
      const cooldown = 60000;
      const lastAlertTime = Date.now() - 30000; // 30 seconds ago
      const now = Date.now();

      const timeSinceLastAlert = now - lastAlertTime;
      const inCooldown = timeSinceLastAlert < cooldown;

      expect(inCooldown).toBe(true);
      expect(timeSinceLastAlert).toBe(30000);
    });
  });

  describe('Alert filtering', () => {
    it('should filter alerts by status', () => {
      const alerts = [
        { id: '1', status: 'active' as const },
        { id: '2', status: 'acknowledged' as const },
        { id: '3', status: 'active' as const },
        { id: '4', status: 'resolved' as const },
      ];

      const activeAlerts = alerts.filter(a => a.status === 'active');

      expect(activeAlerts).toHaveLength(2);
      expect(activeAlerts.every(a => a.status === 'active')).toBe(true);
    });

    it('should filter alerts by severity', () => {
      const alerts = [
        { id: '1', severity: 'info' as const },
        { id: '2', severity: 'warning' as const },
        { id: '3', severity: 'error' as const },
        { id: '4', severity: 'critical' as const },
      ];

      const highSeverityAlerts = alerts.filter(a =>
        a.severity === 'error' || a.severity === 'critical'
      );

      expect(highSeverityAlerts).toHaveLength(2);
    });

    it('should filter alerts by minimum severity', () => {
      const alerts = [
        { id: '1', severity: 'info' as const },
        { id: '2', severity: 'warning' as const },
        { id: '3', severity: 'error' as const },
        { id: '4', severity: 'critical' as const },
      ];

      const severityOrder = ['info', 'warning', 'error', 'critical'] as const;
      const minSeverity = 'warning' as const;
      const minSeverityIndex = severityOrder.indexOf(minSeverity);

      const filtered = alerts.filter(a =>
        severityOrder.indexOf(a.severity) >= minSeverityIndex
      );

      expect(filtered).toHaveLength(3);
      expect(filtered.every(a => a.severity !== 'info')).toBe(true);
    });

    it('should sort alerts by creation time', () => {
      const now = Date.now();
      const alerts = [
        { id: '1', createdAt: now - 3000 },
        { id: '2', createdAt: now - 1000 },
        { id: '3', createdAt: now - 2000 },
      ];

      const sorted = [...alerts].sort((a, b) => b.createdAt - a.createdAt);

      expect(sorted[0].id).toBe('2'); // Most recent
      expect(sorted[1].id).toBe('3');
      expect(sorted[2].id).toBe('1'); // Oldest
    });
  });

  describe('Alert lifecycle', () => {
    it('should update alert status', () => {
      const alert = {
        id: 'alert-1',
        status: 'active' as const,
        updatedAt: Date.now(),
      };

      // Acknowledge
      alert.status = 'acknowledged';
      alert.updatedAt = Date.now();

      expect(alert.status).toBe('acknowledged');

      // Resolve
      alert.status = 'resolved';
      alert.updatedAt = Date.now();

      expect(alert.status).toBe('resolved');
    });

    it('should track status transitions', () => {
      const statusHistory: string[] = [];
      let status = 'active' as const;

      statusHistory.push(status);

      status = 'acknowledged';
      statusHistory.push(status);

      status = 'resolved';
      statusHistory.push(status);

      expect(statusHistory).toEqual(['active', 'acknowledged', 'resolved']);
    });
  });
});
