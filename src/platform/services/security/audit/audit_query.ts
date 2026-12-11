/**
 * 审计日志查询系统
 * @module security/audit/audit_query
 */

import { AuditEvent, EventQuery, AuditCategory, AuditEventType } from './types.js';
import { IAuditStorage } from './audit_storage.js';

/**
 * 聚合类型枚举
 */
export enum AggregationType {
  /** 计数 */
  COUNT = 'count',
  /** 求和 */
  SUM = 'sum',
  /** 平均值 */
  AVG = 'avg',
  /** 最小值 */
  MIN = 'min',
  /** 最大值 */
  MAX = 'max',
  /** 去重计数 */
  COUNT_DISTINCT = 'count_distinct'
}

/**
 * 聚合查询接口
 */
export interface AggregationQuery {
  /** 聚合类型 */
  type: AggregationType;
  /** 聚合字段 */
  field?: string;
  /** 分组字段 */
  groupBy?: string[];
  /** 基础查询条件 */
  where?: EventQuery;
  /** 别名 */
  alias?: string;
}

/**
 * 聚合结果接口
 */
export interface AggregationResult {
  /** 分组键 */
  groupKey?: string;
  /** 分组值 */
  groupValue?: any;
  /** 聚合值 */
  value: number;
  /** 别名 */
  alias?: string;
}

/**
 * 查询优化规则接口
 */
interface QueryOptimizationRule {
  name: string;
  optimize(query: EventQuery): EventQuery;
}

/**
 * 审计查询管理器
 */
export class AuditQueryManager {
  private storage: IAuditStorage;
  private optimizationRules: QueryOptimizationRule[];

  constructor(storage: IAuditStorage) {
    this.storage = storage;
    this.optimizationRules = this.initializeOptimizationRules();
  }

  /**
   * 搜索事件
   */
  async search(query: EventQuery): Promise<{
    events: AuditEvent[];
    total: number;
    hasMore: boolean;
  }> {
    // 优化查询
    const optimizedQuery = this.optimizeQuery(query);

    // 执行查询
    let events = await this.storage.query(optimizedQuery);

    // 获取总数（不带分页）
    const countQuery = { ...optimizedQuery, limit: undefined, offset: undefined };
    const allEvents = await this.storage.query(countQuery);
    const total = allEvents.length;

    // 判断是否有更多数据
    const limit = query.limit ?? 100;
    const offset = query.offset ?? 0;
    const hasMore = offset + events.length < total;

    return {
      events,
      total,
      hasMore
    };
  }

  /**
   * 聚合查询
   */
  async aggregate(queries: AggregationQuery[]): Promise<AggregationResult[][]> {
    const results: AggregationResult[][] = [];

    for (const query of queries) {
      const result = await this.executeAggregation(query);
      results.push(result);
    }

    return results;
  }

  /**
   * 时间序列分析
   */
  async timeSeriesAnalysis(
    query: EventQuery,
    interval: 'hour' | 'day' | 'week' | 'month'
  ): Promise<{
    timestamp: number;
    count: number;
    successCount: number;
    failureCount: number;
  }[]> {
    const events = await this.storage.query({ ...query, limit: undefined });
    const timeMap = new Map<number, { count: number; successCount: number; failureCount: number }>();

    for (const event of events) {
      const timestamp = this.getTimestampForInterval(event.timestamp, interval);

      if (!timeMap.has(timestamp)) {
        timeMap.set(timestamp, { count: 0, successCount: 0, failureCount: 0 });
      }

      const stats = timeMap.get(timestamp)!;
      stats.count++;
      if (event.result === 'success') {
        stats.successCount++;
      } else {
        stats.failureCount++;
      }
    }

    return Array.from(timeMap.entries())
      .map(([timestamp, stats]) => ({
        timestamp,
        ...stats
      }))
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Top N 分析
   */
  async topN(
    query: EventQuery,
    field: 'actor' | 'resource' | 'action' | 'ipAddress',
    n: number = 10
  ): Promise<{
    key: string;
    count: number;
    percentage: number;
  }[]> {
    const events = await this.storage.query({ ...query, limit: undefined });
    const countMap = new Map<string, number>();

    for (const event of events) {
      let key: string;

      switch (field) {
        case 'actor':
          key = event.actor.userId ?? event.actor.agentId ?? event.actor.serviceId ?? 'system';
          break;
        case 'resource':
          key = `${event.resource.type}:${event.resource.id ?? '*'}`;
          break;
        case 'action':
          key = event.action;
          break;
        case 'ipAddress':
          key = event.actor.ipAddress ?? 'unknown';
          break;
      }

      countMap.set(key, (countMap.get(key) ?? 0) + 1);
    }

    const total = events.length;
    return Array.from(countMap.entries())
      .map(([key, count]) => ({
        key,
        count,
        percentage: (count / total) * 100
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, n);
  }

  /**
   * 趋势分析
   */
  async trendAnalysis(
    query: EventQuery,
    compareWith: {
      startTime: Date;
      endTime: Date;
    }
  ): Promise<{
    current: { count: number; successRate: number };
    previous: { count: number; successRate: number };
    change: { count: number; countPercent: number; successRate: number };
  }> {
    const currentEvents = await this.storage.query(query);
    const previousQuery = { ...query, startTime: compareWith.startTime, endTime: compareWith.endTime };
    const previousEvents = await this.storage.query(previousQuery);

    const currentSuccess = currentEvents.filter(e => e.result === 'success').length;
    const previousSuccess = previousEvents.filter(e => e.result === 'success').length;

    const current = {
      count: currentEvents.length,
      successRate: currentEvents.length > 0 ? (currentSuccess / currentEvents.length) * 100 : 0
    };

    const previous = {
      count: previousEvents.length,
      successRate: previousEvents.length > 0 ? (previousSuccess / previousEvents.length) * 100 : 0
    };

    const countChange = current.count - previous.count;
    const countPercent = previous.count > 0 ? (countChange / previous.count) * 100 : 0;
    const successRateChange = current.successRate - previous.successRate;

    return {
      current,
      previous,
      change: {
        count: countChange,
        countPercent,
        successRate: successRateChange
      }
    };
  }

  /**
   * 关联分析
   */
  async correlationAnalysis(
    eventIds: string[]
  ): Promise<{
    correlations: {
      event1: string;
      event2: string;
      correlation: number;
    }[];
    patterns: {
      pattern: string[];
      frequency: number;
    }[];
  }> {
    const events: AuditEvent[] = [];
    for (const eventId of eventIds) {
      const event = await this.storage.get(eventId);
      if (event) {
        events.push(event);
      }
    }

    // 计算事件类型相关性
    const typeCount = new Map<string, number>();
    const pairCount = new Map<string, number>();

    for (const event of events) {
      const type = event.eventType;
      typeCount.set(type, (typeCount.get(type) ?? 0) + 1);

      // 查找关联事件
      if (event.relatedEventIds) {
        for (const relatedId of event.relatedEventIds) {
          const relatedEvent = await this.storage.get(relatedId);
          if (relatedEvent) {
            const pairKey = [type, relatedEvent.eventType].sort().join('|');
            pairCount.set(pairKey, (pairCount.get(pairKey) ?? 0) + 1);
          }
        }
      }
    }

    // 计算相关性系数
    const correlations: { event1: string; event2: string; correlation: number }[] = [];
    for (const [pairKey, count] of pairCount.entries()) {
      const [event1, event2] = pairKey.split('|');
      const expected = (typeCount.get(event1)! * typeCount.get(event2)!) / events.length;
      const correlation = count / expected;
      correlations.push({ event1, event2, correlation });
    }

    // 识别常见模式
    const patterns = this.identifyPatterns(events);

    return {
      correlations: correlations.sort((a, b) => b.correlation - a.correlation),
      patterns
    };
  }

  /**
   * 漏斗分析
   */
  async funnelAnalysis(
    steps: EventQuery[]
  ): Promise<{
    step: number;
    query: EventQuery;
    count: number;
    conversion: number;
    dropOff: number;
  }[]> {
    const results = [];
    let previousCount = 0;

    for (let i = 0; i < steps.length; i++) {
      const events = await this.storage.query(steps[i]);
      const count = events.length;

      let conversion = 0;
      let dropOff = 0;

      if (i > 0) {
        conversion = previousCount > 0 ? (count / previousCount) * 100 : 0;
        dropOff = previousCount - count;
      }

      results.push({
        step: i + 1,
        query: steps[i],
        count,
        conversion,
        dropOff
      });

      previousCount = count;
    }

    return results;
  }

  /**
   * 留存分析
   */
  async retentionAnalysis(
    cohortQuery: EventQuery,
    returnQuery: EventQuery,
    periods: number[] = [1, 7, 30]
  ): Promise<{
    cohortSize: number;
    retention: {
      period: number;
      count: number;
      rate: number;
    }[];
  }> {
    const cohortEvents = await this.storage.query(cohortQuery);
    const cohortSize = cohortEvents.length;

    const retention = [];

    for (const period of periods) {
      const periodDate = new Date(Date.now() - period * 24 * 60 * 60 * 1000);
      const periodQuery = { ...returnQuery, startTime: periodDate };
      const returnEvents = await this.storage.query(periodQuery);

      // 简化实现：计算有多少原始用户返回了
      const cohortUserIds = new Set(
        cohortEvents.map(e => e.actor.userId).filter(Boolean) as string[]
      );
      const returnUserIds = new Set(
        returnEvents.map(e => e.actor.userId).filter(Boolean) as string[]
      );

      let retainedCount = 0;
      for (const userId of cohortUserIds) {
        if (returnUserIds.has(userId)) {
          retainedCount++;
        }
      }

      retention.push({
        period,
        count: retainedCount,
        rate: cohortSize > 0 ? (retainedCount / cohortSize) * 100 : 0
      });
    }

    return {
      cohortSize,
      retention
    };
  }

  /**
   * 优化查询
   */
  private optimizeQuery(query: EventQuery): EventQuery {
    let optimized = { ...query };

    for (const rule of this.optimizationRules) {
      optimized = rule.optimize(optimized);
    }

    return optimized;
  }

  /**
   * 执行聚合查询
   */
  private async executeAggregation(query: AggregationQuery): Promise<AggregationResult[]> {
    const events = await this.storage.query(query.where ?? {});

    if (!query.groupBy || query.groupBy.length === 0) {
      // 不分组，全局聚合
      const value = this.calculateAggregation(events, query);
      return [{ value, alias: query.alias }];
    }

    // 分组聚合
    const groups = new Map<string, AuditEvent[]>();

    for (const event of events) {
      const key = this.getGroupKey(event, query.groupBy!);
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)!.push(event);
    }

    const results: AggregationResult[] = [];
    for (const [groupKey, groupEvents] of groups.entries()) {
      const value = this.calculateAggregation(groupEvents, query);
      results.push({
        groupKey,
        groupValue: this.parseGroupKey(groupKey),
        value,
        alias: query.alias
      });
    }

    return results.sort((a, b) => b.value - a.value);
  }

  /**
   * 计算聚合值
   */
  private calculateAggregation(events: AuditEvent[], query: AggregationQuery): number {
    switch (query.type) {
      case AggregationType.COUNT:
        return events.length;

      case AggregationType.COUNT_DISTINCT:
        const distinct = new Set();
        for (const event of events) {
          const value = this.getFieldValue(event, query.field);
          distinct.add(value);
        }
        return distinct.size;

      case AggregationType.SUM:
        let sum = 0;
        for (const event of events) {
          const value = this.getFieldValue(event, query.field);
          if (typeof value === 'number') {
            sum += value;
          }
        }
        return sum;

      case AggregationType.AVG:
        let total = 0;
        let count = 0;
        for (const event of events) {
          const value = this.getFieldValue(event, query.field);
          if (typeof value === 'number') {
            total += value;
            count++;
          }
        }
        return count > 0 ? total / count : 0;

      case AggregationType.MIN:
        let min: number | null = null;
        for (const event of events) {
          const value = this.getFieldValue(event, query.field);
          if (typeof value === 'number') {
            if (min === null || value < min) {
              min = value;
            }
          }
        }
        return min ?? 0;

      case AggregationType.MAX:
        let max: number | null = null;
        for (const event of events) {
          const value = this.getFieldValue(event, query.field);
          if (typeof value === 'number') {
            if (max === null || value > max) {
              max = value;
            }
          }
        }
        return max ?? 0;

      default:
        return 0;
    }
  }

  /**
   * 获取字段值
   */
  private getFieldValue(event: AuditEvent, field?: string): any {
    if (!field) return event;

    const parts = field.split('.');
    let value: any = event;

    for (const part of parts) {
      value = value?.[part];
    }

    return value;
  }

  /**
   * 获取分组键
   */
  private getGroupKey(event: AuditEvent, groupBy: string[]): string {
    const keys: string[] = [];

    for (const field of groupBy) {
      const value = this.getFieldValue(event, field);
      keys.push(String(value ?? 'null'));
    }

    return keys.join('|');
  }

  /**
   * 解析分组键
   */
  private parseGroupKey(key: string): any {
    const parts = key.split('|');
    if (parts.length === 1) {
      return parts[0];
    }
    return parts;
  }

  /**
   * 获取时间间隔的时间戳
   */
  private getTimestampForInterval(date: Date, interval: 'hour' | 'day' | 'week' | 'month'): number {
    const d = new Date(date);

    switch (interval) {
      case 'hour':
        d.setMinutes(0, 0, 0);
        break;
      case 'day':
        d.setHours(0, 0, 0, 0);
        break;
      case 'week':
        const dayOfWeek = d.getDay();
        d.setDate(d.getDate() - dayOfWeek);
        d.setHours(0, 0, 0, 0);
        break;
      case 'month':
        d.setDate(1);
        d.setHours(0, 0, 0, 0);
        break;
    }

    return d.getTime();
  }

  /**
   * 识别模式
   */
  private identifyPatterns(events: AuditEvent[]): {
    pattern: string[];
    frequency: number;
  }[] {
    const patterns = new Map<string, number>();

    // 简化实现：查找连续的事件序列
    for (let i = 0; i < events.length - 2; i++) {
      const pattern = [
        events[i].eventType,
        events[i + 1].eventType,
        events[i + 2].eventType
      ];
      const patternKey = pattern.join(' -> ');
      patterns.set(patternKey, (patterns.get(patternKey) ?? 0) + 1);
    }

    return Array.from(patterns.entries())
      .map(([pattern, frequency]) => ({
        pattern: pattern.split(' -> '),
        frequency
      }))
      .sort((a, b) => b.frequency - a.frequency)
      .slice(0, 10);
  }

  /**
   * 初始化查询优化规则
   */
  private initializeOptimizationRules(): QueryOptimizationRule[] {
    return [
      {
        name: 'limit_early',
        optimize: (query) => {
          // 如果没有聚合操作，尽早应用限制
          return query;
        }
      },
      {
        name: 'index_hint',
        optimize: (query) => {
          // 添加索引提示
          return query;
        }
      },
      {
        name: 'filter_reorder',
        optimize: (query) => {
          // 重新排序过滤器以提高效率
          return query;
        }
      }
    ];
  }

  /**
   * 添加优化规则
   */
  addOptimizationRule(rule: QueryOptimizationRule): void {
    this.optimizationRules.push(rule);
  }

  /**
   * 移除优化规则
   */
  removeOptimizationRule(name: string): void {
    this.optimizationRules = this.optimizationRules.filter(r => r.name !== name);
  }
}

/**
 * 创建审计查询管理器
 */
export function createAuditQueryManager(storage: IAuditStorage): AuditQueryManager {
  return new AuditQueryManager(storage);
}
