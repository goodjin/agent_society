/**
 * 审计日志存储系统
 * @module security/audit/audit_storage
 */

import { AuditEvent, EventQuery } from './types.js';

/**
 * 存储配置接口
 */
export interface AuditStorageConfig {
  /** 最大存储事件数 */
  maxEvents?: number;
  /** 保留天数 */
  retentionDays?: number;
  /** 是否启用压缩 */
  enableCompression?: boolean;
  /** 是否启用索引 */
  enableIndexing?: boolean;
  /** 归档路径 */
  archivePath?: string;
  /** 是否启用归档 */
  enableArchiving?: boolean;
  /** 归档间隔天数 */
  archiveIntervalDays?: number;
}

/**
 * 存储统计信息
 */
export interface StorageStats {
  /** 总事件数 */
  totalEvents: number;
  /** 存储大小（字节） */
  storageSize: number;
  /** 索引大小（字节） */
  indexSize: number;
  /** 归档文件数 */
  archiveCount: number;
  /** 最新事件时间 */
  newestEventTime?: Date;
  /** 最旧事件时间 */
  oldestEventTime?: Date;
}

/**
 * 存储接口
 */
export interface IAuditStorage {
  /** 保存事件 */
  save(event: AuditEvent): Promise<void>;
  /** 批量保存 */
  saveBatch(events: AuditEvent[]): Promise<void>;
  /** 获取事件 */
  get(eventId: string): Promise<AuditEvent | null>;
  /** 查询事件 */
  query(query: EventQuery): Promise<AuditEvent[]>;
  /** 删除事件 */
  delete(eventId: string): Promise<boolean>;
  /** 删除旧事件 */
  deleteOld(before: Date): Promise<number>;
  /** 获取统计信息 */
  getStats(): Promise<StorageStats>;
  /** 清空存储 */
  clear(): Promise<void>;
  /** 归档事件 */
  archive(before: Date): Promise<string>;
}

/**
 * 索引项接口
 */
interface IndexEntry {
  eventId: string;
  timestamp: number;
  category: string;
  eventType: string;
  userId?: string;
  agentId?: string;
  resourceType?: string;
  resourceId?: string;
  result: string;
  riskLevel: string;
}

/**
 * 内存审计存储
 */
export class InMemoryAuditStorage implements IAuditStorage {
  protected events: Map<string, AuditEvent>;
  protected config: Required<AuditStorageConfig>;
  protected indexes: Map<string, Set<string>>; // 索引：key -> eventIds
  protected archiveFiles: string[];

  constructor(config: AuditStorageConfig = {}) {
    this.config = {
      maxEvents: config.maxEvents ?? 100000,
      retentionDays: config.retentionDays ?? 90,
      enableCompression: config.enableCompression ?? false,
      enableIndexing: config.enableIndexing ?? true,
      archivePath: config.archivePath ?? './archives/audit',
      enableArchiving: config.enableArchiving ?? false,
      archiveIntervalDays: config.archiveIntervalDays ?? 30
    };

    this.events = new Map();
    this.indexes = new Map();
    this.archiveFiles = [];

    if (this.config.enableArchiving) {
      this.startArchiving();
    }
  }

  async save(event: AuditEvent): Promise<void> {
    // 检查容量限制
    if (this.events.size >= this.config.maxEvents) {
      await this.evictOldest();
    }

    this.events.set(event.eventId, event);

    // 更新索引
    if (this.config.enableIndexing) {
      this.updateIndexes(event);
    }
  }

  async saveBatch(events: AuditEvent[]): Promise<void> {
    for (const event of events) {
      await this.save(event);
    }
  }

  async get(eventId: string): Promise<AuditEvent | null> {
    return this.events.get(eventId) ?? null;
  }

  async query(query: EventQuery): Promise<AuditEvent[]> {
    let results: AuditEvent[];

    // 使用索引加速查询
    if (this.config.enableIndexing && this.canUseIndex(query)) {
      results = await this.queryWithIndex(query);
    } else {
      results = Array.from(this.events.values());
      results = this.applyFilters(results, query);
    }

    // 排序
    this.sortResults(results, query);

    // 分页
    return this.paginateResults(results, query);
  }

  async delete(eventId: string): Promise<boolean> {
    const deleted = this.events.delete(eventId);

    if (deleted && this.config.enableIndexing) {
      this.removeFromIndexes(eventId);
    }

    return deleted;
  }

  async deleteOld(before: Date): Promise<number> {
    let deleted = 0;

    for (const [eventId, event] of this.events.entries()) {
      if (event.timestamp < before) {
        this.events.delete(eventId);
        deleted++;

        if (this.config.enableIndexing) {
          this.removeFromIndexes(eventId);
        }
      }
    }

    return deleted;
  }

  async getStats(): Promise<StorageStats> {
    const events = Array.from(this.events.values());
    const storageSize = this.estimateStorageSize();

    let newestEventTime: Date | undefined;
    let oldestEventTime: Date | undefined;

    if (events.length > 0) {
      const sorted = events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
      oldestEventTime = sorted[0].timestamp;
      newestEventTime = sorted[sorted.length - 1].timestamp;
    }

    return {
      totalEvents: this.events.size,
      storageSize,
      indexSize: this.estimateIndexSize(),
      archiveCount: this.archiveFiles.length,
      newestEventTime,
      oldestEventTime
    };
  }

  async clear(): Promise<void> {
    this.events.clear();
    this.indexes.clear();
  }

  async archive(before: Date): Promise<string> {
    const eventsToArchive: AuditEvent[] = [];

    for (const [eventId, event] of this.events.entries()) {
      if (event.timestamp < before) {
        eventsToArchive.push(event);
      }
    }

    if (eventsToArchive.length === 0) {
      throw new Error('No events to archive');
    }

    // 创建归档文件名
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const archiveFilename = `${this.config.archivePath}/audit-${timestamp}.json`;

    // 在实际实现中，这里应该将事件写入文件并可能压缩
    // 为了简化，我们只是模拟归档过程
    const archiveData = {
      archivedAt: new Date(),
      eventCount: eventsToArchive.length,
      events: eventsToArchive
    };

    // 模拟保存归档
    this.archiveFiles.push(archiveFilename);

    // 从存储中删除已归档的事件
    for (const event of eventsToArchive) {
      await this.delete(event.eventId);
    }

    return archiveFilename;
  }

  /**
   * 检查是否可以使用索引
   */
  protected canUseIndex(query: EventQuery): boolean {
    return !!(query.userId || query.agentId || query.resourceType || query.category);
  }

  /**
   * 使用索引查询
   */
  protected async queryWithIndex(query: EventQuery): Promise<AuditEvent[]> {
    let candidateIds: Set<string> | null = null;

    // 按用户 ID 索引
    if (query.userId) {
      const key = `user:${query.userId}`;
      candidateIds = this.indexes.get(key) ?? new Set();
    }

    // 按 Agent ID 索引
    if (query.agentId) {
      const key = `agent:${query.agentId}`;
      const agentIds = this.indexes.get(key) ?? new Set();
      candidateIds = candidateIds
        ? this.intersectSets(candidateIds, agentIds)
        : agentIds;
    }

    // 按资源类型索引
    if (query.resourceType) {
      const key = `resource:${query.resourceType}`;
      const resourceIds = this.indexes.get(key) ?? new Set();
      candidateIds = candidateIds
        ? this.intersectSets(candidateIds, resourceIds)
        : resourceIds;
    }

    // 按类别索引
    if (query.category) {
      const key = `category:${query.category}`;
      const categoryIds = this.indexes.get(key) ?? new Set();
      candidateIds = candidateIds
        ? this.intersectSets(candidateIds, categoryIds)
        : categoryIds;
    }

    // 获取候选事件
    const results: AuditEvent[] = [];
    if (candidateIds) {
      for (const eventId of candidateIds) {
        const event = this.events.get(eventId);
        if (event) {
          results.push(event);
        }
      }
    }

    return this.applyFilters(results, query);
  }

  /**
   * 应用过滤器
   */
  protected applyFilters(events: AuditEvent[], query: EventQuery): AuditEvent[] {
    let results = [...events];

    // 按事件类型过滤
    if (query.eventTypes && query.eventTypes.length > 0) {
      results = results.filter(e => query.eventTypes!.includes(e.eventType));
    }

    // 按操作结果过滤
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

    return results;
  }

  /**
   * 排序结果
   */
  protected sortResults(results: AuditEvent[], query: EventQuery): void {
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
  }

  /**
   * 分页结果
   */
  protected paginateResults(results: AuditEvent[], query: EventQuery): AuditEvent[] {
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    return results.slice(offset, offset + limit);
  }

  /**
   * 更新索引
   */
  protected updateIndexes(event: AuditEvent): void {
    // 按用户索引
    if (event.actor.userId) {
      const key = `user:${event.actor.userId}`;
      this.addToIndex(key, event.eventId);
    }

    // 按 Agent 索引
    if (event.actor.agentId) {
      const key = `agent:${event.actor.agentId}`;
      this.addToIndex(key, event.eventId);
    }

    // 按资源类型索引
    const resourceKey = `resource:${event.resource.type}`;
    this.addToIndex(resourceKey, event.eventId);

    // 按类别索引
    const categoryKey = `category:${event.category}`;
    this.addToIndex(categoryKey, event.eventId);

    // 按风险级别索引
    const riskKey = `risk:${event.riskLevel}`;
    this.addToIndex(riskKey, event.eventId);

    // 按结果索引
    const resultKey = `result:${event.result}`;
    this.addToIndex(resultKey, event.eventId);
  }

  /**
   * 添加到索引
   */
  protected addToIndex(key: string, eventId: string): void {
    if (!this.indexes.has(key)) {
      this.indexes.set(key, new Set());
    }
    this.indexes.get(key)!.add(eventId);
  }

  /**
   * 从索引中移除
   */
  protected removeFromIndexes(eventId: string): void {
    for (const [key, eventIds] of this.indexes.entries()) {
      eventIds.delete(eventId);
      if (eventIds.size === 0) {
        this.indexes.delete(key);
      }
    }
  }

  /**
   * 集合交集
   */
  protected intersectSets<T>(set1: Set<T>, set2: Set<T>): Set<T> {
    const result = new Set<T>();
    for (const item of set1) {
      if (set2.has(item)) {
        result.add(item);
      }
    }
    return result;
  }

  /**
   * 估算存储大小
   */
  protected estimateStorageSize(): number {
    let size = 0;
    for (const event of this.events.values()) {
      size += JSON.stringify(event).length;
    }
    return size;
  }

  /**
   * 估算索引大小
   */
  protected estimateIndexSize(): number {
    let size = 0;
    for (const [key, eventIds] of this.indexes.entries()) {
      size += key.length + eventIds.size * 36; // 估算每个 ID 36 字节
    }
    return size;
  }

  /**
   * 驱逐最旧的事件
   */
  protected async evictOldest(): Promise<void> {
    let oldestEvent: AuditEvent | null = null;
    let oldestTime = Date.now();

    for (const event of this.events.values()) {
      if (event.timestamp.getTime() < oldestTime) {
        oldestTime = event.timestamp.getTime();
        oldestEvent = event;
      }
    }

    if (oldestEvent) {
      await this.delete(oldestEvent.eventId);
    }
  }

  /**
   * 启动自动归档
   */
  protected startArchiving(): void {
    // 每天检查一次是否需要归档
    setInterval(async () => {
      const cutoff = new Date(Date.now() - this.config.archiveIntervalDays * 24 * 60 * 60 * 1000);
      try {
        await this.archive(cutoff);
      } catch (error) {
        console.error('Archive failed:', error);
      }
    }, 24 * 60 * 60 * 1000);
  }

  /**
   * 获取配置
   */
  getConfig(): Required<AuditStorageConfig> {
    return { ...this.config };
  }

  /**
   * 更新配置
   */
  updateConfig(updates: Partial<AuditStorageConfig>): void {
    Object.assign(this.config, updates);
  }

  /**
   * 销毁存储
   */
  destroy(): void {
    this.events.clear();
    this.indexes.clear();
    this.archiveFiles.length = 0;
  }
}

/**
 * 创建审计存储
 */
export function createAuditStorage(config?: AuditStorageConfig): IAuditStorage {
  return new InMemoryAuditStorage(config);
}
