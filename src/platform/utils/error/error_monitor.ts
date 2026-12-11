/**
 * T-036-04: 错误监控系统
 *
 * 实现错误统计、告警、报告和仪表板功能。
 */

import { BaseError, ErrorCategory, ErrorSeverity } from './base_error.js';

/**
 * 错误统计信息
 */
export interface ErrorStatistics {
  /** 总错误数 */
  totalErrors: number;
  /** 按类别统计 */
  byCategory: Record<ErrorCategory, number>;
  /** 按严重级别统计 */
  bySeverity: Record<ErrorSeverity, number>;
  /** 按错误码统计 */
  byCode: Record<string, number>;
  /** 错误率（每分钟） */
  errorRate: number;
  /** 最近错误时间 */
  lastErrorTime?: string;
  /** 首次错误时间 */
  firstErrorTime?: string;
}

/**
 * 错误记录
 */
export interface ErrorRecord {
  /** 错误对象 */
  error: BaseError;
  /** 时间戳 */
  timestamp: string;
  /** 错误来源 */
  source?: string;
  /** 附加信息 */
  metadata?: Record<string, any>;
}

/**
 * 告警规则
 */
export interface AlertRule {
  /** 规则名称 */
  name: string;
  /** 规则描述 */
  description?: string;
  /** 触发条件 */
  condition: (stats: ErrorStatistics) => boolean;
  /** 告警处理器 */
  handler: (alert: Alert) => void;
  /** 是否启用 */
  enabled?: boolean;
  /** 冷却时间（毫秒） */
  cooldown?: number;
}

/**
 * 告警信息
 */
export interface Alert {
  /** 告警规则名称 */
  ruleName: string;
  /** 告警消息 */
  message: string;
  /** 告警严重级别 */
  severity: ErrorSeverity;
  /** 时间戳 */
  timestamp: string;
  /** 统计信息快照 */
  stats: ErrorStatistics;
  /** 触发条件详情 */
  details: Record<string, any>;
}

/**
 * 错误报告
 */
export interface ErrorReport {
  /** 报告ID */
  reportId: string;
  /** 报告时间范围 */
  timeRange: {
    start: string;
    end: string;
  };
  /** 错误统计 */
  statistics: ErrorStatistics;
  /** 错误列表（分页） */
  errors: {
    total: number;
    page: number;
    pageSize: number;
    items: ErrorRecord[];
  };
  /** 告警列表 */
  alerts: Alert[];
  /** 生成时间 */
  generatedAt: string;
}

/**
 * 错误监控器
 *
 * 提供错误统计、告警和报告功能。
 *
 * @example
 * ```typescript
 * const monitor = new ErrorMonitor();
 *
 * // 添加告警规则
 * monitor.addAlertRule({
 *   name: 'high_error_rate',
 *   description: 'Error rate exceeds threshold',
 *   condition: (stats) => stats.errorRate > 10,
 *   handler: (alert) => sendNotification(alert)
 * });
 *
 * // 记录错误
 * monitor.recordError(error);
 *
 * // 获取统计信息
 * const stats = monitor.getStatistics();
 *
 * // 生成报告
 * const report = monitor.generateReport();
 * ```
 */
export class ErrorMonitor {
  private errors: ErrorRecord[] = [];
  private maxStoredErrors: number = 10000;
  private alertRules: Map<string, AlertRule> = new Map();
  private alerts: Alert[] = [];
  private lastAlertTimes: Map<string, number> = new Map();
  private errorCountsByTime: Map<string, number> = new Map();

  /**
   * 记录错误
   */
  recordError(error: BaseError | Error, source?: string, metadata?: Record<string, any>): void {
    const normalizedError = error instanceof BaseError ? error : this.normalizeError(error);
    const record: ErrorRecord = {
      error: normalizedError,
      timestamp: new Date().toISOString(),
      source,
      metadata
    };

    this.errors.push(record);

    // 限制存储大小
    if (this.errors.length > this.maxStoredErrors) {
      this.errors = this.errors.slice(-this.maxStoredErrors);
    }

    // 更新时间窗口统计（用于计算错误率）
    this.updateTimeWindowStats(record.timestamp);

    // 检查告警规则
    this.checkAlertRules();
  }

  /**
   * 获取错误统计信息
   */
  getStatistics(): ErrorStatistics {
    const now = Date.now();
    const oneMinuteAgo = now - 60000;

    // 计算最近一分钟的错误数（用于错误率）
    const recentErrors = this.errors.filter(e => new Date(e.timestamp).getTime() >= oneMinuteAgo);
    const errorRate = recentErrors.length;

    const stats: ErrorStatistics = {
      totalErrors: this.errors.length,
      byCategory: this.countByCategory(),
      bySeverity: this.countBySeverity(),
      byCode: this.countByCode(),
      errorRate,
      lastErrorTime: this.errors.length > 0 ? this.errors[this.errors.length - 1].timestamp : undefined,
      firstErrorTime: this.errors.length > 0 ? this.errors[0].timestamp : undefined
    };

    return stats;
  }

  /**
   * 添加告警规则
   */
  addAlertRule(rule: AlertRule): void {
    this.alertRules.set(rule.name, {
      ...rule,
      enabled: rule.enabled !== false
    });
  }

  /**
   * 移除告警规则
   */
  removeAlertRule(ruleName: string): boolean {
    return this.alertRules.delete(ruleName);
  }

  /**
   * 获取所有告警规则
   */
  getAlertRules(): AlertRule[] {
    return Array.from(this.alertRules.values());
  }

  /**
   * 获取所有告警
   */
  getAlerts(limit?: number): Alert[] {
    const sorted = [...this.alerts].sort((a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    return limit ? sorted.slice(0, limit) : sorted;
  }

  /**
   * 清空告警
   */
  clearAlerts(): void {
    this.alerts = [];
    this.lastAlertTimes.clear();
  }

  /**
   * 生成错误报告
   */
  generateReport(options?: {
    startTime?: Date;
    endTime?: Date;
    page?: number;
    pageSize?: number;
  }): ErrorReport {
    const now = new Date();
    const startTime = options?.startTime || new Date(now.getTime() - 3600000); // 默认最近1小时
    const endTime = options?.endTime || now;
    const page = options?.page || 1;
    const pageSize = options?.pageSize || 100;

    // 过滤时间范围内的错误
    const filteredErrors = this.errors.filter(e => {
      const errorTime = new Date(e.timestamp);
      return errorTime >= startTime && errorTime <= endTime;
    });

    // 分页
    const startIndex = (page - 1) * pageSize;
    const paginatedErrors = filteredErrors.slice(startIndex, startIndex + pageSize);

    // 过滤时间范围内的告警
    const filteredAlerts = this.alerts.filter(a => {
      const alertTime = new Date(a.timestamp);
      return alertTime >= startTime && alertTime <= endTime;
    });

    const report: ErrorReport = {
      reportId: this.generateReportId(),
      timeRange: {
        start: startTime.toISOString(),
        end: endTime.toISOString()
      },
      statistics: this.calculateStatistics(filteredErrors),
      errors: {
        total: filteredErrors.length,
        page,
        pageSize,
        items: paginatedErrors
      },
      alerts: filteredAlerts,
      generatedAt: now.toISOString()
    };

    return report;
  }

  /**
   * 获取最近的错误
   */
  getRecentErrors(limit: number = 100): ErrorRecord[] {
    return this.errors.slice(-limit);
  }

  /**
   * 按类别获取错误
   */
  getErrorsByCategory(category: ErrorCategory, limit?: number): ErrorRecord[] {
    const filtered = this.errors.filter(e => e.error.category === category);
    return limit ? filtered.slice(-limit) : filtered;
  }

  /**
   * 按严重级别获取错误
   */
  getErrorsBySeverity(severity: ErrorSeverity, limit?: number): ErrorRecord[] {
    const filtered = this.errors.filter(e => e.error.severity === severity);
    return limit ? filtered.slice(-limit) : filtered;
  }

  /**
   * 按错误码获取错误
   */
  getErrorsByCode(code: string, limit?: number): ErrorRecord[] {
    const filtered = this.errors.filter(e => e.error.code === code);
    return limit ? filtered.slice(-limit) : filtered;
  }

  /**
   * 清空错误记录
   */
  clearErrors(): void {
    this.errors = [];
    this.errorCountsByTime.clear();
  }

  /**
   * 设置最大存储错误数
   */
  setMaxStoredErrors(max: number): void {
    this.maxStoredErrors = max;
    // 如果当前超过限制，裁剪到最大值
    if (this.errors.length > max) {
      this.errors = this.errors.slice(-max);
    }
  }

  /**
   * 按类别统计
   */
  private countByCategory(): Record<ErrorCategory, number> {
    const counts: Partial<Record<ErrorCategory, number>> = {};
    for (const error of Object.values(ErrorCategory)) {
      counts[error] = 0;
    }

    for (const record of this.errors) {
      const category = record.error.category;
      counts[category] = (counts[category] || 0) + 1;
    }

    return counts as Record<ErrorCategory, number>;
  }

  /**
   * 按严重级别统计
   */
  private countBySeverity(): Record<ErrorSeverity, number> {
    const counts: Partial<Record<ErrorSeverity, number>> = {};
    for (const severity of Object.values(ErrorSeverity)) {
      counts[severity] = 0;
    }

    for (const record of this.errors) {
      const severity = record.error.severity;
      counts[severity] = (counts[severity] || 0) + 1;
    }

    return counts as Record<ErrorSeverity, number>;
  }

  /**
   * 按错误码统计
   */
  private countByCode(): Record<string, number> {
    const counts: Record<string, number> = {};

    for (const record of this.errors) {
      const code = record.error.code;
      counts[code] = (counts[code] || 0) + 1;
    }

    return counts;
  }

  /**
   * 计算统计信息
   */
  private calculateStatistics(errors: ErrorRecord[]): ErrorStatistics {
    const stats: ErrorStatistics = {
      totalErrors: errors.length,
      byCategory: {} as Record<ErrorCategory, number>,
      bySeverity: {} as Record<ErrorSeverity, number>,
      byCode: {},
      errorRate: 0,
      lastErrorTime: errors.length > 0 ? errors[errors.length - 1].timestamp : undefined,
      firstErrorTime: errors.length > 0 ? errors[0].timestamp : undefined
    };

    // 初始化计数器
    for (const category of Object.values(ErrorCategory)) {
      stats.byCategory[category] = 0;
    }
    for (const severity of Object.values(ErrorSeverity)) {
      stats.bySeverity[severity] = 0;
    }

    // 统计
    for (const record of errors) {
      stats.byCategory[record.error.category]++;
      stats.bySeverity[record.error.severity]++;
      stats.byCode[record.error.code] = (stats.byCode[record.error.code] || 0) + 1;
    }

    // 计算错误率（假设时间范围为1小时）
    if (errors.length > 0) {
      const timeSpan = new Date(stats.lastErrorTime!).getTime() - new Date(stats.firstErrorTime!).getTime();
      if (timeSpan > 0) {
        stats.errorRate = Math.round((errors.length / (timeSpan / 60000)) * 100) / 100;
      }
    }

    return stats;
  }

  /**
   * 更新时间窗口统计
   */
  private updateTimeWindowStats(timestamp: string): void {
    const minuteKey = timestamp.substring(0, 16); // 精确到分钟
    this.errorCountsByTime.set(minuteKey, (this.errorCountsByTime.get(minuteKey) || 0) + 1);

    // 清理旧数据（保留最近1小时）
    const cutoff = new Date(Date.now() - 3600000).toISOString().substring(0, 16);
    for (const key of this.errorCountsByTime.keys()) {
      if (key < cutoff) {
        this.errorCountsByTime.delete(key);
      }
    }
  }

  /**
   * 检查告警规则
   */
  private checkAlertRules(): void {
    const stats = this.getStatistics();
    const now = Date.now();

    for (const rule of this.alertRules.values()) {
      if (!rule.enabled) continue;

      // 检查冷却时间
      const lastAlertTime = this.lastAlertTimes.get(rule.name) || 0;
      const cooldown = rule.cooldown || 60000; // 默认1分钟
      if (now - lastAlertTime < cooldown) continue;

      // 检查触发条件
      if (rule.condition(stats)) {
        const alert: Alert = {
          ruleName: rule.name,
          message: rule.description || `Alert rule "${rule.name}" triggered`,
          severity: this.determineAlertSeverity(stats),
          timestamp: new Date().toISOString(),
          stats,
          details: {}
        };

        this.alerts.push(alert);
        this.lastAlertTimes.set(rule.name, now);

        // 调用告警处理器
        try {
          rule.handler(alert);
        } catch (error) {
          console.error('[ErrorMonitor] Error in alert handler:', error);
        }

        // 限制告警历史大小
        if (this.alerts.length > 1000) {
          this.alerts = this.alerts.slice(-1000);
        }
      }
    }
  }

  /**
   * 确定告警严重级别
   */
  private determineAlertSeverity(stats: ErrorStatistics): ErrorSeverity {
    if (stats.bySeverity[ErrorSeverity.CRITICAL] > 0) {
      return ErrorSeverity.CRITICAL;
    }
    if (stats.bySeverity[ErrorSeverity.HIGH] > 0 || stats.errorRate > 10) {
      return ErrorSeverity.HIGH;
    }
    if (stats.bySeverity[ErrorSeverity.MEDIUM] > 0 || stats.errorRate > 5) {
      return ErrorSeverity.MEDIUM;
    }
    return ErrorSeverity.LOW;
  }

  /**
   * 标准化错误
   */
  private normalizeError(error: Error): BaseError {
    // 这里简单地将Error转换为BaseError
    // 实际应用中可能需要更复杂的逻辑
    return error as any; // 简化处理
  }

  /**
   * 生成报告ID
   */
  private generateReportId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 9);
    return `report-${timestamp}-${random}`;
  }
}

/**
 * 预定义的告警规则
 */
export class PresetAlertRules {
  /**
   * 高错误率告警
   */
  static highErrorRate(threshold: number = 10): AlertRule {
    return {
      name: 'high_error_rate',
      description: `Error rate exceeds ${threshold} errors/minute`,
      condition: (stats) => stats.errorRate > threshold,
      handler: (alert) => {
        console.warn('[Alert]', alert.message, 'Error rate:', alert.stats.errorRate);
      },
      cooldown: 60000 // 1分钟
    };
  }

  /**
   * 严重错误告警
   */
  static criticalError(): AlertRule {
    return {
      name: 'critical_error',
      description: 'Critical error detected',
      condition: (stats) => stats.bySeverity[ErrorSeverity.CRITICAL] > 0,
      handler: (alert) => {
        console.error('[Alert]', alert.message, 'Critical errors:', alert.stats.bySeverity[ErrorSeverity.CRITICAL]);
      },
      cooldown: 30000 // 30秒
    };
  }

  /**
   * 数据库错误告警
   */
  static databaseError(threshold: number = 5): AlertRule {
    return {
      name: 'database_error',
      description: `Database errors exceed ${threshold} in time window`,
      condition: (stats) => stats.byCategory[ErrorCategory.DATABASE] >= threshold,
      handler: (alert) => {
        console.error('[Alert]', alert.message, 'Database errors:', alert.stats.byCategory[ErrorCategory.DATABASE]);
      },
      cooldown: 60000
    };
  }

  /**
   * 网络错误告警
   */
  static networkError(threshold: number = 10): AlertRule {
    return {
      name: 'network_error',
      description: `Network errors exceed ${threshold} in time window`,
      condition: (stats) => stats.byCategory[ErrorCategory.NETWORK] >= threshold,
      handler: (alert) => {
        console.warn('[Alert]', alert.message, 'Network errors:', alert.stats.byCategory[ErrorCategory.NETWORK]);
      },
      cooldown: 60000
    };
  }

  /**
   * 总错误数告警
   */
  static totalErrors(threshold: number = 100): AlertRule {
    return {
      name: 'total_errors',
      description: `Total errors exceed ${threshold}`,
      condition: (stats) => stats.totalErrors >= threshold,
      handler: (alert) => {
        console.warn('[Alert]', alert.message, 'Total errors:', alert.stats.totalErrors);
      },
      cooldown: 300000 // 5分钟
    };
  }
}

/**
 * 全局错误监控器实例
 */
export const globalErrorMonitor = new ErrorMonitor();
