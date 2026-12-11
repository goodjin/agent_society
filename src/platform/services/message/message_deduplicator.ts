/**
 * 消息去重器
 * 使用 Bloom Filter + Set 组合实现高效的消息去重
 *
 * 设计原理：
 * - Bloom Filter: 快速检测消息是否可能重复（内存高效）
 * - Set: 精确跟踪最近的唯一消息ID（准确）
 * - 定期清理：防止 Set 无限增长
 */
import { BloomFilter } from "./bloom_filter";
import type { Logger } from "../../../types/global.js";

export interface MessageDeduplicatorOptions {
  logger?: Logger;
  /**
   * 预期的消息数量（用于 Bloom Filter 初始化）
   */
  expectedMessages?: number;
  /**
   * 期望的假阳性率
   */
  falsePositiveRate?: number;
  /**
   * Set 中保留的最大消息ID数量
   */
  maxRecentIds?: number;
}

export class MessageDeduplicator {
  private _filter: BloomFilter;
  private _recentIds: Set<string>;
  private _maxRecentIds: number;
  private _logger: Logger | null;
  private _totalChecked: number = 0;
  private _duplicateDetected: number = 0;

  constructor(options: MessageDeduplicatorOptions = {}) {
    const {
      logger = null,
      expectedMessages = 100000,
      falsePositiveRate = 0.01,
      maxRecentIds = 10000
    } = options;

    this._filter = new BloomFilter(expectedMessages, falsePositiveRate);
    this._recentIds = new Set();
    this._maxRecentIds = maxRecentIds;
    this._logger = logger;
  }

  /**
   * 检查消息是否重复
   * @param messageId 消息ID
   * @returns true 表示重复，false 表示不重复
   */
  isDuplicate(messageId: string): boolean {
    this._totalChecked++;

    // 1. 首先检查 Set（精确且快速）
    if (this._recentIds.has(messageId)) {
      this._duplicateDetected++;
      this._logger?.debug?.("消息重复（Set命中）", { messageId });
      return true;
    }

    // 2. 检查 Bloom Filter
    if (this._filter.contains(messageId)) {
      // Bloom Filter 说"可能存在"，但 Set 中没有
      // 这是假阳性，将消息ID添加到 Set
      this._recentIds.add(messageId);
      this._maybeCleanupRecentIds();
      this._logger?.debug?.("消息重复（Bloom Filter命中，添加到Set）", { messageId });
      return true;
    }

    // 3. 消息不重复，添加到两个数据结构
    this._filter.add(messageId);
    this._recentIds.add(messageId);
    this._maybeCleanupRecentIds();

    return false;
  }

  /**
   * 添加消息ID到去重器（手动标记）
   * @param messageId 消息ID
   */
  add(messageId: string): void {
    this._filter.add(messageId);
    this._recentIds.add(messageId);
    this._maybeCleanupRecentIds();
  }

  /**
   * 定期清理 Set，防止无限增长
   * @private
   */
  private _maybeCleanupRecentIds(): void {
    if (this._recentIds.size > this._maxRecentIds) {
      // 清理一半的元素
      const targetSize = Math.floor(this._maxRecentIds / 2);
      const toRemove = this._recentIds.size - targetSize;

      // 从 Set 中移除最早的元素（Set 不保持顺序，随机移除）
      let removed = 0;
      for (const id of this._recentIds) {
        if (removed >= toRemove) break;
        this._recentIds.delete(id);
        removed++;
      }

      this._logger?.info?.("清理消息去重器", {
        removed,
        remaining: this._recentIds.size
      });
    }
  }

  /**
   * 重置去重器
   */
  reset(): void {
    this._filter.clear();
    this._recentIds.clear();
    this._totalChecked = 0;
    this._duplicateDetected = 0;
    this._logger?.info?.("重置消息去重器");
  }

  /**
   * 获取统计信息
   */
  getStats() {
    const filterStats = this._filter.getStats();
    return {
      totalChecked: this._totalChecked,
      duplicateDetected: this._duplicateDetected,
      duplicateRate: this._totalChecked > 0
        ? this._duplicateDetected / this._totalChecked
        : 0,
      recentIdsCount: this._recentIds.size,
      maxRecentIds: this._maxRecentIds,
      filter: filterStats
    };
  }

  /**
   * 获取最近的消息ID列表（用于调试）
   */
  getRecentIds(limit: number = 100): string[] {
    return Array.from(this._recentIds).slice(0, limit);
  }
}
