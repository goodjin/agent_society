/**
 * 审计事件收集器
 * @module security/audit/audit_collector
 */

import {
  AuditEvent,
  AuditEventType,
  AuditCategory,
  AuditCollectorConfig,
  EventQuery,
  AuditStatistics,
  AuditEventEnricher,
  RiskScoreConfig,
  AuditEventNormalizer
} from './types.js';

/**
 * 审计事件收集器类
 */
export class AuditCollector {
  /** 配置 */
  private config: Required<AuditCollectorConfig>;
  /** 事件存储 */
  private events: Map<string, AuditEvent>;
  /** 事件丰富器列表 */
  private enrichers: Map<string, AuditEventEnricher>;
  /** 事件规范化器 */
  private normalizer?: AuditEventNormalizer;
  /** 风险评分配置 */
  private riskConfig: RiskScoreConfig;
  /** 事件监听器 */
  private listeners: Map<string, (event: AuditEvent) => void | Promise<void>>;
  /** 批处理队列 */
  private batchQueue: AuditEvent[];
  /** 批处理定时器 */
  private batchTimer?: NodeJS.Timeout;
  /** 统计信息 */
  private statistics: AuditStatistics;

  constructor(config: AuditCollectorConfig = {}) {
    this.config = {
      enabled: config.enabled ?? true,
      async: config.async ?? true,
      batchSize: config.batchSize ?? 100,
      batchTimeout: config.batchTimeout ?? 5000,
      enableEnrichment: config.enableEnrichment ?? true,
      enableNormalization: config.enableNormalization ?? true,
      enableRiskScoring: config.enableRiskScoring ?? true,
      retentionDays: config.retentionDays ?? 90
    };

    this.events = new Map();
    this.enrichers = new Map();
    this.listeners = new Map();
    this.batchQueue = [];

    this.riskConfig = {
      baseScore: 0,
      authFailureWeight: 10,
      permissionDeniedWeight: 5,
      sensitiveResourceWeight: 8,
      unusualLocationWeight: 7,
      unusualTimeWeight: 3,
      bulkOperationWeight: 5
    };

    this.statistics = this.initializeStatistics();

    // 启动批处理
    if (this.config.async) {
      this.startBatchProcessing();
    }

    // 启动定期清理
    this.startPeriodicCleanup();
  }

  /**
   * 收集审计事件
   */
  async collect(event: Partial<AuditEvent>): Promise<AuditEvent> {
    if (!this.config.enabled) {
      throw new Error('Audit collector is disabled');
    }

    // 规范化事件
    let normalizedEvent = this.config.enableNormalization && this.normalizer
      ? this.normalizer.normalize(event)
      : this.normalizeEvent(event);

    // 丰富事件
    if (this.config.enableEnrichment) {
      normalizedEvent = await this.enrichEvent(normalizedEvent);
    }

    // 风险评分
    if (this.config.enableRiskScoring) {
      normalizedEvent = this.assessRisk(normalizedEvent);
    }

    // 更新统计
    this.updateStatistics(normalizedEvent);

    // 异步模式：加入批处理队列
    if (this.config.async) {
      this.batchQueue.push(normalizedEvent);

      if (this.batchQueue.length >= this.config.batchSize) {
        await this.flushBatch();
      }
    } else {
      // 同步模式：直接存储
      this.events.set(normalizedEvent.eventId, normalizedEvent);
    }

    // 触发监听器
    await this.notifyListeners(normalizedEvent);

    return normalizedEvent;
  }

  /**
   * 批量收集事件
   */
  async collectBatch(events: Partial<AuditEvent>[]): Promise<AuditEvent[]> {
    const collectedEvents: AuditEvent[] = [];

    for (const event of events) {
      const collected = await this.collect(event);
      collectedEvents.push(collected);
    }

    return collectedEvents;
  }

  /**
   * 查询事件
   */
  query(query: EventQuery): AuditEvent[] {
    let results = Array.from(this.events.values());

    // 按事件类型过滤
    if (query.eventTypes && query.eventTypes.length > 0) {
      results = results.filter(e => query.eventTypes!.includes(e.eventType));
    }

    // 按类别过滤
    if (query.category) {
      results = results.filter(e => e.category === query.category);
    }

    // 按用户 ID 过滤
    if (query.userId) {
      results = results.filter(e => e.actor.userId === query.userId);
    }

    // 按 Agent ID 过滤
    if (query.agentId) {
      results = results.filter(e => e.actor.agentId === query.agentId);
    }

    // 按服务 ID 过滤
    if (query.serviceId) {
      results = results.filter(e => e.actor.serviceId === query.serviceId);
    }

    // 按操作者类型过滤
    if (query.actorType) {
      results = results.filter(e => e.actor.actorType === query.actorType);
    }

    // 按 IP 地址过滤
    if (query.ipAddress) {
      results = results.filter(e => e.actor.ipAddress === query.ipAddress);
    }

    // 按资源类型过滤
    if (query.resourceType) {
      results = results.filter(e => e.resource.type === query.resourceType);
    }

    // 按资源 ID 过滤
    if (query.resourceId) {
      results = results.filter(e => e.resource.id === query.resourceId);
    }

    // 按结果过滤
    if (query.result) {
      results = results.filter(e => e.result === query.result);
    }

    // 按风险级别过滤
    if (query.riskLevel) {
      results = results.filter(e => e.riskLevel === query.riskLevel);
    }

    // 按时间范围过滤
    if (query.startTime) {
      results = results.filter(e => e.timestamp >= query.startTime!);
    }
    if (query.endTime) {
      results = results.filter(e => e.timestamp <= query.endTime!);
    }

    // 按关键词搜索
    if (query.keyword) {
      const keyword = query.keyword.toLowerCase();
      results = results.filter(e =>
        JSON.stringify(e).toLowerCase().includes(keyword)
      );
    }

    // 按是否需要调查过滤
    if (query.requiresInvestigation !== undefined) {
      results = results.filter(e =>
        e.requiresInvestigation === query.requiresInvestigation
      );
    }

    // 排序
    const sortBy = query.sortBy ?? 'timestamp';
    const sortOrder = query.sortOrder ?? 'desc';

    results.sort((a, b) => {
      let comparison = 0;

      switch (sortBy) {
        case 'timestamp':
          comparison = a.timestamp.getTime() - b.timestamp.getTime();
          break;
        case 'duration':
          comparison = (a.duration ?? 0) - (b.duration ?? 0);
          break;
        case 'riskLevel':
          const riskOrder = { critical: 4, high: 3, medium: 2, low: 1 };
          comparison = riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
          break;
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });

    // 分页
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    results = results.slice(offset, offset + limit);

    return results;
  }

  /**
   * 获取统计信息
   */
  getStatistics(): AuditStatistics {
    return { ...this.statistics };
  }

  /**
   * 添加事件丰富器
   */
  addEnricher(enricher: AuditEventEnricher): void {
    this.enrichers.set(enricher.name, enricher);
  }

  /**
   * 移除事件丰富器
   */
  removeEnricher(name: string): void {
    this.enrichers.delete(name);
  }

  /**
   * 设置事件规范化器
   */
  setNormalizer(normalizer: AuditEventNormalizer): void {
    this.normalizer = normalizer;
  }

  /**
   * 添加事件监听器
   */
  addListener(name: string, listener: (event: AuditEvent) => void | Promise<void>): void {
    this.listeners.set(name, listener);
  }

  /**
   * 移除事件监听器
   */
  removeListener(name: string): void {
    this.listeners.delete(name);
  }

  /**
   * 刷新批处理队列
   */
  private async flushBatch(): Promise<void> {
    if (this.batchQueue.length === 0) {
      return;
    }

    const batch = this.batchQueue.splice(0, this.batchQueue.length);

    for (const event of batch) {
      this.events.set(event.eventId, event);
    }
  }

  /**
   * 启动批处理
   */
  private startBatchProcessing(): void {
    this.batchTimer = setInterval(async () => {
      await this.flushBatch();
    }, this.config.batchTimeout);
  }

  /**
   * 启动定期清理
   */
  private startPeriodicCleanup(): void {
    // 每小时清理一次过期事件
    setInterval(() => {
      this.cleanupOldEvents();
    }, 60 * 60 * 1000);
  }

  /**
   * 清理过期事件
   */
  private cleanupOldEvents(): number {
    const cutoff = new Date(Date.now() - this.config.retentionDays * 24 * 60 * 60 * 1000);
    let deleted = 0;

    for (const [eventId, event] of this.events.entries()) {
      if (event.timestamp < cutoff) {
        this.events.delete(eventId);
        deleted++;
      }
    }

    return deleted;
  }

  /**
   * 规范化事件
   */
  private normalizeEvent(partial: Partial<AuditEvent>): AuditEvent {
    const now = new Date();
    const eventType = partial.eventType ?? AuditEventType.SYSTEM_ERROR;

    return {
      eventId: partial.eventId ?? this.generateEventId(),
      eventType,
      category: partial.category ?? this.getCategoryFromEventType(eventType),
      actor: partial.actor ?? {
        actorType: 'system'
      },
      action: partial.action ?? 'unknown',
      resource: partial.resource ?? {
        type: 'unknown'
      },
      result: partial.result ?? 'success',
      timestamp: partial.timestamp ?? now,
      startTime: partial.startTime,
      endTime: partial.endTime,
      duration: partial.duration,
      context: partial.context,
      riskLevel: partial.riskLevel ?? 'low',
      requiresInvestigation: partial.requiresInvestigation ?? false,
      relatedEventIds: partial.relatedEventIds
    };
  }

  /**
   * 丰富事件
   */
  private async enrichEvent(event: AuditEvent): Promise<AuditEvent> {
    let enriched = { ...event };

    for (const enricher of this.enrichers.values()) {
      try {
        const enrichment = await enricher.enrich(enriched);
        enriched = { ...enriched, ...enrichment };
      } catch (error) {
        console.error(`Error in enricher ${enricher.name}:`, error);
      }
    }

    return enriched;
  }

  /**
   * 风险评估
   */
  private assessRisk(event: AuditEvent): AuditEvent {
    let score = this.riskConfig.baseScore ?? 0;

    // 认证失败增加风险
    if (event.eventType === AuditEventType.AUTH_FAILURE) {
      score += this.riskConfig.authFailureWeight ?? 10;
    }

    // 权限拒绝增加风险
    if (event.result === 'failure' && event.eventType.startsWith('rbac.')) {
      score += this.riskConfig.permissionDeniedWeight ?? 5;
    }

    // 敏感资源访问增加风险
    const sensitiveResources = ['user', 'role', 'policy', 'system_config'];
    if (sensitiveResources.includes(event.resource.type)) {
      score += this.riskConfig.sensitiveResourceWeight ?? 8;
    }

    // 批量操作增加风险
    if (event.context?.bulkOperation) {
      score += this.riskConfig.bulkOperationWeight ?? 5;
    }

    // 根据分数确定风险级别
    let riskLevel: 'low' | 'medium' | 'high' | 'critical';
    let requiresInvestigation = false;

    if (score >= 20) {
      riskLevel = 'critical';
      requiresInvestigation = true;
    } else if (score >= 15) {
      riskLevel = 'high';
      requiresInvestigation = true;
    } else if (score >= 8) {
      riskLevel = 'medium';
    } else {
      riskLevel = 'low';
    }

    return {
      ...event,
      riskLevel,
      requiresInvestigation
    };
  }

  /**
   * 更新统计信息
   */
  private updateStatistics(event: AuditEvent): void {
    this.statistics.totalEvents++;

    if (event.result === 'success') {
      this.statistics.successEvents++;
    } else {
      this.statistics.failureEvents++;
    }

    this.statistics.byCategory[event.category] =
      (this.statistics.byCategory[event.category] ?? 0) + 1;

    this.statistics.byType[event.eventType] =
      (this.statistics.byType[event.eventType] ?? 0) + 1;

    this.statistics.byRiskLevel[event.riskLevel] =
      (this.statistics.byRiskLevel[event.riskLevel] ?? 0) + 1;

    const actorKey = event.actor.userId ?? event.actor.agentId ?? event.actor.serviceId ?? 'system';
    this.statistics.byActor[actorKey] =
      (this.statistics.byActor[actorKey] ?? 0) + 1;

    const resourceKey = `${event.resource.type}:${event.resource.id ?? '*'}`;
    this.statistics.byResource[resourceKey] =
      (this.statistics.byResource[resourceKey] ?? 0) + 1;
  }

  /**
   * 初始化统计信息
   */
  private initializeStatistics(): AuditStatistics {
    return {
      totalEvents: 0,
      successEvents: 0,
      failureEvents: 0,
      byCategory: {} as Record<AuditCategory, number>,
      byType: {},
      byRiskLevel: {},
      byActor: {},
      byResource: {}
    };
  }

  /**
   * 根据事件类型获取类别
   */
  private getCategoryFromEventType(eventType: AuditEventType): AuditCategory {
    if (eventType.startsWith('auth.')) return AuditCategory.AUTH;
    if (eventType.startsWith('rbac.')) return AuditCategory.RBAC;
    if (eventType.startsWith('data.')) return AuditCategory.DATA;
    if (eventType.startsWith('system.')) return AuditCategory.SYSTEM;
    if (eventType.startsWith('network.')) return AuditCategory.NETWORK;
    if (eventType.startsWith('config.')) return AuditCategory.CONFIG;
    if (eventType.startsWith('performance.')) return AuditCategory.PERFORMANCE;
    return AuditCategory.SYSTEM;
  }

  /**
   * 通知所有监听器
   */
  private async notifyListeners(event: AuditEvent): Promise<void> {
    const promises = Array.from(this.listeners.values()).map(listener => {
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
   * 获取配置
   */
  getConfig(): Required<AuditCollectorConfig> {
    return { ...this.config };
  }

  /**
   * 更新配置
   */
  updateConfig(updates: Partial<AuditCollectorConfig>): void {
    Object.assign(this.config, updates);
  }

  /**
   * 销毁收集器
   */
  destroy(): void {
    if (this.batchTimer) {
      clearInterval(this.batchTimer);
    }
    this.events.clear();
    this.enrichers.clear();
    this.listeners.clear();
    this.batchQueue.length = 0;
  }
}

/**
 * 创建审计收集器
 */
export function createAuditCollector(config?: AuditCollectorConfig): AuditCollector {
  return new AuditCollector(config);
}
