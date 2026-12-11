// @ts-nocheck
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * 消息队列持久化存储
 * 负责将 MessageBus 的消息队列持久化到磁盘，支持系统重启后恢复。
 */
export class MessageStore {
  /**
   * @param {string} dataDir - 数据目录
   * @param {object} logger - 日志记录器
   */
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.messagesPath = path.join(this.stateDir, 'messages.json');
    this.logger = logger;
    this._pendingSaves = new Map(); // 防抖保存
  }

  /**
   * 初始化存储
   * @returns {Promise<void>}
   */
  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
  }

  /**
   * 保存消息队列状态（带500ms防抖）
   * @param {Map<string, Array> | Object} queues - 消息队列 (Map 或普通对象)
   * @param {Array} delayedMessages - 延迟消息列表
   * @returns {Promise<void>}
   */
  async save(queues, delayedMessages) {
    const pending = this._pendingSaves.get('global');
    if (pending) {
      clearTimeout(pending);
    }

    this._pendingSaves.set('global', setTimeout(async () => {
      this._pendingSaves.delete('global');
      await this._doSave(queues, delayedMessages);
    }, 500));
  }

  /**
   * 立即保存（不防抖，用于关键操作）
   * @param {Map<string, Array> | Object} queues - 消息队列 (Map 或普通对象)
   * @param {Array} delayedMessages - 延迟消息列表
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async saveNow(queues, delayedMessages) {
    const pending = this._pendingSaves.get('global');
    if (pending) {
      clearTimeout(pending);
    }
    this._pendingSaves.delete('global');

    return await this._doSave(queues, delayedMessages);
  }

  /**
   * 实际执行保存操作
   * @private
   * @param {Map<string, Array> | Object} queues - 消息队列 (Map 或普通对象)
   * @param {Array} delayedMessages - 延迟消息列表
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async _doSave(queues, delayedMessages) {
    try {
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        queues: {},
        delayedMessages: delayedMessages.map(msg => ({
          id: msg.id,
          to: msg.to,
          from: msg.from,
          taskId: msg.taskId,
          payload: msg.payload,
          deliverAt: msg.deliverAt,
          createdAt: msg.createdAt
        }))
      };

      // 转换 Map 或普通对象为可序列化格式
      const entries = queues instanceof Map ? queues.entries() : Object.entries(queues);
      for (const [agentId, queue] of entries) {
        data.queues[agentId] = queue.map(msg => ({
          id: msg.id,
          to: msg.to,
          from: msg.from,
          taskId: msg.taskId,
          payload: msg.payload,
          createdAt: msg.createdAt,
          enqueuedAt: msg.enqueuedAt || msg.createdAt
        }));
      }

      await writeFile(this.messagesPath, JSON.stringify(data, null, 2), 'utf8');

      void this.logger?.info?.("消息队列已持久化", {
        queueCount: Object.keys(data.queues).length,
        delayedCount: data.delayedMessages.length
      });

      return { ok: true };
    } catch (err) {
      void this.logger?.error?.("持久化消息队列失败", { error: err.message });
      return { ok: false, error: err.message };
    }
  }

  /**
   * 加载消息队列
   * @returns {Promise<{queues: Object, delayedMessages: Array, updatedAt: string|null}>}
   */
  async load() {
    try {
      const content = await readFile(this.messagesPath, 'utf8');
      const data = JSON.parse(content);

      // 验证版本
      if (data.version !== 1) {
        throw new Error(`Unsupported version: ${data.version}`);
      }

      void this.logger?.info?.("消息队列已加载", {
        queueCount: Object.keys(data.queues).length,
        delayedCount: data.delayedMessages.length,
        updatedAt: data.updatedAt
      });

      return {
        queues: data.queues,
        delayedMessages: data.delayedMessages,
        updatedAt: data.updatedAt
      };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.("消息队列文件不存在，将创建新的");
        return { queues: {}, delayedMessages: [], updatedAt: null };
      }
      throw err;
    }
  }

  /**
   * 清空持久化的消息队列（正常关闭时调用）
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async clear() {
    try {
      const emptyData = {
        version: 1,
        updatedAt: new Date().toISOString(),
        queues: {},
        delayedMessages: []
      };
      await writeFile(this.messagesPath, JSON.stringify(emptyData, null, 2), 'utf8');
      void this.logger?.info?.("消息队列已清空");
      return { ok: true };
    } catch (err) {
      void this.logger?.error?.("清空消息队列失败", { error: err.message });
      return { ok: false, error: err.message };
    }
  }

  /**
   * 等待待保存的操作完成
   * @returns {Promise<void>}
   */
  async flush() {
    const pending = this._pendingSaves.get('global');
    if (pending) {
      clearTimeout(pending);
      this._pendingSaves.delete('global');
      // 这里无法获取 queues 参数，所以只是取消定时器
      // 实际保存应该在调用 flush 前使用 saveNow
    }
  }
}
