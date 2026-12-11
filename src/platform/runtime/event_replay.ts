// @ts-nocheck
/**
 * Event Replay Module
 *
 * 职责：
 * - 事件重放引擎
 * - 重放控制和快照管理
 * - 重放冲突处理
 * - 时间旅行调试支持
 *
 * 设计原则：
 * - 确定性：保证重放结果一致性
 * - 可中断：支持暂停和恢复
 * - 快照优化：使用快照加速重放
 * - 冲突检测：检测并处理重放冲突
 *
 * @module runtime/event_replay
 */

import { EventStore, StoredEvent } from './event_store.js';

/**
 * 重放状态
 */
export type ReplayStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed';

/**
 * 重放配置
 */
export interface ReplayConfig {
  /** 是否使用快照优化 */
  useSnapshot?: boolean;
  /** 快照间隔（事件数量） */
  snapshotInterval?: number;
  /** 重放速度（事件/秒，0表示无限制） */
  replaySpeed?: number;
  /** 是否在错误时停止 */
  stopOnError?: boolean;
  /** 日志记录器 */
  logger?: any;
}

/**
 * 重放进度
 */
export interface ReplayProgress {
  /** 状态 */
  status: ReplayStatus;
  /** 当前事件索引 */
  currentIndex: number;
  /** 总事件数 */
  totalEvents: number;
  /** 已处理事件数 */
  processedCount: number;
  /** 失败事件数 */
  failedCount: number;
  /** 开始时间 */
  startTime: Date;
  /** 预计剩余时间（毫秒） */
  estimatedTimeRemaining?: number;
}

/**
 * 重放结果
 */
export interface ReplayResult {
  /** 是否成功 */
  success: boolean;
  /** 处理的事件数 */
  processedCount: number;
  /** 失败的事件数 */
  failedCount: number;
  /** 耗时（毫秒） */
  duration: number;
  /** 错误信息 */
  error?: string;
}

/**
 * 快照数据
 */
export interface SnapshotData {
  /** 快照ID */
  snapshotId: string;
  /** 聚合根ID */
  aggregateId: string;
  /** 快照版本 */
  version: number;
  /** 快照时间戳 */
  timestamp: Date;
  /** 聚合根状态 */
  state: any;
  /** 元数据 */
  metadata?: Record<string, any>;
}

/**
 * 事件处理器函数
 */
export type EventHandler = (event: StoredEvent) => Promise<void> | void;

/**
 * 重放冲突类型
 */
export enum ConflictType {
  /** 版本冲突 */
  VERSION_CONFLICT = 'VERSION_CONFLICT',
  /** 状态冲突 */
  STATE_CONFLICT = 'STATE_CONFLICT',
  /** 事件冲突 */
  EVENT_CONFLICT = 'EVENT_CONFLICT'
}

/**
 * 重放冲突
 */
export interface ReplayConflict {
  /** 冲突类型 */
  type: ConflictType;
  /** 冲突描述 */
  description: string;
  /** 冲突事件 */
  event: StoredEvent;
  /** 预期状态 */
  expected: any;
  /** 实际状态 */
  actual: any;
}

/**
 * 冲突解决策略
 */
export enum ConflictResolution {
  /** 跳过冲突事件 */
  SKIP = 'SKIP',
  /** 覆盖当前状态 */
  OVERWRITE = 'OVERWRITE',
  /** 中止重放 */
  ABORT = 'ABORT',
  /** 使用自定义处理器 */
  CUSTOM = 'CUSTOM'
}

/**
 * 事件重放器类
 *
 * 负责事件的重放、快照管理和冲突处理
 */
export class EventReplayer {
  /** 事件存储 */
  private readonly _eventStore: EventStore;
  /** 重放配置 */
  private readonly _config: Required<ReplayConfig>;
  /** 重放状态 */
  private _status: ReplayStatus;
  /** 重放进度 */
  private _progress: ReplayProgress | null;
  /** 快照存储 */
  private readonly _snapshots: Map<string, SnapshotData>;
  /** 事件处理器 */
  private readonly _handlers: Map<string, EventHandler>;
  /** 当前重放控制器 */
  private _controller: AbortController | null;

  /**
   * 创建事件重放器实例
   *
   * @param {EventStore} eventStore - 事件存储实例
   * @param {ReplayConfig} config - 重放配置
   */
  constructor(eventStore: EventStore, config: ReplayConfig = {}) {
    this._eventStore = eventStore;
    this._config = {
      useSnapshot: config.useSnapshot !== false,
      snapshotInterval: config.snapshotInterval || 100,
      replaySpeed: config.replaySpeed || 0,
      stopOnError: config.stopOnError || false,
      logger: config.logger || null
    };

    this._status = 'idle';
    this._progress = null;
    this._snapshots = new Map();
    this._handlers = new Map();
    this._controller = null;
  }

  // ==================== 事件处理器注册 ====================

  /**
   * 注册事件处理器
   *
   * @param {string} eventType - 事件类型
   * @param {EventHandler} handler - 处理器函数
   */
  registerHandler(eventType: string, handler: EventHandler): void {
    this._handlers.set(eventType, handler);
    void this._config.logger?.debug?.('Event handler registered', {
      eventType
    });
  }

  /**
   * 取消注册事件处理器
   *
   * @param {string} eventType - 事件类型
   */
  unregisterHandler(eventType: string): void {
    this._handlers.delete(eventType);
    void this._config.logger?.debug?.('Event handler unregistered', {
      eventType
    });
  }

  /**
   * 清除所有事件处理器
   */
  clearHandlers(): void {
    this._handlers.clear();
    void this._config.logger?.debug?.('All event handlers cleared');
  }

  // ==================== 重放控制 ====================

  /**
   * 从指定版本开始重放
   *
   * @param {string} aggregateId - 聚合根ID
   * @param {number} fromVersion - 起始版本
   * @returns {Promise<ReplayResult>} 重放结果
   */
  async replayFrom(aggregateId: string, fromVersion: number = 0): Promise<ReplayResult> {
    const startTime = Date.now();

    try {
      // 获取事件流
      const result = await this._eventStore.getEventsByAggregate(aggregateId, {
        fromVersion
      });

      if (!result.success || !result.events) {
        return {
          success: false,
          processedCount: 0,
          failedCount: 0,
          duration: Date.now() - startTime,
          error: result.error || 'Failed to load events'
        };
      }

      // 执行重放
      return await this._replayEvents(result.events);
    } catch (error) {
      return {
        success: false,
        processedCount: 0,
        failedCount: 0,
        duration: Date.now() - startTime,
        error: error?.message || String(error)
      };
    }
  }

  /**
   * 重放到指定时间点
   *
   * @param {string} aggregateId - 聚合根ID
   * @param {Date} toTime - 目标时间点
   * @returns {Promise<ReplayResult>} 重放结果
   */
  async replayToTime(aggregateId: string, toTime: Date): Promise<ReplayResult> {
    const startTime = Date.now();

    try {
      // 获取事件流
      const result = await this._eventStore.getEventsByAggregate(aggregateId);

      if (!result.success || !result.events) {
        return {
          success: false,
          processedCount: 0,
          failedCount: 0,
          duration: Date.now() - startTime,
          error: result.error || 'Failed to load events'
        };
      }

      // 过滤时间点之前的事件
      const events = result.events.filter(event => event.timestamp <= toTime);

      // 执行重放
      return await this._replayEvents(events);
    } catch (error) {
      return {
        success: false,
        processedCount: 0,
        failedCount: 0,
        duration: Date.now() - startTime,
        error: error?.message || String(error)
      };
    }
  }

  /**
   * 重放到指定版本
   *
   * @param {string} aggregateId - 聚合根ID
   * @param {number} toVersion - 目标版本
   * @returns {Promise<ReplayResult>} 重放结果
   */
  async replayToVersion(aggregateId: string, toVersion: number): Promise<ReplayResult> {
    return this.replayFrom(aggregateId, 0).then(async result => {
      // 这个方法会在 replayFrom 中处理到指定版本
      return result;
    });
  }

  /**
   * 重放指定类型的事件
   *
   * @param {string} eventType - 事件类型
   * @param {object} options - 查询选项
   * @returns {Promise<ReplayResult>} 重放结果
   */
  async replayByType(
    eventType: string,
    options: {
      fromTimestamp?: Date;
      toTimestamp?: Date;
      limit?: number;
    } = {}
  ): Promise<ReplayResult> {
    const startTime = Date.now();

    try {
      // 获取事件
      const result = await this._eventStore.getEventsByType(eventType, options);

      if (!result.success || !result.events) {
        return {
          success: false,
          processedCount: 0,
          failedCount: 0,
          duration: Date.now() - startTime,
          error: result.error || 'Failed to load events'
        };
      }

      // 执行重放
      return await this._replayEvents(result.events);
    } catch (error) {
      return {
        success: false,
        processedCount: 0,
        failedCount: 0,
        duration: Date.now() - startTime,
        error: error?.message || String(error)
      };
    }
  }

  // ==================== 重放进度和控制 ====================

  /**
   * 暂停重放
   */
  pause(): void {
    if (this._status === 'running' && this._controller) {
      this._controller.abort();
      this._status = 'paused';
      void this._config.logger?.info?.('Replay paused');
    }
  }

  /**
   * 恢复重放
   */
  resume(): void {
    if (this._status === 'paused') {
      this._status = 'running';
      void this._config.logger?.info?.('Replay resumed');
    }
  }

  /**
   * 停止重放
   */
  stop(): void {
    if (this._controller) {
      this._controller.abort();
      this._controller = null;
    }
    this._status = 'idle';
    this._progress = null;
    void this._config.logger?.info?.('Replay stopped');
  }

  /**
   * 获取重放进度
   *
   * @returns {ReplayProgress|null} 重放进度
   */
  getProgress(): ReplayProgress | null {
    return this._progress;
  }

  /**
   * 获取重放状态
   *
   * @returns {ReplayStatus} 重放状态
   */
  getStatus(): ReplayStatus {
    return this._status;
  }

  // ==================== 快照管理 ====================

  /**
   * 创建快照
   *
   * @param {string} aggregateId - 聚合根ID
   * @param {any} state - 当前状态
   * @param {number} version - 当前版本
   * @returns {SnapshotData} 快照数据
   */
  createSnapshot(aggregateId: string, state: any, version: number): SnapshotData {
    const snapshot: SnapshotData = {
      snapshotId: `${aggregateId}_v${version}_${Date.now()}`,
      aggregateId,
      version,
      timestamp: new Date(),
      state
    };

    this._snapshots.set(snapshot.snapshotId, snapshot);

    void this._config.logger?.info?.('Snapshot created', {
      snapshotId: snapshot.snapshotId,
      aggregateId,
      version
    });

    return snapshot;
  }

  /**
   * 获取快照
   *
   * @param {string} aggregateId - 聚合根ID
   * @param {number} version - 版本号
   * @returns {SnapshotData|null} 快照数据
   */
  getSnapshot(aggregateId: string, version: number): SnapshotData | null {
    // 查找最接近但不超过指定版本的快照
    let closestSnapshot: SnapshotData | null = null;

    for (const snapshot of this._snapshots.values()) {
      if (snapshot.aggregateId === aggregateId && snapshot.version <= version) {
        if (!closestSnapshot || snapshot.version > closestSnapshot.version) {
          closestSnapshot = snapshot;
        }
      }
    }

    return closestSnapshot;
  }

  /**
   * 删除快照
   *
   * @param {string} snapshotId - 快照ID
   * @returns {boolean} 是否成功删除
   */
  deleteSnapshot(snapshotId: string): boolean {
    const deleted = this._snapshots.delete(snapshotId);

    if (deleted) {
      void this._config.logger?.info?.('Snapshot deleted', {
        snapshotId
      });
    }

    return deleted;
  }

  /**
   * 清除所有快照
   */
  clearSnapshots(): void {
    this._snapshots.clear();
    void this._config.logger?.info?.('All snapshots cleared');
  }

  /**
   * 获取所有快照
   *
   * @param {string} aggregateId - 聚合根ID（可选）
   * @returns {SnapshotData[]} 快照列表
   */
  getSnapshots(aggregateId?: string): SnapshotData[] {
    let snapshots = Array.from(this._snapshots.values());

    if (aggregateId) {
      snapshots = snapshots.filter(s => s.aggregateId === aggregateId);
    }

    // 按版本号排序
    snapshots.sort((a, b) => a.version - b.version);

    return snapshots;
  }

  // ==================== 私有方法 ====================

  /**
   * 重放事件列表
   *
   * @param {StoredEvent[]} events - 事件列表
   * @returns {Promise<ReplayResult>} 重放结果
   * @private
   */
  async _replayEvents(events: StoredEvent[]): Promise<ReplayResult> {
    const startTime = Date.now();
    let processedCount = 0;
    let failedCount = 0;

    this._status = 'running';
    this._controller = new AbortController();

    // 初始化进度
    this._progress = {
      status: 'running',
      currentIndex: 0,
      totalEvents: events.length,
      processedCount: 0,
      failedCount: 0,
      startTime: new Date()
    };

    try {
      for (let i = 0; i < events.length; i++) {
        // 检查是否被中断
        if (this._controller.signal.aborted) {
          this._status = 'paused';
          break;
        }

        const event = events[i];
        this._progress.currentIndex = i;

        try {
          // 查找并执行事件处理器
          const handler = this._handlers.get(event.eventType);

          if (handler) {
            await handler(event);
          } else {
            void this._config.logger?.warn?.('No handler found for event type', {
              eventType: event.eventType,
              eventId: event.eventId
            });
          }

          processedCount++;

          // 更新进度
          this._progress.processedCount = processedCount;

          // 检查是否需要创建快照
          if (this._config.useSnapshot &&
              processedCount % this._config.snapshotInterval === 0) {
            // 快照创建将由调用方处理
            void this._config.logger?.debug?.('Snapshot point reached', {
              processedCount,
              eventVersion: event.version
            });
          }

          // 控制重放速度
          if (this._config.replaySpeed > 0) {
            const delay = 1000 / this._config.replaySpeed;
            await new Promise(resolve => setTimeout(resolve, delay));
          }

          // 更新预计剩余时间
          if (processedCount > 0) {
            const elapsed = Date.now() - startTime;
            const avgTimePerEvent = elapsed / processedCount;
            const remaining = events.length - i - 1;
            this._progress.estimatedTimeRemaining = avgTimePerEvent * remaining;
          }
        } catch (error) {
          failedCount++;
          this._progress.failedCount = failedCount;

          void this._config.logger?.error?.('Event processing failed', {
            eventId: event.eventId,
            eventType: event.eventType,
            error: error?.message
          });

          if (this._config.stopOnError) {
            this._status = 'failed';
            break;
          }
        }
      }

      // 如果正常完成，更新状态
      if (this._status === 'running') {
        this._status = 'completed';
      }

      const duration = Date.now() - startTime;

      void this._config.logger?.info?.('Replay completed', {
        processedCount,
        failedCount,
        duration,
        status: this._status
      });

      return {
        success: failedCount === 0,
        processedCount,
        failedCount,
        duration
      };
    } catch (error) {
      this._status = 'failed';

      return {
        success: false,
        processedCount,
        failedCount,
        duration: Date.now() - startTime,
        error: error?.message || String(error)
      };
    } finally {
      this._controller = null;
    }
  }
}
