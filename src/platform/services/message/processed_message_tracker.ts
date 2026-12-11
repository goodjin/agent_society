// @ts-nocheck
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * 已处理消息跟踪器
 * 负责记录已处理的消息ID，防止消息重复处理。
 * 使用内存缓存 + 持久化存储的混合模式。
 */
export class ProcessedMessageTracker {
  /**
   * @param {string} dataDir - 数据目录
   * @param {object} logger - 日志记录器
   */
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.processedPath = path.join(this.stateDir, 'processed_messages.json');
    this.logger = logger;
    this._processedIds = new Set(); // 内存缓存：已处理消息ID
  }

  /**
   * 初始化跟踪器
   * @returns {Promise<void>}
   */
  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
    await this.load();
  }

  /**
   * 加载已处理消息记录
   * @returns {Promise<{loaded: number}>}
   */
  async load() {
    try {
      const content = await readFile(this.processedPath, 'utf8');
      const data = JSON.parse(content);

      // 版本兼容性检查
      if (data.version !== 1) {
        void this.logger?.warn?.("已处理消息版本不匹配", { version: data.version });
      }

      for (const entry of data.processedMessageIds) {
        this._processedIds.add(entry.id);
      }

      void this.logger?.info?.("已处理消息记录已加载", {
        count: this._processedIds.size,
        updatedAt: data.updatedAt
      });

      return { loaded: this._processedIds.size };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.("已处理消息文件不存在，将创建新的");
        return { loaded: 0 };
      }
      throw err;
    }
  }

  /**
   * 检查消息是否已处理
   * @param {string} messageId - 消息ID
   * @returns {boolean}
   */
  isProcessed(messageId) {
    return this._processedIds.has(messageId);
  }

  /**
   * 标记消息为已处理
   * @param {string} messageId - 消息ID
   * @param {string} agentId - 智能体ID（可选，用于日志）
   * @returns {Promise<void>}
   */
  async markAsProcessed(messageId, agentId) {
    // 添加到内存缓存
    this._processedIds.add(messageId);

    // 异步持久化（不阻塞）
    this._persist().catch(err => {
      void this.logger?.error?.("持久化已处理消息失败", { error: err.message });
    });
  }

  /**
   * 批量标记消息为已处理
   * @param {Array<{id: string, agentId?: string}>} messages - 消息列表
   * @returns {Promise<void>}
   */
  async markManyAsProcessed(messages) {
    for (const msg of messages) {
      this._processedIds.add(msg.id);
    }

    await this._persist();
  }

  /**
   * 持久化到文件
   * @private
   * @returns {Promise<void>}
   */
  async _persist() {
    try {
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        processedMessageIds: Array.from(this._processedIds).map(id => ({
          id,
          agentId: null, // 简化：不存储agentId
          processedAt: new Date().toISOString()
        }))
      };

      await writeFile(this.processedPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      void this.logger?.error?.("持久化已处理消息失败", { error: err.message });
      throw err;
    }
  }

  /**
   * 清理旧记录（防止文件无限增长）
   * @param {number} keepCount - 保留最近的记录数量（默认：10000）
   * @returns {Promise<{cleaned: number, beforeCount: number, afterCount: number}>}
   */
  async cleanup(keepCount = 10000) {
    const beforeCount = this._processedIds.size;

    if (beforeCount <= keepCount) {
      return { cleaned: 0, beforeCount, afterCount: beforeCount };
    }

    // 简化处理：直接清空所有记录
    // 实际应用中可以按时间排序，保留最近的记录
    void this.logger?.info?.("清理已处理消息记录", {
      beforeCount,
      keepCount,
      action: "cleared_all"
    });

    this._processedIds.clear();
    await this._persist();

    return {
      cleaned: beforeCount,
      beforeCount,
      afterCount: 0
    };
  }

  /**
   * 获取统计信息
   * @returns {{totalProcessed: number, filePath: string}}
   */
  getStats() {
    return {
      totalProcessed: this._processedIds.size,
      filePath: this.processedPath
    };
  }
}
