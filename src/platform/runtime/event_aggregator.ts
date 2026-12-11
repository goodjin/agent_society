// @ts-nocheck
/**
 * Event Aggregator Module
 *
 * 职责：
 * - 事件聚合计算
 * - 窗口函数支持
 * - 事件归约操作
 * - 聚合结果缓存
 *
 * 设计原则：
 * - 高性能：使用缓存和增量计算
 * - 灵活性：支持多种聚合操作
 * - 实时性：支持流式聚合
 * - 可扩展：易于添加新的聚合函数
 *
 * @module runtime/event_aggregator
 */

import { EventStore, StoredEvent } from './event_store.js';

/**
 * 窗口类型
 */
export enum WindowType {
  /** 滚动窗口（固定大小，滑动前进） */
  TUMBLING = 'TUMBLING',
  /** 滑动窗口（固定大小，重叠滑动） */
  SLIDING = 'SLIDING',
  /** 会话窗口（基于活动间隔） */
  SESSION = 'SESSION'
}

/**
 * 窗口定义
 */
export interface WindowDefinition {
  /** 窗口类型 */
  type: WindowType;
  /** 窗口大小（毫秒） */
  size: number;
  /** 滑动步长（毫秒，仅用于滑动窗口） */
  slide?: number;
  /** 会话超时（毫秒，仅用于会话窗口） */
  sessionTimeout?: number;
}

/**
 * 聚合函数类型
 */
export type AggregateFunction =
  | 'count'
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'first'
  | 'last'
  | 'distinct'
  | 'collect'
  | 'custom';

/**
 * 聚合定义
 */
export interface AggregateDefinition {
  /** 聚合函数 */
  function: AggregateFunction;
  /** 字段路径（用于数值聚合） */
  field?: string;
  /** 自定义聚合函数 */
  customFn?: (events: StoredEvent[]) => any;
  /** 聚合结果的键名 */
  alias?: string;
}

/**
 * 聚合查询
 */
export interface AggregateQuery {
  /** 聚合根ID（可选） */
  aggregateId?: string;
  /** 事件类型（可选） */
  eventType?: string;
  /** 时间范围 */
  timeRange?: {
    from: Date;
    to: Date;
  };
  /** 窗口定义（可选） */
  window?: WindowDefinition;
  /** 分组字段（可选） */
  groupBy?: string;
  /** 聚合定义列表 */
  aggregates: AggregateDefinition[];
  /** 过滤条件（可选） */
  filter?: (event: StoredEvent) => boolean;
}

/**
 * 聚合结果
 */
export interface AggregateResult {
  /** 聚合值 */
  value: any;
  /** 计数 */
  count: number;
  /** 窗口开始时间 */
  windowStart?: Date;
  /** 窗口结束时间 */
  windowEnd?: Date;
  /** 分组键 */
  groupKey?: string;
}

/**
 * 聚合结果集
 */
export interface AggregateResultSet {
  /** 结果列表 */
  results: AggregateResult[];
  /** 查询耗时（毫秒） */
  duration: number;
  /** 缓存命中 */
  cached: boolean;
}

/**
 * 聚合缓存条目
 */
interface AggregateCacheEntry {
  /** 缓存键 */
  key: string;
  /** 查询定义 */
  query: AggregateQuery;
  /** 聚合结果 */
  result: AggregateResultSet;
  /** 缓存时间 */
  timestamp: Date;
  /** 命中次数 */
  hits: number;
}

/**
 * 事件聚合器类
 *
 * 负责事件的聚合计算和结果缓存
 */
export class EventAggregator {
  /** 事件存储 */
  private readonly _eventStore: EventStore;
  /** 聚合缓存 */
  private readonly _cache: Map<string, AggregateCacheEntry>;
  /** 缓存TTL（毫秒） */
  private readonly _cacheTTL: number;
  /** 最大缓存大小 */
  private readonly _maxCacheSize: number;
  /** 日志记录器 */
  private readonly _logger: any;

  /**
   * 创建事件聚合器实例
   *
   * @param {EventStore} eventStore - 事件存储实例
   * @param {object} options - 配置选项
   */
  constructor(
    eventStore: EventStore,
    options: {
      cacheTTL?: number;
      maxCacheSize?: number;
      logger?: any;
    } = {}
  ) {
    this._eventStore = eventStore;
    this._cache = new Map();
    this._cacheTTL = options.cacheTTL || 60000; // 默认60秒
    this._maxCacheSize = options.maxCacheSize || 1000;
    this._logger = options.logger || null;
  }

  // ==================== 聚合查询 ====================

  /**
   * 执行聚合查询
   *
   * @param {AggregateQuery} query - 聚合查询
   * @returns {Promise<AggregateResultSet>} 聚合结果集
   */
  async aggregate(query: AggregateQuery): Promise<AggregateResultSet> {
    const startTime = Date.now();

    // 检查缓存
    const cacheKey = this._generateCacheKey(query);
    const cached = this._getFromCache(cacheKey);

    if (cached) {
      void this._logger?.debug?.('Aggregate cache hit', {
        cacheKey,
        hitCount: cached.hits + 1
      });

      cached.hits++;
      cached.timestamp = new Date();

      return {
        ...cached.result,
        cached: true
      };
    }

    // 执行聚合
    const results = await this._executeAggregate(query);
    const duration = Date.now() - startTime;

    const resultSet: AggregateResultSet = {
      results,
      duration,
      cached: false
    };

    // 更新缓存
    this._addToCache(cacheKey, query, resultSet);

    return resultSet;
  }

  /**
   * 批量执行聚合查询
   *
   * @param {AggregateQuery[]} queries - 聚合查询列表
   * @returns {Promise<AggregateResultSet[]>} 聚合结果集列表
   */
  async aggregateBatch(queries: AggregateQuery[]): Promise<AggregateResultSet[]> {
    const results: AggregateResultSet[] = [];

    for (const query of queries) {
      const result = await this.aggregate(query);
      results.push(result);
    }

    return results;
  }

  // ==================== 预定义聚合函数 ====================

  /**
   * 计数聚合
   *
   * @param {AggregateQuery} query - 聚合查询
   * @returns {Promise<AggregateResultSet>} 聚合结果集
   */
  async count(query: Omit<AggregateQuery, 'aggregates'>): Promise<AggregateResultSet> {
    return this.aggregate({
      ...query,
      aggregates: [{ function: 'count', alias: 'count' }]
    });
  }

  /**
   * 求和聚合
   *
   * @param {AggregateQuery} query - 聚合查询
   * @param {string} field - 字段路径
   * @returns {Promise<AggregateResultSet>} 聚合结果集
   */
  async sum(
    query: Omit<AggregateQuery, 'aggregates'>,
    field: string
  ): Promise<AggregateResultSet> {
    return this.aggregate({
      ...query,
      aggregates: [{ function: 'sum', field, alias: 'sum' }]
    });
  }

  /**
   * 平均值聚合
   *
   * @param {AggregateQuery} query - 聚合查询
   * @param {string} field - 字段路径
   * @returns {Promise<AggregateResultSet>} 聚合结果集
   */
  async avg(
    query: Omit<AggregateQuery, 'aggregates'>,
    field: string
  ): Promise<AggregateResultSet> {
    return this.aggregate({
      ...query,
      aggregates: [{ function: 'avg', field, alias: 'avg' }]
    });
  }

  // ==================== 窗口聚合 ====================

  /**
   * 滚动窗口聚合
   *
   * @param {AggregateQuery} query - 聚合查询（不含窗口定义）
   * @param {number} windowSize - 窗口大小（毫秒）
   * @returns {Promise<AggregateResultSet>} 聚合结果集
   */
  async tumblingWindow(
    query: Omit<AggregateQuery, 'window'>,
    windowSize: number
  ): Promise<AggregateResultSet> {
    return this.aggregate({
      ...query,
      window: {
        type: WindowType.TUMBLING,
        size: windowSize
      }
    });
  }

  /**
   * 滑动窗口聚合
   *
   * @param {AggregateQuery} query - 聚合查询（不含窗口定义）
   * @param {number} windowSize - 窗口大小（毫秒）
   * @param {number} slideSize - 滑动步长（毫秒）
   * @returns {Promise<AggregateResultSet>} 聚合结果集
   */
  async slidingWindow(
    query: Omit<AggregateQuery, 'window'>,
    windowSize: number,
    slideSize: number
  ): Promise<AggregateResultSet> {
    return this.aggregate({
      ...query,
      window: {
        type: WindowType.SLIDING,
        size: windowSize,
        slide: slideSize
      }
    });
  }

  // ==================== 流式聚合 ====================

  /**
   * 创建流式聚合器
   *
   * @param {AggregateQuery} query - 聚合查询
   * @param {number} interval - 更新间隔（毫秒）
   * @returns {{start: () => void, stop: () => void, onResult: (callback: (result: AggregateResult) => void) => void}} 流式聚合器
   */
  createStreamAggregator(
    query: AggregateQuery,
    interval: number = 1000
  ) {
    let timer: NodeJS.Timeout | null = null;
    let running = false;
    const callbacks: Array<(result: AggregateResult) => void> = [];

    const start = () => {
      if (running) return;

      running = true;

      const execute = async () => {
        if (!running) return;

        const results = await this.aggregate(query);

        for (const result of results.results) {
          for (const callback of callbacks) {
            try {
              callback(result);
            } catch (error) {
              void this._logger?.error?.('Stream aggregator callback failed', {
                error: error?.message
              });
            }
          }
        }

        if (running) {
          timer = setTimeout(execute, interval);
        }
      };

      execute();
    };

    const stop = () => {
      running = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const onResult = (callback: (result: AggregateResult) => void) => {
      callbacks.push(callback);
    };

    return { start, stop, onResult };
  }

  // ==================== 缓存管理 ====================

  /**
   * 清除聚合缓存
   *
   * @param {string} pattern - 缓存键模式（可选，不提供则清除全部）
   */
  clearCache(pattern?: string): void {
    if (pattern) {
      const regex = new RegExp(pattern);
      for (const key of this._cache.keys()) {
        if (regex.test(key)) {
          this._cache.delete(key);
        }
      }
    } else {
      this._cache.clear();
    }

    void this._logger?.info?.('Aggregate cache cleared', {
      pattern: pattern || 'all'
    });
  }

  /**
   * 获取缓存统计信息
   *
   * @returns {{size: number, hitRate: number, entries: Array<{key: string, hits: number, age: number}>}} 缓存统计
   */
  getCacheStats(): {
    size: number;
    hitRate: number;
    entries: Array<{ key: string; hits: number; age: number }>;
  } {
    const entries = Array.from(this._cache.values()).map(entry => ({
      key: entry.key,
      hits: entry.hits,
      age: Date.now() - entry.timestamp.getTime()
    }));

    const totalHits = entries.reduce((sum, e) => sum + e.hits, 0);
    const hitRate = entries.length > 0 ? totalHits / entries.length : 0;

    return {
      size: this._cache.size,
      hitRate,
      entries
    };
  }

  // ==================== 私有方法 ====================

  /**
   * 执行聚合查询
   *
   * @param {AggregateQuery} query - 聚合查询
   * @returns {Promise<AggregateResult[]>} 聚合结果列表
   * @private
   */
  async _executeAggregate(query: AggregateQuery): Promise<AggregateResult[]> {
    // 获取事件
    let events: StoredEvent[] = [];

    if (query.aggregateId) {
      const result = await this._eventStore.getEventsByAggregate(
        query.aggregateId,
        query.timeRange ? {
          fromVersion: 0,
          toVersion: undefined,
          limit: undefined
        } : undefined
      );

      if (result.success && result.events) {
        events = result.events;
      }
    } else if (query.eventType) {
      const result = await this._eventStore.getEventsByType(
        query.eventType,
        query.timeRange ? {
          fromTimestamp: query.timeRange.from,
          toTimestamp: query.timeRange.to,
          limit: undefined
        } : undefined
      );

      if (result.success && result.events) {
        events = result.events;
      }
    } else {
      // 如果没有指定 aggregateId 或 eventType，需要获取所有事件
      // 通过遍历所有分区来获取
      // 注意：这是一个简化实现，实际生产环境可能需要更高效的方式
      const partitions = this._eventStore.getPartitions();

      for (const partition of partitions) {
        // 这里需要从分区读取事件，但由于 EventStore 没有暴露读取分区的方法
        // 我们需要使用现有的方法或添加新方法
        // 作为临时解决方案，我们假设用户会指定 eventType 或 aggregateId
        void this._logger?.warn?.('Aggregate query without eventType or aggregateId may return empty results');
      }
    }

    // 应用时间范围过滤
    if (query.timeRange) {
      events = events.filter(event =>
        event.timestamp >= query.timeRange!.from &&
        event.timestamp <= query.timeRange!.to
      );
    }

    // 应用自定义过滤
    if (query.filter) {
      events = events.filter(query.filter);
    }

    // 如果定义了窗口，应用窗口
    if (query.window) {
      return this._applyWindow(events, query);
    }

    // 如果定义了分组，应用分组
    if (query.groupBy) {
      return this._applyGrouping(events, query);
    }

    // 直接执行聚合
    return [this._executeAggregates(events, query.aggregates)];
  }

  /**
   * 应用窗口
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {AggregateQuery} query - 聚合查询
   * @returns {AggregateResult[]} 聚合结果列表
   * @private
   */
  _applyWindow(events: StoredEvent[], query: AggregateQuery): AggregateResult[] {
    const results: AggregateResult[] = [];
    const window = query.window!;

    // 按时间排序
    events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    if (window.type === WindowType.TUMBLING) {
      // 滚动窗口
      const windows = this._createTumblingWindows(events, window.size);

      for (const win of windows) {
        const result = this._executeAggregates(win.events, query.aggregates);
        result.windowStart = win.start;
        result.windowEnd = win.end;
        results.push(result);
      }
    } else if (window.type === WindowType.SLIDING) {
      // 滑动窗口
      const slideSize = window.slide || window.size;
      const windows = this._createSlidingWindows(events, window.size, slideSize);

      for (const win of windows) {
        const result = this._executeAggregates(win.events, query.aggregates);
        result.windowStart = win.start;
        result.windowEnd = win.end;
        results.push(result);
      }
    }

    return results;
  }

  /**
   * 应用分组
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {AggregateQuery} query - 聚合查询
   * @returns {AggregateResult[]} 聚合结果列表
   * @private
   */
  _applyGrouping(events: StoredEvent[], query: AggregateQuery): AggregateResult[] {
    const results: AggregateResult[] = [];
    const groups = this._groupByField(events, query.groupBy!);

    for (const [groupKey, groupEvents] of groups.entries()) {
      const result = this._executeAggregates(groupEvents, query.aggregates);
      result.groupKey = groupKey;
      results.push(result);
    }

    return results;
  }

  /**
   * 执行聚合函数
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {AggregateDefinition[]} aggregates - 聚合定义列表
   * @returns {AggregateResult} 聚合结果
   * @private
   */
  _executeAggregates(
    events: StoredEvent[],
    aggregates: AggregateDefinition[]
  ): AggregateResult {
    const value: any = {};

    for (const agg of aggregates) {
      const alias = agg.alias || agg.function;

      switch (agg.function) {
        case 'count':
          value[alias] = events.length;
          break;

        case 'sum':
          if (agg.field) {
            value[alias] = this._sumField(events, agg.field);
          }
          break;

        case 'avg':
          if (agg.field) {
            value[alias] = this._avgField(events, agg.field);
          }
          break;

        case 'min':
          if (agg.field) {
            value[alias] = this._minField(events, agg.field);
          }
          break;

        case 'max':
          if (agg.field) {
            value[alias] = this._maxField(events, agg.field);
          }
          break;

        case 'first':
          value[alias] = events.length > 0 ? events[0] : null;
          break;

        case 'last':
          value[alias] = events.length > 0 ? events[events.length - 1] : null;
          break;

        case 'distinct':
          value[alias] = this._distinctField(events, agg.field);
          break;

        case 'collect':
          value[alias] = events;
          break;

        case 'custom':
          if (agg.customFn) {
            value[alias] = agg.customFn(events);
          }
          break;
      }
    }

    return {
      value,
      count: events.length
    };
  }

  /**
   * 创建滚动窗口
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {number} size - 窗口大小
   * @returns {Array<{start: Date, end: Date, events: StoredEvent[]}>} 窗口列表
   * @private
   */
  _createTumblingWindows(
    events: StoredEvent[],
    size: number
  ): Array<{ start: Date; end: Date; events: StoredEvent[] }> {
    const windows: Array<{ start: Date; end: Date; events: StoredEvent[] }> = [];

    if (events.length === 0) return windows;

    const startTime = events[0].timestamp.getTime();
    const endTime = events[events.length - 1].timestamp.getTime();

    for (let windowStart = startTime; windowStart < endTime; windowStart += size) {
      const windowEnd = windowStart + size;

      const windowEvents = events.filter(
        event => event.timestamp.getTime() >= windowStart &&
                 event.timestamp.getTime() < windowEnd
      );

      if (windowEvents.length > 0) {
        windows.push({
          start: new Date(windowStart),
          end: new Date(windowEnd),
          events: windowEvents
        });
      }
    }

    return windows;
  }

  /**
   * 创建滑动窗口
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {number} size - 窗口大小
   * @param {number} slide - 滑动步长
   * @returns {Array<{start: Date, end: Date, events: StoredEvent[]}>} 窗口列表
   * @private
   */
  _createSlidingWindows(
    events: StoredEvent[],
    size: number,
    slide: number
  ): Array<{ start: Date; end: Date; events: StoredEvent[] }> {
    const windows: Array<{ start: Date; end: Date; events: StoredEvent[] }> = [];

    if (events.length === 0) return windows;

    const startTime = events[0].timestamp.getTime();
    const endTime = events[events.length - 1].timestamp.getTime();

    for (let windowStart = startTime; windowStart + size <= endTime; windowStart += slide) {
      const windowEnd = windowStart + size;

      const windowEvents = events.filter(
        event => event.timestamp.getTime() >= windowStart &&
                 event.timestamp.getTime() < windowEnd
      );

      if (windowEvents.length > 0) {
        windows.push({
          start: new Date(windowStart),
          end: new Date(windowEnd),
          events: windowEvents
        });
      }
    }

    return windows;
  }

  /**
   * 按字段分组
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {string} field - 字段路径
   * @returns {Map<any, StoredEvent[]>} 分组结果
   * @private
   */
  _groupByField(events: StoredEvent[], field: string): Map<any, StoredEvent[]> {
    const groups = new Map<any, StoredEvent[]>();

    for (const event of events) {
      const value = this._getFieldValue(event, field);

      if (!groups.has(value)) {
        groups.set(value, []);
      }

      groups.get(value)!.push(event);
    }

    return groups;
  }

  /**
   * 获取字段值
   *
   * @param {StoredEvent} event - 事件对象
   * @param {string} field - 字段路径（支持点号分隔的嵌套路径）
   * @returns {any} 字段值
   * @private
   */
  _getFieldValue(event: StoredEvent, field: string): any {
    const parts = field.split('.');
    let value: any = event;

    for (const part of parts) {
      if (value && typeof value === 'object') {
        value = value[part];
      } else {
        return undefined;
      }
    }

    return value;
  }

  /**
   * 对字段求和
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {string} field - 字段路径
   * @returns {number} 求和结果
   * @private
   */
  _sumField(events: StoredEvent[], field: string): number {
    return events.reduce((sum, event) => {
      const value = this._getFieldValue(event, field);
      return sum + (typeof value === 'number' ? value : 0);
    }, 0);
  }

  /**
   * 对字段求平均值
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {string} field - 字段路径
   * @returns {number} 平均值
   * @private
   */
  _avgField(events: StoredEvent[], field: string): number {
    if (events.length === 0) return 0;

    const sum = this._sumField(events, field);
    return sum / events.length;
  }

  /**
   * 获取字段最小值
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {string} field - 字段路径
   * @returns {number} 最小值
   * @private
   */
  _minField(events: StoredEvent[], field: string): number {
    let min = Infinity;

    for (const event of events) {
      const value = this._getFieldValue(event, field);
      if (typeof value === 'number' && value < min) {
        min = value;
      }
    }

    return min === Infinity ? 0 : min;
  }

  /**
   * 获取字段最大值
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {string} field - 字段路径
   * @returns {number} 最大值
   * @private
   */
  _maxField(events: StoredEvent[], field: string): number {
    let max = -Infinity;

    for (const event of events) {
      const value = this._getFieldValue(event, field);
      if (typeof value === 'number' && value > max) {
        max = value;
      }
    }

    return max === -Infinity ? 0 : max;
  }

  /**
   * 获取字段的不同值
   *
   * @param {StoredEvent[]} events - 事件列表
   * @param {string} field - 字段路径
   * @returns {any[]} 不同值列表
   * @private
   */
  _distinctField(events: StoredEvent[], field: string): any[] {
    const values = new Set<any>();

    for (const event of events) {
      const value = this._getFieldValue(event, field);
      values.add(value);
    }

    return Array.from(values);
  }

  /**
   * 生成缓存键
   *
   * @param {AggregateQuery} query - 聚合查询
   * @returns {string} 缓存键
   * @private
   */
  _generateCacheKey(query: AggregateQuery): string {
    const key = {
      aggregateId: query.aggregateId,
      eventType: query.eventType,
      timeRange: query.timeRange ? {
        from: query.timeRange.from.toISOString(),
        to: query.timeRange.to.toISOString()
      } : null,
      window: query.window,
      groupBy: query.groupBy,
      aggregates: query.aggregates
    };

    return Buffer.from(JSON.stringify(key)).toString('base64');
  }

  /**
   * 从缓存获取结果
   *
   * @param {string} key - 缓存键
   * @returns {AggregateCacheEntry|null} 缓存条目
   * @private
   */
  _getFromCache(key: string): AggregateCacheEntry | null {
    const entry = this._cache.get(key);

    if (!entry) return null;

    // 检查是否过期
    const age = Date.now() - entry.timestamp.getTime();
    if (age > this._cacheTTL) {
      this._cache.delete(key);
      return null;
    }

    return entry;
  }

  /**
   * 添加结果到缓存
   *
   * @param {string} key - 缓存键
   * @param {AggregateQuery} query - 聚合查询
   * @param {AggregateResultSet} result - 聚合结果
   * @private
   */
  _addToCache(
    key: string,
    query: AggregateQuery,
    result: AggregateResultSet
  ): void {
    // 如果缓存已满，移除最旧的条目
    if (this._cache.size >= this._maxCacheSize) {
      const oldestKey = this._cache.keys().next().value;
      this._cache.delete(oldestKey);
    }

    this._cache.set(key, {
      key,
      query,
      result,
      timestamp: new Date(),
      hits: 0
    });
  }
}
