/**
 * RBAC 审计日志系统
 * @module security/rbac/audit_logger
 */

import {
  AuditEvent,
  AuditEventType,
  ResourceType,
  ActionType,
  ComplianceReport,
  ComplianceReportType
} from './types.js';

/**
 * 审计日志配置接口
 */
export interface AuditLoggerConfig {
  /** 是否启用审计日志 */
  enabled?: boolean;
  /** 日志保留天数 */
  retentionDays?: number;
  /** 是否启用事件通知 */
  enableNotifications?: boolean;
  /** 通知回调函数 */
  notificationCallback?: (event: AuditEvent) => void | Promise<void>;
}

/**
 * 审计事件查询接口
 */
export interface AuditEventQuery {
  /** 事件类型 */
  types?: AuditEventType[];
  /** 用户 ID */
  userId?: string;
  /** 目标用户 ID */
  targetUserId?: string;
  /** 资源类型 */
  resourceType?: ResourceType;
  /** 资源 ID */
  resourceId?: string;
  /** 操作 */
  action?: ActionType;
  /** 是否成功 */
  success?: boolean;
  /** 开始时间 */
  startTime?: number;
  /** 结束时间 */
  endTime?: number;
  /** IP 地址 */
  ipAddress?: string;
  /** 限制数量 */
  limit?: number;
  /** 偏移量 */
  offset?: number;
}

/**
 * 合规报告查询接口
 */
export interface ComplianceReportQuery {
  /** 报告类型 */
  type?: ComplianceReportType;
  /** 生成者 ID */
  generatedBy?: string;
  /** 开始时间 */
  startTime?: number;
  /** 结束时间 */
  endTime?: number;
  /** 限制数量 */
  limit?: number;
}

/**
 * 审计日志存储接口
 */
export interface AuditEventStorage {
  /** 保存事件 */
  save(event: AuditEvent): Promise<void>;
  /** 查询事件 */
  query(query: AuditEventQuery): Promise<AuditEvent[]>;
  /** 删除旧事件 */
  deleteOld(before: number): Promise<number>;
  /** 获取事件数量 */
  count(query?: AuditEventQuery): Promise<number>;
}

/**
 * 内存审计事件存储
 */
export class InMemoryAuditEventStorage implements AuditEventStorage {
  private events: Map<string, AuditEvent> = new Map();

  async save(event: AuditEvent): Promise<void> {
    this.events.set(event.id, event);
  }

  async query(query: AuditEventQuery): Promise<AuditEvent[]> {
    let events = Array.from(this.events.values());

    // 按类型过滤
    if (query.types && query.types.length > 0) {
      events = events.filter(e => query.types!.includes(e.type));
    }

    // 按用户 ID 过滤
    if (query.userId) {
      events = events.filter(e => e.userId === query.userId);
    }

    // 按目标用户 ID 过滤
    if (query.targetUserId) {
      events = events.filter(e => e.targetUserId === query.targetUserId);
    }

    // 按资源类型过滤
    if (query.resourceType) {
      events = events.filter(e => e.resource.type === query.resourceType);
    }

    // 按资源 ID 过滤
    if (query.resourceId) {
      events = events.filter(e => e.resource.id === query.resourceId);
    }

    // 按操作过滤
    if (query.action) {
      events = events.filter(e => e.action === query.action);
    }

    // 按成功状态过滤
    if (query.success !== undefined) {
      events = events.filter(e => e.success === query.success);
    }

    // 按时间范围过滤
    if (query.startTime) {
      events = events.filter(e => e.timestamp >= query.startTime!);
    }
    if (query.endTime) {
      events = events.filter(e => e.timestamp <= query.endTime!);
    }

    // 按 IP 地址过滤
    if (query.ipAddress) {
      events = events.filter(e => e.ipAddress === query.ipAddress);
    }

    // 按时间倒序排序
    events.sort((a, b) => b.timestamp - a.timestamp);

    // 应用分页
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    events = events.slice(offset, offset + limit);

    return events;
  }

  async deleteOld(before: number): Promise<number> {
    let deleted = 0;

    for (const [id, event] of this.events.entries()) {
      if (event.timestamp < before) {
        this.events.delete(id);
        deleted++;
      }
    }

    return deleted;
  }

  async count(query?: AuditEventQuery): Promise<number> {
    if (!query) {
      return this.events.size;
    }

    const events = await this.query({ ...query, limit: undefined, offset: undefined });
    return events.length;
  }
}

/**
 * 审计日志管理器类
 */
export class AuditLogger {
  /** 存储后端 */
  private storage: AuditEventStorage;
  /** 配置 */
  private config: Required<AuditLoggerConfig>;
  /** 事件监听器 */
  private eventListeners: Map<string, (event: AuditEvent) => void | Promise<void>>;

  constructor(storage: AuditEventStorage, config: AuditLoggerConfig = {}) {
    this.storage = storage;
    this.eventListeners = new Map();
    this.config = {
      enabled: config.enabled ?? true,
      retentionDays: config.retentionDays ?? 90,
      enableNotifications: config.enableNotifications ?? false,
      notificationCallback: config.notificationCallback ?? (() => {})
    };
  }

  /**
   * 记录审计事件
   */
  async logEvent(event: Omit<AuditEvent, 'id' | 'timestamp'>): Promise<AuditEvent> {
    if (!this.config.enabled) {
      throw new Error('Audit logging is disabled');
    }

    const auditEvent: AuditEvent = {
      ...event,
      id: this.generateEventId(),
      timestamp: Date.now()
    };

    await this.storage.save(auditEvent);

    // 触发通知
    if (this.config.enableNotifications) {
      await this.notifyListeners(auditEvent);
      if (this.config.notificationCallback) {
        await this.config.notificationCallback(auditEvent);
      }
    }

    return auditEvent;
  }

  /**
   * 查询审计事件
   */
  async queryEvents(query: AuditEventQuery): Promise<AuditEvent[]> {
    return this.storage.query(query);
  }

  /**
   * 获取事件数量
   */
  async countEvents(query?: AuditEventQuery): Promise<number> {
    return this.storage.count(query);
  }

  /**
   * 删除旧事件
   */
  async deleteOldEvents(): Promise<number> {
    const cutoff = Date.now() - this.config.retentionDays * 24 * 60 * 60 * 1000;
    return this.storage.deleteOld(cutoff);
  }

  /**
   * 生成合规报告
   */
  async generateComplianceReport(
    type: ComplianceReportType,
    generatedBy: string,
    timeRange: { start: number; end: number }
  ): Promise<ComplianceReport> {
    const now = Date.now();

    switch (type) {
      case ComplianceReportType.PERMISSIONS_OVERVIEW:
        return this.generatePermissionsOverviewReport(generatedBy, timeRange);
      case ComplianceReportType.ROLE_ASSIGNMENTS:
        return this.generateRoleAssignmentsReport(generatedBy, timeRange);
      case ComplianceReportType.ACCESS_HISTORY:
        return this.generateAccessHistoryReport(generatedBy, timeRange);
      case ComplianceReportType.POLICY_VIOLATIONS:
        return this.generatePolicyViolationsReport(generatedBy, timeRange);
      default:
        throw new Error(`Unknown report type: ${type}`);
    }
  }

  /**
   * 生成权限概览报告
   */
  private async generatePermissionsOverviewReport(
    generatedBy: string,
    timeRange: { start: number; end: number }
  ): Promise<ComplianceReport> {
    const events = await this.queryEvents({
      startTime: timeRange.start,
      endTime: timeRange.end
    });

    // 统计各类事件
    const stats = {
      total: events.length,
      byType: {} as Record<string, number>,
      byAction: {} as Record<string, number>,
      byResource: {} as Record<string, number>,
      successRate: 0,
      failureRate: 0
    };

    let successCount = 0;

    for (const event of events) {
      stats.byType[event.type] = (stats.byType[event.type] || 0) + 1;
      stats.byAction[event.action] = (stats.byAction[event.action] || 0) + 1;
      stats.byResource[event.resource.type] = (stats.byResource[event.resource.type] || 0) + 1;

      if (event.success) {
        successCount++;
      }
    }

    stats.successRate = events.length > 0 ? (successCount / events.length) * 100 : 0;
    stats.failureRate = 100 - stats.successRate;

    return {
      id: this.generateReportId(),
      type: ComplianceReportType.PERMISSIONS_OVERVIEW,
      title: 'Permissions Overview Report',
      description: 'Overview of all permission-related activities',
      data: stats,
      generatedAt: Date.now(),
      generatedBy,
      timeRange
    };
  }

  /**
   * 生成角色分配报告
   */
  private async generateRoleAssignmentsReport(
    generatedBy: string,
    timeRange: { start: number; end: number }
  ): Promise<ComplianceReport> {
    const events = await this.queryEvents({
      types: [AuditEventType.ROLE_ASSIGN, AuditEventType.ROLE_REVOKE],
      startTime: timeRange.start,
      endTime: timeRange.end
    });

    const stats = {
      totalAssignments: 0,
      totalRevocations: 0,
      byUser: {} as Record<string, { assignments: number; revocations: number }>,
      byRole: {} as Record<string, { assignments: number; revocations: number }>
    };

    for (const event of events) {
      if (event.type === AuditEventType.ROLE_ASSIGN) {
        stats.totalAssignments++;

        if (event.targetUserId) {
          if (!stats.byUser[event.targetUserId]) {
            stats.byUser[event.targetUserId] = { assignments: 0, revocations: 0 };
          }
          stats.byUser[event.targetUserId].assignments++;
        }

        const roleId = event.metadata?.roleId;
        if (roleId) {
          if (!stats.byRole[roleId]) {
            stats.byRole[roleId] = { assignments: 0, revocations: 0 };
          }
          stats.byRole[roleId].assignments++;
        }
      } else if (event.type === AuditEventType.ROLE_REVOKE) {
        stats.totalRevocations++;

        if (event.targetUserId) {
          if (!stats.byUser[event.targetUserId]) {
            stats.byUser[event.targetUserId] = { assignments: 0, revocations: 0 };
          }
          stats.byUser[event.targetUserId].revocations++;
        }

        const roleId = event.metadata?.roleId;
        if (roleId) {
          if (!stats.byRole[roleId]) {
            stats.byRole[roleId] = { assignments: 0, revocations: 0 };
          }
          stats.byRole[roleId].revocations++;
        }
      }
    }

    return {
      id: this.generateReportId(),
      type: ComplianceReportType.ROLE_ASSIGNMENTS,
      title: 'Role Assignments Report',
      description: 'Summary of role assignment and revocation activities',
      data: stats,
      generatedAt: Date.now(),
      generatedBy,
      timeRange
    };
  }

  /**
   * 生成访问历史报告
   */
  private async generateAccessHistoryReport(
    generatedBy: string,
    timeRange: { start: number; end: number }
  ): Promise<ComplianceReport> {
    const events = await this.queryEvents({
      types: [AuditEventType.PERMISSION_CHECK],
      startTime: timeRange.start,
      endTime: timeRange.end
    });

    const stats = {
      totalChecks: events.length,
      allowedCount: 0,
      deniedCount: 0,
      byUser: {} as Record<string, { allowed: number; denied: number }>,
      byResource: {} as Record<string, { allowed: number; denied: number }>,
      byAction: {} as Record<string, { allowed: number; denied: number }>
    };

    for (const event of events) {
      if (event.success) {
        stats.allowedCount++;
      } else {
        stats.deniedCount++;
      }

      // 按用户统计
      if (!stats.byUser[event.userId]) {
        stats.byUser[event.userId] = { allowed: 0, denied: 0 };
      }
      if (event.success) {
        stats.byUser[event.userId].allowed++;
      } else {
        stats.byUser[event.userId].denied++;
      }

      // 按资源统计
      const resourceKey = `${event.resource.type}:${event.resource.id}`;
      if (!stats.byResource[resourceKey]) {
        stats.byResource[resourceKey] = { allowed: 0, denied: 0 };
      }
      if (event.success) {
        stats.byResource[resourceKey].allowed++;
      } else {
        stats.byResource[resourceKey].denied++;
      }

      // 按操作统计
      if (!stats.byAction[event.action]) {
        stats.byAction[event.action] = { allowed: 0, denied: 0 };
      }
      if (event.success) {
        stats.byAction[event.action].allowed++;
      } else {
        stats.byAction[event.action].denied++;
      }
    }

    return {
      id: this.generateReportId(),
      type: ComplianceReportType.ACCESS_HISTORY,
      title: 'Access History Report',
      description: 'Summary of all access checks and their outcomes',
      data: stats,
      generatedAt: Date.now(),
      generatedBy,
      timeRange
    };
  }

  /**
   * 生成策略违规报告
   */
  private async generatePolicyViolationsReport(
    generatedBy: string,
    timeRange: { start: number; end: number }
  ): Promise<ComplianceReport> {
    const events = await this.queryEvents({
      startTime: timeRange.start,
      endTime: timeRange.end,
      success: false
    });

    // 过滤出可能是违规的事件
    const violations = events.filter(e =>
      e.type === AuditEventType.PERMISSION_CHECK ||
      e.type === AuditEventType.ROLE_ASSIGN ||
      e.type === AuditEventType.PERMISSION_GRANT
    );

    const stats = {
      totalViolations: violations.length,
      byType: {} as Record<string, number>,
      byUser: {} as Record<string, number>,
      byResource: {} as Record<string, number>,
      recentViolations: violations.slice(0, 100)
    };

    for (const violation of violations) {
      stats.byType[violation.type] = (stats.byType[violation.type] || 0) + 1;

      if (!stats.byUser[violation.userId]) {
        stats.byUser[violation.userId] = 0;
      }
      stats.byUser[violation.userId]++;

      const resourceKey = `${violation.resource.type}:${violation.resource.id}`;
      if (!stats.byResource[resourceKey]) {
        stats.byResource[resourceKey] = 0;
      }
      stats.byResource[resourceKey]++;
    }

    return {
      id: this.generateReportId(),
      type: ComplianceReportType.POLICY_VIOLATIONS,
      title: 'Policy Violations Report',
      description: 'Summary of policy violations and access denials',
      data: stats,
      generatedAt: Date.now(),
      generatedBy,
      timeRange
    };
  }

  /**
   * 添加事件监听器
   */
  addEventListener(name: string, listener: (event: AuditEvent) => void | Promise<void>): void {
    this.eventListeners.set(name, listener);
  }

  /**
   * 移除事件监听器
   */
  removeEventListener(name: string): void {
    this.eventListeners.delete(name);
  }

  /**
   * 通知所有监听器
   */
  private async notifyListeners(event: AuditEvent): Promise<void> {
    const promises = Array.from(this.eventListeners.values()).map(listener => {
      try {
        return listener(event);
      } catch (error) {
        console.error('Error in audit event listener:', error);
      }
    });

    await Promise.all(promises);
  }

  /**
   * 生成事件 ID
   */
  private generateEventId(): string {
    return `audit:${Date.now()}:${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * 生成报告 ID
   */
  private generateReportId(): string {
    return `report:${Date.now()}:${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * 获取配置
   */
  getConfig(): Required<AuditLoggerConfig> {
    return { ...this.config };
  }

  /**
   * 更新配置
   */
  updateConfig(updates: Partial<AuditLoggerConfig>): void {
    Object.assign(this.config, updates);
  }
}

/**
 * 创建审计日志管理器
 */
export function createAuditLogger(
  storage?: AuditEventStorage,
  config?: AuditLoggerConfig
): AuditLogger {
  return new AuditLogger(
    storage ?? new InMemoryAuditEventStorage(),
    config
  );
}
