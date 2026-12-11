/**
 * T-036-04: 错误监控系统单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  ErrorMonitor,
  PresetAlertRules,
  ErrorCategory,
  ErrorSeverity,
  type ErrorStatistics,
  type Alert,
  globalErrorMonitor,
  ValidationError,
  NetworkError,
  DatabaseError,
  SystemError
} from '../../src/platform/utils/error/index.js';

describe('ErrorMonitor', () => {
  let monitor: ErrorMonitor;

  beforeEach(() => {
    monitor = new ErrorMonitor();
  });

  afterEach(() => {
    monitor.clearErrors();
    monitor.clearAlerts();
  });

  describe('Error Recording', () => {
    it('should record errors', () => {
      const error = new ValidationError('Test error');
      monitor.recordError(error);

      const errors = monitor.getRecentErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0].error).toBe(error);
    });

    it('should record error with source and metadata', () => {
      const error = new ValidationError('Test error');
      monitor.recordError(error, 'test-source', { userId: '123' });

      const errors = monitor.getRecentErrors();
      expect(errors[0].source).toBe('test-source');
      expect(errors[0].metadata).toEqual({ userId: '123' });
    });

    it('should limit stored errors', () => {
      monitor.setMaxStoredErrors(10);

      for (let i = 0; i < 20; i++) {
        monitor.recordError(new ValidationError(`Error ${i}`));
      }

      const errors = monitor.getRecentErrors();
      expect(errors.length).toBeLessThanOrEqual(10);
    });

    it('should clear errors', () => {
      monitor.recordError(new ValidationError('Test error'));
      monitor.clearErrors();

      const errors = monitor.getRecentErrors();
      expect(errors).toHaveLength(0);
    });
  });

  describe('Statistics', () => {
    it('should calculate statistics', () => {
      monitor.recordError(new ValidationError('Validation error'));
      monitor.recordError(new NetworkError('Network error'));
      monitor.recordError(new DatabaseError('Database error'));

      const stats = monitor.getStatistics();

      expect(stats.totalErrors).toBe(3);
      expect(stats.byCategory[ErrorCategory.VALIDATION]).toBe(1);
      expect(stats.byCategory[ErrorCategory.NETWORK]).toBe(1);
      expect(stats.byCategory[ErrorCategory.DATABASE]).toBe(1);
      expect(stats.byCode['VALIDATION_ERROR']).toBe(1);
      expect(stats.byCode['NETWORK_ERROR']).toBe(1);
      expect(stats.byCode['DATABASE_ERROR']).toBe(1);
    });

    it('should calculate error rate', async () => {
      // Record errors in quick succession
      for (let i = 0; i < 5; i++) {
        monitor.recordError(new ValidationError(`Error ${i}`));
      }

      const stats = monitor.getStatistics();
      // Error rate should be > 0 for recent errors
      expect(stats.errorRate).toBeGreaterThan(0);
    });

    it('should track error timestamps', () => {
      monitor.recordError(new ValidationError('Error 1'));

      const stats = monitor.getStatistics();

      expect(stats.firstErrorTime).toBeDefined();
      expect(stats.lastErrorTime).toBeDefined();
    });
  });

  describe('Error Filtering', () => {
    beforeEach(() => {
      monitor.recordError(new ValidationError('Validation error'));
      monitor.recordError(new NetworkError('Network error'));
      monitor.recordError(new DatabaseError('Database error'));
      monitor.recordError(new SystemError('System error'));
    });

    it('should get errors by category', () => {
      const validationErrors = monitor.getErrorsByCategory(ErrorCategory.VALIDATION);

      expect(validationErrors).toHaveLength(1);
      expect(validationErrors[0].error.code).toBe('VALIDATION_ERROR');
    });

    it('should get errors by severity', () => {
      // SystemError is CRITICAL
      const criticalErrors = monitor.getErrorsBySeverity(ErrorSeverity.CRITICAL);

      expect(criticalErrors).toHaveLength(1);
      expect(criticalErrors[0].error.code).toBe('SYSTEM_ERROR');
    });

    it('should get errors by code', () => {
      const networkErrors = monitor.getErrorsByCode('NETWORK_ERROR');

      expect(networkErrors).toHaveLength(1);
      expect(networkErrors[0].error.message).toBe('Network error');
    });

    it('should limit filtered results', () => {
      for (let i = 0; i < 10; i++) {
        monitor.recordError(new ValidationError(`Error ${i}`));
      }

      const errors = monitor.getErrorsByCategory(ErrorCategory.VALIDATION, 5);

      expect(errors.length).toBeLessThanOrEqual(5);
    });

    it('should get recent errors', () => {
      const recent = monitor.getRecentErrors(2);

      expect(recent).toHaveLength(2);
    });
  });

  describe('Alert Rules', () => {
    it('should add alert rule', () => {
      const rule = {
        name: 'test_rule',
        condition: (stats: ErrorStatistics) => stats.totalErrors > 5,
        handler: (alert: Alert) => {}
      };

      monitor.addAlertRule(rule);

      const rules = monitor.getAlertRules();
      expect(rules).toHaveLength(1);
      expect(rules[0].name).toBe('test_rule');
    });

    it('should remove alert rule', () => {
      const rule = {
        name: 'test_rule',
        condition: (stats: ErrorStatistics) => true,
        handler: (alert: Alert) => {}
      };

      monitor.addAlertRule(rule);
      expect(monitor.getAlertRules()).toHaveLength(1);

      monitor.removeAlertRule('test_rule');
      expect(monitor.getAlertRules()).toHaveLength(0);
    });

    it('should trigger alert when condition met', () => {
      let alertTriggered = false;

      monitor.addAlertRule({
        name: 'high_error_count',
        description: 'High error count detected',
        condition: (stats) => stats.totalErrors >= 5,
        handler: (alert) => {
          alertTriggered = true;
          expect(alert.ruleName).toBe('high_error_count');
        },
        cooldown: 0 // No cooldown for testing
      });

      // Trigger 5 errors
      for (let i = 0; i < 5; i++) {
        monitor.recordError(new ValidationError(`Error ${i}`));
      }

      expect(alertTriggered).toBe(true);
    });

    it('should respect cooldown period', async () => {
      let alertCount = 0;

      monitor.addAlertRule({
        name: 'test_alert',
        condition: (stats) => stats.totalErrors > 0,
        handler: (alert) => {
          alertCount++;
        },
        cooldown: 100 // 100ms cooldown
      });

      // First trigger
      monitor.recordError(new ValidationError('Error 1'));
      expect(alertCount).toBe(1);

      // Immediate second trigger (should be blocked by cooldown)
      monitor.recordError(new ValidationError('Error 2'));
      expect(alertCount).toBe(1);

      // Wait for cooldown
      await new Promise(resolve => setTimeout(resolve, 150));

      // Third trigger (should work after cooldown)
      monitor.recordError(new ValidationError('Error 3'));
      expect(alertCount).toBe(2);
    });

    it('should get alerts', () => {
      monitor.addAlertRule({
        name: 'test_alert',
        condition: (stats) => stats.totalErrors >= 1,
        handler: () => {},
        cooldown: 0
      });

      monitor.recordError(new ValidationError('Error'));

      const alerts = monitor.getAlerts();
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].ruleName).toBe('test_alert');
    });

    it('should limit alerts', () => {
      monitor.addAlertRule({
        name: 'test_alert',
        condition: (stats) => true,
        handler: () => {},
        cooldown: 0
      });

      for (let i = 0; i < 5; i++) {
        monitor.recordError(new ValidationError(`Error ${i}`));
      }

      const alerts = monitor.getAlerts(3);
      expect(alerts.length).toBeLessThanOrEqual(3);
    });

    it('should clear alerts', () => {
      monitor.addAlertRule({
        name: 'test_alert',
        condition: (stats) => true,
        handler: () => {},
        cooldown: 0
      });

      monitor.recordError(new ValidationError('Error'));
      expect(monitor.getAlerts().length).toBeGreaterThan(0);

      monitor.clearAlerts();
      expect(monitor.getAlerts()).toHaveLength(0);
    });
  });

  describe('Report Generation', () => {
    beforeEach(() => {
      const now = new Date();
      const oneHourAgo = new Date(now.getTime() - 3600000);

      // Record errors with specific timestamps
      for (let i = 0; i < 10; i++) {
        const error = new ValidationError(`Error ${i}`);
        const record: any = { error, timestamp: now.toISOString() };
        (monitor as any).errors.push(record);
      }
    });

    it('should generate report', () => {
      const report = monitor.generateReport();

      expect(report.reportId).toBeDefined();
      expect(report.timeRange).toBeDefined();
      expect(report.statistics).toBeDefined();
      expect(report.errors).toBeDefined();
      expect(report.generatedAt).toBeDefined();
    });

    it('should filter report by time range', () => {
      const now = new Date();
      const oneHourAgo = new Date(now.getTime() - 3600000);

      const report = monitor.generateReport({
        startTime: oneHourAgo,
        endTime: now
      });

      expect(report.timeRange.start).toBe(oneHourAgo.toISOString());
      expect(report.timeRange.end).toBe(now.toISOString());
    });

    it('should paginate errors in report', () => {
      const report = monitor.generateReport({
        page: 1,
        pageSize: 5
      });

      expect(report.errors.page).toBe(1);
      expect(report.errors.pageSize).toBe(5);
      expect(report.errors.items.length).toBeLessThanOrEqual(5);
    });
  });
});

describe('PresetAlertRules', () => {
  let monitor: ErrorMonitor;

  beforeEach(() => {
    monitor = new ErrorMonitor();
  });

  afterEach(() => {
    monitor.clearErrors();
    monitor.clearAlerts();
  });

  it('should create high error rate alert rule', () => {
    const rule = PresetAlertRules.highErrorRate(5);

    expect(rule.name).toBe('high_error_rate');
    expect(rule.description).toContain('5');

    // Test condition
    const stats: ErrorStatistics = {
      totalErrors: 10,
      byCategory: {} as any,
      bySeverity: {} as any,
      byCode: {},
      errorRate: 6
    };

    expect(rule.condition(stats)).toBe(true);
  });

  it('should create critical error alert rule', () => {
    const rule = PresetAlertRules.criticalError();

    expect(rule.name).toBe('critical_error');

    const stats: ErrorStatistics = {
      totalErrors: 1,
      byCategory: {} as any,
      bySeverity: { [ErrorSeverity.CRITICAL]: 1 } as any,
      byCode: {},
      errorRate: 0
    };

    expect(rule.condition(stats)).toBe(true);
  });

  it('should create database error alert rule', () => {
    const rule = PresetAlertRules.databaseError(3);

    expect(rule.name).toBe('database_error');

    const stats: ErrorStatistics = {
      totalErrors: 5,
      byCategory: { [ErrorCategory.DATABASE]: 5 } as any,
      bySeverity: {} as any,
      byCode: {},
      errorRate: 0
    };

    expect(rule.condition(stats)).toBe(true);
  });

  it('should create network error alert rule', () => {
    const rule = PresetAlertRules.networkError(10);

    expect(rule.name).toBe('network_error');

    const stats: ErrorStatistics = {
      totalErrors: 15,
      byCategory: { [ErrorCategory.NETWORK]: 15 } as any,
      bySeverity: {} as any,
      byCode: {},
      errorRate: 0
    };

    expect(rule.condition(stats)).toBe(true);
  });

  it('should create total errors alert rule', () => {
    const rule = PresetAlertRules.totalErrors(100);

    expect(rule.name).toBe('total_errors');

    const stats: ErrorStatistics = {
      totalErrors: 150,
      byCategory: {} as any,
      bySeverity: {} as any,
      byCode: {},
      errorRate: 0
    };

    expect(rule.condition(stats)).toBe(true);
  });
});

describe('Global Error Monitor', () => {
  it('should export global instance', () => {
    expect(globalErrorMonitor).toBeInstanceOf(ErrorMonitor);
  });

  it('should be usable across the application', () => {
    const error = new ValidationError('Test error');

    globalErrorMonitor.recordError(error);

    const errors = globalErrorMonitor.getRecentErrors();
    expect(errors.length).toBeGreaterThan(0);

    globalErrorMonitor.clearErrors();
  });
});
