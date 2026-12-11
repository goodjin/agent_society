/**
 * 审计报告生成器
 * @module security/audit/audit_reporter
 */

import { AuditEvent, EventQuery, AuditCategory, AuditEventType } from './types.js';
import { IAuditStorage } from './audit_storage.js';
import { AuditQueryManager } from './audit_query.js';

/**
 * 报告类型枚举
 */
export enum ReportType {
  /** 摘要报告 */
  SUMMARY = 'summary',
  /** 详细报告 */
  DETAILED = 'detailed',
  /** 合规报告 */
  COMPLIANCE = 'compliance',
  /** 安全报告 */
  SECURITY = 'security',
  /** 趋势报告 */
  TREND = 'trend',
  /** 自定义报告 */
  CUSTOM = 'custom'
}

/**
 * 报告格式枚举
 */
export enum ReportFormat {
  /** JSON 格式 */
  JSON = 'json',
  /** CSV 格式 */
  CSV = 'csv',
  /** HTML 格式 */
  HTML = 'html',
  /** PDF 格式 */
  PDF = 'pdf'
}

/**
 * 报告配置接口
 */
export interface ReportConfig {
  /** 报告类型 */
  type: ReportType;
  /** 报告格式 */
  format: ReportFormat;
  /** 查询条件 */
  query: EventQuery;
  /** 包含图表 */
  includeCharts?: boolean;
  /** 包含原始数据 */
  includeRawData?: boolean;
  /** 报告标题 */
  title?: string;
  /** 报告描述 */
  description?: string;
  /** 自定义部分 */
  customSections?: ReportSection[];
}

/**
 * 报告部分接口
 */
export interface ReportSection {
  /** 部分类型 */
  type: 'summary' | 'chart' | 'table' | 'text' | 'custom';
  /** 部分标题 */
  title: string;
  /** 部分内容 */
  content: any;
  /** 部分配置 */
  config?: any;
}

/**
 * 生成的报告接口
 */
export interface GeneratedReport {
  /** 报告 ID */
  id: string;
  /** 报告类型 */
  type: ReportType;
  /** 报告格式 */
  format: ReportFormat;
  /** 报告标题 */
  title: string;
  /** 报告描述 */
  description?: string;
  /** 报告内容 */
  content: string;
  /** 报告数据 */
  data: any;
  /** 生成时间 */
  generatedAt: Date;
  /** 时间范围 */
  timeRange: {
    start: Date;
    end: Date;
  };
  /** 报告统计 */
  stats: {
    eventCount: number;
    successCount: number;
    failureCount: number;
    highRiskCount: number;
  };
}

/**
 * 告警规则接口
 */
export interface AlertRule {
  /** 规则 ID */
  id: string;
  /** 规则名称 */
  name: string;
  /** 规则描述 */
  description?: string;
  /** 规则条件 */
  condition: AlertCondition;
  /** 告警级别 */
  severity: 'info' | 'warning' | 'error' | 'critical';
  /** 是否启用 */
  enabled: boolean;
  /** 通知回调 */
  notificationCallback?: (alert: Alert) => void | Promise<void>;
}

/**
 * 告警条件接口
 */
export interface AlertCondition {
  /** 条件类型 */
  type: 'threshold' | 'pattern' | 'anomaly' | 'composite';
  /** 条件配置 */
  config: any;
}

/**
 * 告警接口
 */
export interface Alert {
  /** 告警 ID */
  id: string;
  /** 规则 ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
  /** 告警级别 */
  severity: 'info' | 'warning' | 'error' | 'critical';
  /** 告警消息 */
  message: string;
  /** 触发时间 */
  triggeredAt: Date;
  /** 相关事件 */
  relatedEvents: AuditEvent[];
  /** 上下文数据 */
  context?: Record<string, any>;
  /** 是否已确认 */
  acknowledged: boolean;
  /** 确认时间 */
  acknowledgedAt?: Date;
  /** 确认者 */
  acknowledgedBy?: string;
}

/**
 * 可视化图表配置
 */
export interface ChartConfig {
  /** 图表类型 */
  type: 'line' | 'bar' | 'pie' | 'area' | 'scatter' | 'heatmap';
  /** 图表标题 */
  title: string;
  /** X 轴数据 */
  xAxis: {
    field: string;
    label?: string;
  };
  /** Y 轴数据 */
  yAxis: {
    field: string;
    label?: string;
    aggregation?: 'count' | 'sum' | 'avg';
  };
  /** 分组字段 */
  groupBy?: string;
  /** 图表配置 */
  options?: any;
}

/**
 * 审计报告生成器
 */
export class AuditReporter {
  private storage: IAuditStorage;
  private queryManager: AuditQueryManager;
  private alertRules: Map<string, AlertRule>;
  private activeAlerts: Map<string, Alert>;

  constructor(storage: IAuditStorage, queryManager: AuditQueryManager) {
    this.storage = storage;
    this.queryManager = queryManager;
    this.alertRules = new Map();
    this.activeAlerts = new Map();

    // 启动告警监控
    this.startAlertMonitoring();
  }

  /**
   * 生成报告
   */
  async generateReport(config: ReportConfig): Promise<GeneratedReport> {
    // 查询事件
    const { events, total } = await this.queryManager.search(config.query);

    // 统计信息
    const stats = this.calculateStats(events);

    // 生成报告内容
    const data = await this.generateReportData(config, events);

    // 格式化报告
    const content = this.formatReport(config, data, stats);

    const report: GeneratedReport = {
      id: this.generateReportId(),
      type: config.type,
      format: config.format,
      title: config.title ?? this.getDefaultTitle(config.type),
      description: config.description,
      content,
      data,
      generatedAt: new Date(),
      timeRange: {
        start: config.query.startTime ?? new Date(0),
        end: config.query.endTime ?? new Date()
      },
      stats
    };

    return report;
  }

  /**
   * 添加告警规则
   */
  addAlertRule(rule: AlertRule): void {
    this.alertRules.set(rule.id, rule);
  }

  /**
   * 移除告警规则
   */
  removeAlertRule(ruleId: string): void {
    this.alertRules.delete(ruleId);
  }

  /**
   * 获取告警规则
   */
  getAlertRules(): AlertRule[] {
    return Array.from(this.alertRules.values());
  }

  /**
   * 获取活动告警
   */
  getActiveAlerts(): Alert[] {
    return Array.from(this.activeAlerts.values());
  }

  /**
   * 确认告警
   */
  acknowledgeAlert(alertId: string, acknowledgedBy: string): void {
    const alert = this.activeAlerts.get(alertId);
    if (alert) {
      alert.acknowledged = true;
      alert.acknowledgedAt = new Date();
      alert.acknowledgedBy = acknowledgedBy;
    }
  }

  /**
   * 生成图表数据
   */
  async generateChartData(
    query: EventQuery,
    chartConfig: ChartConfig
  ): Promise<any> {
    const events = await this.storage.query(query);

    switch (chartConfig.type) {
      case 'line':
      case 'bar':
      case 'area':
        return this.generateXYChartData(events, chartConfig);

      case 'pie':
        return this.generatePieChartData(events, chartConfig);

      case 'scatter':
        return this.generateScatterData(events, chartConfig);

      case 'heatmap':
        return this.generateHeatmapData(events, chartConfig);

      default:
        throw new Error(`Unsupported chart type: ${chartConfig.type}`);
    }
  }

  /**
   * 计算统计信息
   */
  private calculateStats(events: AuditEvent[]): {
    eventCount: number;
    successCount: number;
    failureCount: number;
    highRiskCount: number;
  } {
    return {
      eventCount: events.length,
      successCount: events.filter(e => e.result === 'success').length,
      failureCount: events.filter(e => e.result === 'failure').length,
      highRiskCount: events.filter(e => e.riskLevel === 'high' || e.riskLevel === 'critical').length
    };
  }

  /**
   * 生成报告数据
   */
  private async generateReportData(config: ReportConfig, events: AuditEvent[]): Promise<any> {
    switch (config.type) {
      case ReportType.SUMMARY:
        return this.generateSummaryData(events);

      case ReportType.DETAILED:
        return this.generateDetailedData(events);

      case ReportType.COMPLIANCE:
        return this.generateComplianceData(config.query, events);

      case ReportType.SECURITY:
        return this.generateSecurityData(events);

      case ReportType.TREND:
        return await this.generateTrendData(config.query);

      case ReportType.CUSTOM:
        return this.generateCustomData(config, events);

      default:
        throw new Error(`Unsupported report type: ${config.type}`);
    }
  }

  /**
   * 生成摘要数据
   */
  private generateSummaryData(events: AuditEvent[]): any {
    const byCategory = new Map<AuditCategory, number>();
    const byType = new Map<string, number>();
    const byRisk = new Map<string, number>();

    for (const event of events) {
      byCategory.set(event.category, (byCategory.get(event.category) ?? 0) + 1);
      byType.set(event.eventType, (byType.get(event.eventType) ?? 0) + 1);
      byRisk.set(event.riskLevel, (byRisk.get(event.riskLevel) ?? 0) + 1);
    }

    return {
      summary: {
        total: events.length,
        byCategory: Object.fromEntries(byCategory),
        byType: Object.fromEntries(byType),
        byRisk: Object.fromEntries(byRisk)
      },
      topEvents: this.getTopEvents(events, 10)
    };
  }

  /**
   * 生成详细数据
   */
  private generateDetailedData(events: AuditEvent[]): any {
    return {
      events: events.map(e => ({
        id: e.eventId,
        type: e.eventType,
        category: e.category,
        actor: e.actor,
        action: e.action,
        resource: e.resource,
        result: e.result,
        timestamp: e.timestamp,
        riskLevel: e.riskLevel
      }))
    };
  }

  /**
   * 生成合规数据
   */
  private generateComplianceData(query: EventQuery, events: AuditEvent[]): any {
    // 按类别统计
    const byCategory = new Map<AuditCategory, AuditEvent[]>();
    for (const event of events) {
      if (!byCategory.has(event.category)) {
        byCategory.set(event.category, []);
      }
      byCategory.get(event.category)!.push(event);
    }

    // 权限访问统计
    const accessAttempts = events.filter(e =>
      e.eventType.startsWith('rbac.permission_check')
    );
    const accessDenied = accessAttempts.filter(e => e.result === 'failure');

    // 敏感操作统计
    const sensitiveOps = events.filter(e => {
      const sensitiveTypes = [
        AuditEventType.RBAC_ROLE_CREATE,
        AuditEventType.RBAC_ROLE_DELETE,
        AuditEventType.RBAC_POLICY_CREATE,
        AuditEventType.RBAC_POLICY_DELETE,
        AuditEventType.DATA_EXPORT
      ];
      return sensitiveTypes.includes(e.eventType);
    });

    return {
      compliance: {
        accessAttempts: accessAttempts.length,
        accessDenied: accessDenied.length,
        accessRate: accessAttempts.length > 0
          ? ((accessAttempts.length - accessDenied.length) / accessAttempts.length) * 100
          : 100,
        sensitiveOperations: sensitiveOps.length,
        byCategory: Object.fromEntries(
          Array.from(byCategory.entries()).map(([cat, evts]) => [cat, evts.length])
        )
      },
      violations: this.findViolations(events),
      recommendations: this.generateComplianceRecommendations(events)
    };
  }

  /**
   * 生成安全数据
   */
  private generateSecurityData(events: AuditEvent[]): any {
    const failures = events.filter(e => e.result === 'failure');
    const highRisk = events.filter(e =>
      e.riskLevel === 'high' || e.riskLevel === 'critical'
    );

    // 认证失败
    const authFailures = failures.filter(e =>
      e.eventType.startsWith('auth.')
    );

    // 权限拒绝
    const permissionDenials = failures.filter(e =>
      e.eventType.startsWith('rbac.')
    );

    // 可疑活动
    const suspicious = events.filter(e =>
      e.requiresInvestigation || e.context?.isUnusualLocation || e.context?.isUnusualTime
    );

    return {
      security: {
        totalFailures: failures.length,
        authFailures: authFailures.length,
        permissionDenials: permissionDenials.length,
        highRiskEvents: highRisk.length,
        suspiciousActivities: suspicious.length
      },
      threatSummary: this.analyzeThreats(events),
      topRisks: this.getTopRiskEvents(events, 20)
    };
  }

  /**
   * 生成趋势数据
   */
  private async generateTrendData(query: EventQuery): Promise<any> {
    const dailyData = await this.queryManager.timeSeriesAnalysis(query, 'day');
    const topActors = await this.queryManager.topN(query, 'actor', 10);
    const topResources = await this.queryManager.topN(query, 'resource', 10);

    return {
      trend: {
        daily: dailyData,
        topActors,
        topResources
      }
    };
  }

  /**
   * 生成自定义数据
   */
  private generateCustomData(config: ReportConfig, events: AuditEvent[]): any {
    const data: any = {};

    for (const section of config.customSections ?? []) {
      data[section.title] = this.generateSectionData(section, events);
    }

    return data;
  }

  /**
   * 生成部分数据
   */
  private generateSectionData(section: ReportSection, events: AuditEvent[]): any {
    switch (section.type) {
      case 'summary':
        return this.generateSummaryData(events);

      case 'table':
        return section.content;

      case 'chart':
        return section.content;

      case 'text':
        return section.content;

      case 'custom':
        return section.content;

      default:
        return {};
    }
  }

  /**
   * 格式化报告
   */
  private formatReport(config: ReportConfig, data: any, stats: any): string {
    switch (config.format) {
      case ReportFormat.JSON:
        return JSON.stringify({ data, stats }, null, 2);

      case ReportFormat.CSV:
        return this.generateCSV(data);

      case ReportFormat.HTML:
        return this.generateHTML(config, data, stats);

      case ReportFormat.PDF:
        // PDF 生成需要专门的库，这里返回 HTML 作为替代
        return this.generateHTML(config, data, stats);

      default:
        throw new Error(`Unsupported report format: ${config.format}`);
    }
  }

  /**
   * 生成 CSV
   */
  private generateCSV(data: any): string {
    const rows: string[] = [];

    if (data.events && Array.isArray(data.events)) {
      // 表头
      const headers = ['ID', 'Type', 'Actor', 'Action', 'Resource', 'Result', 'Timestamp', 'Risk'];
      rows.push(headers.join(','));

      // 数据行
      for (const event of data.events) {
        const row = [
          event.id,
          event.type,
          event.actor.userId || event.actor.agentId || 'system',
          event.action,
          `${event.resource.type}:${event.resource.id || '*'}`,
          event.result,
          event.timestamp.toISOString(),
          event.riskLevel
        ];
        rows.push(row.join(','));
      }
    }

    return rows.join('\n');
  }

  /**
   * 生成 HTML
   */
  private generateHTML(config: ReportConfig, data: any, stats: any): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <title>${config.title ?? 'Audit Report'}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    h1 { color: #333; }
    .stats { display: flex; gap: 20px; margin: 20px 0; }
    .stat-box { padding: 15px; background: #f5f5f5; border-radius: 5px; }
    .stat-value { font-size: 24px; font-weight: bold; }
    .stat-label { color: #666; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { padding: 10px; text-align: left; border-bottom: 1px solid #ddd; }
    th { background: #f5f5f5; }
  </style>
</head>
<body>
  <h1>${config.title ?? 'Audit Report'}</h1>
  ${config.description ? `<p>${config.description}</p>` : ''}

  <div class="stats">
    <div class="stat-box">
      <div class="stat-value">${stats.eventCount}</div>
      <div class="stat-label">Total Events</div>
    </div>
    <div class="stat-box">
      <div class="stat-value">${stats.successCount}</div>
      <div class="stat-label">Success</div>
    </div>
    <div class="stat-box">
      <div class="stat-value">${stats.failureCount}</div>
      <div class="stat-label">Failures</div>
    </div>
    <div class="stat-box">
      <div class="stat-value" style="color: ${stats.highRiskCount > 0 ? 'red' : 'green'}">
        ${stats.highRiskCount}
      </div>
      <div class="stat-label">High Risk</div>
    </div>
  </div>

  <h2>Report Data</h2>
  <pre>${JSON.stringify(data, null, 2)}</pre>
</body>
</html>
    `;
  }

  /**
   * 生成 XY 图表数据
   */
  private generateXYChartData(events: AuditEvent[], config: ChartConfig): any {
    // 简化实现：按时间聚合
    const timeMap = new Map<number, number>();

    for (const event of events) {
      const timestamp = event.timestamp.getTime();
      const key = Math.floor(timestamp / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000);
      timeMap.set(key, (timeMap.get(key) ?? 0) + 1);
    }

    return {
      labels: Array.from(timeMap.keys()).map(t => new Date(t).toISOString()),
      values: Array.from(timeMap.values())
    };
  }

  /**
   * 生成饼图数据
   */
  private generatePieChartData(events: AuditEvent[], config: ChartConfig): any {
    const categoryMap = new Map<string, number>();

    for (const event of events) {
      const category = event.category;
      categoryMap.set(category, (categoryMap.get(category) ?? 0) + 1);
    }

    return {
      labels: Array.from(categoryMap.keys()),
      values: Array.from(categoryMap.values())
    };
  }

  /**
   * 生成散点图数据
   */
  private generateScatterData(events: AuditEvent[], config: ChartConfig): any {
    return {
      points: events.map(e => ({
        x: e.timestamp.getTime(),
        y: e.duration ?? 0,
        label: e.eventType
      }))
    };
  }

  /**
   * 生成热力图数据
   */
  private generateHeatmapData(events: AuditEvent[], config: ChartConfig): any {
    // 按小时和星期几聚合
    const heatmapData: Map<number, Map<number, number>> = new Map();

    for (const event of events) {
      const hour = event.timestamp.getHours();
      const day = event.timestamp.getDay();

      if (!heatmapData.has(day)) {
        heatmapData.set(day, new Map());
      }
      const dayData = heatmapData.get(day)!;
      dayData.set(hour, (dayData.get(hour) ?? 0) + 1);
    }

    return {
      data: Array.from(heatmapData.entries()).flatMap(([day, hourData]) =>
        Array.from(hourData.entries()).map(([hour, count]) => ({
          x: hour,
          y: day,
          value: count
        }))
      )
    };
  }

  /**
   * 获取 Top 事件
   */
  private getTopEvents(events: AuditEvent[], n: number): AuditEvent[] {
    return events
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, n);
  }

  /**
   * 获取 Top 风险事件
   */
  private getTopRiskEvents(events: AuditEvent[], n: number): AuditEvent[] {
    const riskOrder = { critical: 4, high: 3, medium: 2, low: 1 };
    return events
      .filter(e => e.riskLevel === 'critical' || e.riskLevel === 'high')
      .sort((a, b) => riskOrder[b.riskLevel] - riskOrder[a.riskLevel])
      .slice(0, n);
  }

  /**
   * 查找违规
   */
  private findViolations(events: AuditEvent[]): any[] {
    return events
      .filter(e => e.result === 'failure' && e.eventType.startsWith('rbac.'))
      .slice(0, 50);
  }

  /**
   * 生成合规建议
   */
  private generateComplianceRecommendations(events: AuditEvent[]): string[] {
    const recommendations: string[] = [];

    const failureRate = events.filter(e => e.result === 'failure').length / events.length;
    if (failureRate > 0.1) {
      recommendations.push('High failure rate detected. Review access controls and permissions.');
    }

    const sensitiveOps = events.filter(e =>
      e.eventType.includes('create') || e.eventType.includes('delete')
    );
    if (sensitiveOps.length > events.length * 0.5) {
      recommendations.push('High volume of sensitive operations. Ensure proper authorization.');
    }

    return recommendations;
  }

  /**
   * 分析威胁
   */
  private analyzeThreats(events: AuditEvent[]): any {
    const threats = {
      bruteForce: 0,
      unauthorizedAccess: 0,
      dataExfiltration: 0,
      privilegeEscalation: 0
    };

    for (const event of events) {
      if (event.eventType === AuditEventType.AUTH_FAILURE) {
        threats.bruteForce++;
      }
      if (event.eventType.startsWith('rbac.') && event.result === 'failure') {
        threats.unauthorizedAccess++;
      }
      if (event.eventType === AuditEventType.DATA_EXPORT) {
        threats.dataExfiltration++;
      }
      if (event.eventType === AuditEventType.RBAC_ROLE_ASSIGN) {
        threats.privilegeEscalation++;
      }
    }

    return threats;
  }

  /**
   * 获取默认标题
   */
  private getDefaultTitle(type: ReportType): string {
    const titles = {
      [ReportType.SUMMARY]: 'Audit Summary Report',
      [ReportType.DETAILED]: 'Detailed Audit Report',
      [ReportType.COMPLIANCE]: 'Compliance Audit Report',
      [ReportType.SECURITY]: 'Security Audit Report',
      [ReportType.TREND]: 'Trend Analysis Report',
      [ReportType.CUSTOM]: 'Custom Audit Report'
    };
    return titles[type];
  }

  /**
   * 启动告警监控
   */
  private startAlertMonitoring(): void {
    // 每分钟检查一次告警规则
    setInterval(async () => {
      await this.checkAlertRules();
    }, 60 * 1000);
  }

  /**
   * 检查告警规则
   */
  private async checkAlertRules(): Promise<void> {
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);

    for (const rule of this.alertRules.values()) {
      if (!rule.enabled) continue;

      const query: EventQuery = {
        startTime: oneMinuteAgo,
        endTime: now
      };

      const events = await this.storage.query(query);

      if (this.evaluateAlertRule(rule, events)) {
        await this.triggerAlert(rule, events);
      }
    }
  }

  /**
   * 评估告警规则
   */
  private evaluateAlertRule(rule: AlertRule, events: AuditEvent[]): boolean {
    const condition = rule.condition;

    switch (condition.type) {
      case 'threshold':
        return events.length >= condition.config.threshold;

      case 'pattern':
        return events.some(e => e.eventType === condition.config.eventType);

      case 'anomaly':
        const highRiskCount = events.filter(e =>
          e.riskLevel === 'high' || e.riskLevel === 'critical'
        ).length;
        return highRiskCount >= condition.config.threshold;

      case 'composite':
        // 复合条件的简化实现
        return true;

      default:
        return false;
    }
  }

  /**
   * 触发告警
   */
  private async triggerAlert(rule: AlertRule, events: AuditEvent[]): Promise<void> {
    const alert: Alert = {
      id: this.generateAlertId(),
      ruleId: rule.id,
      ruleName: rule.name,
      severity: rule.severity,
      message: `Alert triggered: ${rule.name}`,
      triggeredAt: new Date(),
      relatedEvents: events,
      acknowledged: false
    };

    this.activeAlerts.set(alert.id, alert);

    // 通知
    if (rule.notificationCallback) {
      await rule.notificationCallback(alert);
    }
  }

  /**
   * 生成报告 ID
   */
  private generateReportId(): string {
    return `report:${Date.now()}:${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * 生成告警 ID
   */
  private generateAlertId(): string {
    return `alert:${Date.now()}:${Math.random().toString(36).substring(2, 15)}`;
  }
}

/**
 * 创建审计报告生成器
 */
export function createAuditReporter(
  storage: IAuditStorage,
  queryManager: AuditQueryManager
): AuditReporter {
  return new AuditReporter(storage, queryManager);
}
