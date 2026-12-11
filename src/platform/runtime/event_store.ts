// @ts-nocheck
/**
 * Event Store Module
 *
 * 职责：
 * - 事件持久化存储
 * - 事件序列化和反序列化
 * - 事件索引和分区管理
 * - 支持事件查询和重放
 *
 * 设计原则：
 * - 不可变性：事件一旦存储不可修改
 * - 顺序性：保证事件按时间顺序存储
 * - 可追溯：完整记录事件历史
 * - 高性能：支持批量写入和查询
 *
 * @module runtime/event_store
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';

/**
 * 事件元数据
 */
export interface EventMetadata {
  /** 事件来源 */
  source: string;
  /** 关联的用户ID */
  userId?: string;
  /** 关联的会话ID */
  sessionId?: string;
  /** 关联的任务ID */
  taskId?: string;
  /** 额外的元数据 */
  [key: string]: any;
}

/**
 * 存储的事件
 */
export interface StoredEvent {
  /** 事件ID（唯一标识符） */
  eventId: string;
  /** 事件类型 */
  eventType: string;
  /** 聚合根ID（聚合实体标识） */
  aggregateId: string;
  /** 版本号（乐观并发控制） */
  version: number;
  /** 事件数据 */
  data: any;
  /** 事件元数据 */
  metadata: EventMetadata;
  /** 时间戳 */
  timestamp: Date;
  /** 序列号（全局递增） */
  sequenceNumber?: number;
}

/**
 * 事件序列化器接口
 */
export interface IEventSerializer {
  /** 序列化事件 */
  serialize(event: StoredEvent): string;
  /** 反序列化事件 */
  deserialize(data: string): StoredEvent;
}

/**
 * JSON 事件序列化器
 */
export class JsonEventSerializer implements IEventSerializer {
  serialize(event: StoredEvent): string {
    return JSON.stringify({
      ...event,
      timestamp: event.timestamp.toISOString()
    });
  }

  deserialize(data: string): StoredEvent {
    const parsed = JSON.parse(data);
    return {
      ...parsed,
      timestamp: new Date(parsed.timestamp)
    };
  }
}

/**
 * 事件索引
 */
export interface EventIndex {
  /** 按事件类型索引 */
  byType: Map<string, Set<string>>;
  /** 按聚合根ID索引 */
  byAggregate: Map<string, Set<string>>;
  /** 按时间范围索引 */
  byTime: Map<string, Set<string>>;
  /** 按版本号索引 */
  byVersion: Map<string, Set<string>>;
}

/**
 * 事件分区信息
 */
export interface EventPartition {
  /** 分区ID */
  partitionId: string;
  /** 分区路径 */
  partitionPath: string;
  /** 分区中的事件数量 */
  eventCount: number;
  /** 分区大小（字节） */
  size: number;
  /** 分区创建时间 */
  createdAt: Date;
  /** 分区最后更新时间 */
  lastUpdated: Date;
}

/**
 * 事件存储配置
 */
export interface EventStoreConfig {
  /** 存储根目录 */
  storagePath: string;
  /** 分区大小（事件数量） */
  partitionSize?: number;
  /** 序列化器 */
  serializer?: IEventSerializer;
  /** 是否启用索引 */
  enableIndex?: boolean;
  /** 是否启用压缩 */
  enableCompression?: boolean;
  /** 日志记录器 */
  logger?: any;
}

/**
 * 事件存储类
 *
 * 负责事件的持久化存储、索引管理和分区
 */
export class EventStore {
  /** 存储配置 */
  private readonly _config: Required<EventStoreConfig>;
  /** 序列化器 */
  private readonly _serializer: IEventSerializer;
  /** 事件索引 */
  private _index: EventIndex;
  /** 事件序列号 */
  private _sequenceNumber: number;
  /** 当前分区 */
  private _currentPartition: EventPartition | null;
  /** 分区列表 */
  private _partitions: Map<string, EventPartition>;
  /** 内存缓存（最近的事件） */
  private _cache: Map<string, StoredEvent>;
  /** 缓存大小限制 */
  private readonly _cacheSize: number;

  /**
   * 创建事件存储实例
   *
   * @param {EventStoreConfig} config - 配置选项
   */
  constructor(config: EventStoreConfig) {
    this._config = {
      storagePath: config.storagePath,
      partitionSize: config.partitionSize || 1000,
      serializer: config.serializer || new JsonEventSerializer(),
      enableIndex: config.enableIndex !== false,
      enableCompression: config.enableCompression || false,
      logger: config.logger || null
    };

    this._serializer = this._config.serializer;
    this._sequenceNumber = 0;
    this._currentPartition = null;
    this._partitions = new Map();
    this._cache = new Map();
    this._cacheSize = 1000;

    // 初始化索引
    this._index = {
      byType: new Map(),
      byAggregate: new Map(),
      byTime: new Map(),
      byVersion: new Map()
    };

    // 确保存储目录存在
    this._ensureStorageDirectory();

    // 加载现有分区
    this._loadPartitions();
  }

  // ==================== 事件存储 ====================

  /**
   * 追加单个事件
   *
   * @param {StoredEvent} event - 要存储的事件
   * @returns {Promise<{success: boolean, sequenceNumber?: number, error?: string}>} 存储结果
   */
  async append(event: StoredEvent): Promise<{
    success: boolean;
    sequenceNumber?: number;
    error?: string;
  }> {
    try {
      // 验证事件
      const validation = this._validateEvent(event);
      if (!validation.valid) {
        return {
          success: false,
          error: `Invalid event: ${validation.errors.join(', ')}`
        };
      }

      // 分配序列号
      this._sequenceNumber++;
      event.sequenceNumber = this._sequenceNumber;

      // 确保事件有时间戳
      if (!event.timestamp) {
        event.timestamp = new Date();
      }

      // 序列化事件
      const serialized = this._serializer.serialize(event);

      // 写入分区
      await this._writeToPartition(event.eventId, serialized);

      // 更新索引
      if (this._config.enableIndex) {
        this._updateIndex(event);
      }

      // 更新缓存
      this._updateCache(event);

      // 更新当前分区
      await this._updateCurrentPartition();

      void this._config.logger?.info?.('Event appended', {
        eventId: event.eventId,
        eventType: event.eventType,
        aggregateId: event.aggregateId,
        version: event.version,
        sequenceNumber: event.sequenceNumber
      });

      return {
        success: true,
        sequenceNumber: event.sequenceNumber
      };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._config.logger?.error?.('Failed to append event', {
        eventId: event.eventId,
        error: errorMessage
      });

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  /**
   * 批量追加事件
   *
   * @param {StoredEvent[]} events - 要存储的事件数组
   * @returns {Promise<{success: boolean, appended: number, failed: number, error?: string}>} 存储结果
   */
  async appendBatch(events: StoredEvent[]): Promise<{
    success: boolean;
    appended: number;
    failed: number;
    error?: string;
  }> {
    let appended = 0;
    let failed = 0;

    for (const event of events) {
      const result = await this.append(event);
      if (result.success) {
        appended++;
      } else {
        failed++;
      }
    }

    return {
      success: failed === 0,
      appended,
      failed,
      error: failed > 0 ? `${failed} events failed to append` : undefined
    };
  }

  // ==================== 事件读取 ====================

  /**
   * 通过事件ID读取事件
   *
   * @param {string} eventId - 事件ID
   * @returns {Promise<{success: boolean, event?: StoredEvent, error?: string}>} 读取结果
   */
  async getEvent(eventId: string): Promise<{
    success: boolean;
    event?: StoredEvent;
    error?: string;
  }> {
    try {
      // 先检查缓存
      if (this._cache.has(eventId)) {
        return {
          success: true,
          event: this._cache.get(eventId)
        };
      }

      // 从分区中读取
      const event = await this._readFromPartition(eventId);

      if (!event) {
        return {
          success: false,
          error: `Event not found: ${eventId}`
        };
      }

      // 更新缓存
      this._updateCache(event);

      return {
        success: true,
        event
      };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._config.logger?.error?.('Failed to get event', {
        eventId,
        error: errorMessage
      });

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  /**
   * 通过聚合根ID读取事件流
   *
   * @param {string} aggregateId - 聚合根ID
   * @param {object} options - 查询选项
   * @returns {Promise<{success: boolean, events?: StoredEvent[], error?: string}>} 读取结果
   */
  async getEventsByAggregate(
    aggregateId: string,
    options: {
      fromVersion?: number;
      toVersion?: number;
      limit?: number;
    } = {}
  ): Promise<{
    success: boolean;
    events?: StoredEvent[];
    error?: string;
  }> {
    try {
      const events: StoredEvent[] = [];

      // 遍历所有分区
      for (const partition of this._partitions.values()) {
        const partitionEvents = await this._readPartitionEvents(partition.partitionId);

        for (const event of partitionEvents) {
          if (event.aggregateId === aggregateId) {
            // 版本范围过滤
            if (options.fromVersion !== undefined && event.version < options.fromVersion) {
              continue;
            }
            if (options.toVersion !== undefined && event.version > options.toVersion) {
              continue;
            }

            events.push(event);

            // 限制数量
            if (options.limit && events.length >= options.limit) {
              break;
            }
          }
        }

        if (options.limit && events.length >= options.limit) {
          break;
        }
      }

      // 按版本号排序
      events.sort((a, b) => a.version - b.version);

      return {
        success: true,
        events
      };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._config.logger?.error?.('Failed to get events by aggregate', {
        aggregateId,
        error: errorMessage
      });

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  /**
   * 通过事件类型读取事件
   *
   * @param {string} eventType - 事件类型
   * @param {object} options - 查询选项
   * @returns {Promise<{success: boolean, events?: StoredEvent[], error?: string}>} 读取结果
   */
  async getEventsByType(
    eventType: string,
    options: {
      fromTimestamp?: Date;
      toTimestamp?: Date;
      limit?: number;
    } = {}
  ): Promise<{
    success: boolean;
    events?: StoredEvent[];
    error?: string;
  }> {
    try {
      const events: StoredEvent[] = [];

      // 遍历所有分区
      for (const partition of this._partitions.values()) {
        const partitionEvents = await this._readPartitionEvents(partition.partitionId);

        for (const event of partitionEvents) {
          if (event.eventType === eventType) {
            // 时间范围过滤
            if (options.fromTimestamp && event.timestamp < options.fromTimestamp) {
              continue;
            }
            if (options.toTimestamp && event.timestamp > options.toTimestamp) {
              continue;
            }

            events.push(event);

            // 限制数量
            if (options.limit && events.length >= options.limit) {
              break;
            }
          }
        }

        if (options.limit && events.length >= options.limit) {
          break;
        }
      }

      // 按时间戳排序
      events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

      return {
        success: true,
        events
      };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._config.logger?.error?.('Failed to get events by type', {
        eventType,
        error: errorMessage
      });

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  // ==================== 索引管理 ====================

  /**
   * 重建索引
   *
   * @returns {Promise<{success: boolean, error?: string}>} 重建结果
   */
  async rebuildIndex(): Promise<{ success: boolean; error?: string }> {
    try {
      // 清空现有索引
      this._index = {
        byType: new Map(),
        byAggregate: new Map(),
        byTime: new Map(),
        byVersion: new Map()
      };

      // 重新构建索引
      for (const partition of this._partitions.values()) {
        const events = await this._readPartitionEvents(partition.partitionId);

        for (const event of events) {
          this._updateIndex(event);
        }
      }

      void this._config.logger?.info?.('Index rebuilt', {
        partitionCount: this._partitions.size
      });

      return { success: true };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._config.logger?.error?.('Failed to rebuild index', {
        error: errorMessage
      });

      return { success: false, error: errorMessage };
    }
  }

  // ==================== 分区管理 ====================

  /**
   * 获取所有分区信息
   *
   * @returns {EventPartition[]} 分区列表
   */
  getPartitions(): EventPartition[] {
    return Array.from(this._partitions.values());
  }

  /**
   * 创建新分区
   *
   * @returns {Promise<EventPartition>} 新创建的分区
   * @private
   */
  async _createPartition(): Promise<EventPartition> {
    const partitionId = `partition_${Date.now()}_${this._partitions.size}`;
    const partitionPath = join(this._config.storagePath, partitionId);

    // 创建分区目录
    mkdirSync(partitionPath, { recursive: true });

    const partition: EventPartition = {
      partitionId,
      partitionPath,
      eventCount: 0,
      size: 0,
      createdAt: new Date(),
      lastUpdated: new Date()
    };

    this._partitions.set(partitionId, partition);
    this._currentPartition = partition;

    void this._config.logger?.info?.('Partition created', {
      partitionId,
      partitionPath
    });

    return partition;
  }

  // ==================== 统计信息 ====================

  /**
   * 获取存储统计信息
   *
   * @returns {Promise<{totalEvents: number, totalSize: number, partitionCount: number, indexSize: number}>} 统计信息
   */
  async getStats(): Promise<{
    totalEvents: number;
    totalSize: number;
    partitionCount: number;
    indexSize: number;
  }> {
    let totalEvents = 0;
    let totalSize = 0;

    for (const partition of this._partitions.values()) {
      totalEvents += partition.eventCount;
      totalSize += partition.size;
    }

    const indexSize = this._index.byType.size +
                     this._index.byAggregate.size +
                     this._index.byTime.size +
                     this._index.byVersion.size;

    return {
      totalEvents,
      totalSize,
      partitionCount: this._partitions.size,
      indexSize
    };
  }

  // ==================== 私有方法 ====================

  /**
   * 验证事件数据
   *
   * @param {StoredEvent} event - 要验证的事件
   * @returns {{valid: boolean, errors: string[]}} 验证结果
   * @private
   */
  _validateEvent(event: StoredEvent): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!event.eventId || typeof event.eventId !== 'string') {
      errors.push('Invalid or missing eventId');
    }

    if (!event.eventType || typeof event.eventType !== 'string') {
      errors.push('Invalid or missing eventType');
    }

    if (!event.aggregateId || typeof event.aggregateId !== 'string') {
      errors.push('Invalid or missing aggregateId');
    }

    if (typeof event.version !== 'number' || event.version < 0) {
      errors.push('Invalid or missing version');
    }

    if (!event.data) {
      errors.push('Missing event data');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * 确保存储目录存在
   *
   * @private
   */
  _ensureStorageDirectory(): void {
    if (!existsSync(this._config.storagePath)) {
      mkdirSync(this._config.storagePath, { recursive: true });
      void this._config.logger?.info?.('Storage directory created', {
        path: this._config.storagePath
      });
    }
  }

  /**
   * 加载现有分区
   *
   * @private
   */
  _loadPartitions(): void {
    try {
      const entries = readdirSync(this._config.storagePath, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          const partitionId = entry.name;
          const partitionPath = join(this._config.storagePath, partitionId);

          try {
            const stats = statSync(partitionPath);
            const events = readdirSync(partitionPath).filter(f => f.endsWith('.json'));

            const partition: EventPartition = {
              partitionId,
              partitionPath,
              eventCount: events.length,
              size: 0, // TODO: 计算实际大小
              createdAt: stats.birthtime,
              lastUpdated: stats.mtime
            };

            this._partitions.set(partitionId, partition);
          } catch (error) {
            void this._config.logger?.warn?.('Failed to load partition', {
              partitionId,
              error: error?.message
            });
          }
        }
      }

      // 设置当前分区为最新分区
      if (this._partitions.size > 0) {
        const sortedPartitions = Array.from(this._partitions.values())
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        this._currentPartition = sortedPartitions[0];
      }

      void this._config.logger?.info?.('Partitions loaded', {
        count: this._partitions.size
      });
    } catch (error) {
      void this._config.logger?.warn?.('Failed to load partitions', {
        error: error?.message
      });
    }
  }

  /**
   * 将事件写入分区
   *
   * @param {string} eventId - 事件ID
   * @param {string} serialized - 序列化后的事件数据
   * @returns {Promise<void>}
   * @private
   */
  async _writeToPartition(eventId: string, serialized: string): Promise<void> {
    // 如果没有当前分区或分区已满，创建新分区
    if (!this._currentPartition ||
        this._currentPartition.eventCount >= this._config.partitionSize) {
      await this._createPartition();
    }

    // 写入事件文件
    const eventFilePath = join(this._currentPartition!.partitionPath, `${eventId}.json`);
    writeFileSync(eventFilePath, serialized, 'utf8');

    // 更新分区信息
    this._currentPartition!.eventCount++;
    this._currentPartition!.size += serialized.length;
    this._currentPartition!.lastUpdated = new Date();
  }

  /**
   * 从分区读取事件
   *
   * @param {string} eventId - 事件ID
   * @returns {Promise<StoredEvent|null>} 事件对象或null
   * @private
   */
  async _readFromPartition(eventId: string): Promise<StoredEvent | null> {
    // 在所有分区中查找事件
    for (const partition of this._partitions.values()) {
      const eventFilePath = join(partition.partitionPath, `${eventId}.json`);

      if (existsSync(eventFilePath)) {
        try {
          const data = readFileSync(eventFilePath, 'utf8');
          return this._serializer.deserialize(data);
        } catch (error) {
          void this._config.logger?.warn?.('Failed to read event file', {
            eventId,
            error: error?.message
          });
        }
      }
    }

    return null;
  }

  /**
   * 读取分区中的所有事件
   *
   * @param {string} partitionId - 分区ID
   * @returns {Promise<StoredEvent[]>} 事件列表
   * @private
   */
  async _readPartitionEvents(partitionId: string): Promise<StoredEvent[]> {
    const partition = this._partitions.get(partitionId);
    if (!partition) {
      return [];
    }

    const events: StoredEvent[] = [];
    const entries = readdirSync(partition.partitionPath);

    for (const entry of entries) {
      if (entry.endsWith('.json')) {
        try {
          const eventFilePath = join(partition.partitionPath, entry);
          const data = readFileSync(eventFilePath, 'utf8');
          const event = this._serializer.deserialize(data);
          events.push(event);
        } catch (error) {
          void this._config.logger?.warn?.('Failed to read event in partition', {
            partitionId,
            entry,
            error: error?.message
          });
        }
      }
    }

    return events;
  }

  /**
   * 更新事件索引
   *
   * @param {StoredEvent} event - 事件对象
   * @private
   */
  _updateIndex(event: StoredEvent): void {
    // 按类型索引
    if (!this._index.byType.has(event.eventType)) {
      this._index.byType.set(event.eventType, new Set());
    }
    this._index.byType.get(event.eventType)!.add(event.eventId);

    // 按聚合根索引
    if (!this._index.byAggregate.has(event.aggregateId)) {
      this._index.byAggregate.set(event.aggregateId, new Set());
    }
    this._index.byAggregate.get(event.aggregateId)!.add(event.eventId);

    // 按时间索引（按日期）
    const dateKey = event.timestamp.toISOString().split('T')[0];
    if (!this._index.byTime.has(dateKey)) {
      this._index.byTime.set(dateKey, new Set());
    }
    this._index.byTime.get(dateKey)!.add(event.eventId);

    // 按版本索引
    const versionKey = `${event.aggregateId}_v${event.version}`;
    if (!this._index.byVersion.has(versionKey)) {
      this._index.byVersion.set(versionKey, new Set());
    }
    this._index.byVersion.get(versionKey)!.add(event.eventId);
  }

  /**
   * 更新缓存
   *
   * @param {StoredEvent} event - 事件对象
   * @private
   */
  _updateCache(event: StoredEvent): void {
    // 如果缓存已满，移除最旧的条目
    if (this._cache.size >= this._cacheSize) {
      const firstKey = this._cache.keys().next().value;
      this._cache.delete(firstKey);
    }

    this._cache.set(event.eventId, event);
  }

  /**
   * 更新当前分区
   *
   * @returns {Promise<void>}
   * @private
   */
  async _updateCurrentPartition(): Promise<void> {
    if (this._currentPartition &&
        this._currentPartition.eventCount >= this._config.partitionSize) {
      await this._createPartition();
    }
  }
}
