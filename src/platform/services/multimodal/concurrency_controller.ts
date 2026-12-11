// @ts-nocheck
/**
 * 多模态服务并发控制器
 *
 * 职责：
 * - 为每个服务提供独立的并发控制（并发限制为1）
 * - 超过并发限制的请求自动排队等待
 * - FIFO（先进先出）队列管理
 * - 跟踪每个服务的当前请求数和排队情况
 */

/**
 * 服务并发控制器
 */
export class ServiceConcurrencyController {
  constructor() {
    /** @type {Map<string, Array<{task: () => Promise<any>, resolve: (value: any) => void, reject: (error: any) => void}>>} 服务名 -> 等待队列 */
    this.queues = new Map();

    /** @type {Map<string, number>} 服务名 -> 正在处理的数量 */
    this.processing = new Map();

    /** @type {Map<string, number>} 服务名 -> 并发限制（默认为1） */
    this.limits = new Map();

    /** @type {Map<string, number>} 服务名 -> 总处理请求数 */
    this.totalRequests = new Map();

    /** @type {Map<string, number>} 服务名 -> 总排队请求数 */
    this.totalQueued = new Map();
  }

  /**
   * 设置服务的并发限制
   * @param {string} serviceName - 服务名称
   * @param {number} limit - 并发限制（默认为1）
   */
  setLimit(serviceName, limit = 1) {
    this.limits.set(serviceName, limit);
  }

  /**
   * 获取服务的并发限制
   * @param {string} serviceName - 服务名称
   * @returns {number}
   */
  getLimit(serviceName) {
    return this.limits.get(serviceName) || 1;
  }

  /**
   * 获取服务当前正在处理的请求数
   * @param {string} serviceName - 服务名称
   * @returns {number}
   */
  getProcessingCount(serviceName) {
    return this.processing.get(serviceName) || 0;
  }

  /**
   * 获取服务当前队列长度
   * @param {string} serviceName - 服务名称
   * @returns {number}
   */
  getQueueLength(serviceName) {
    const queue = this.queues.get(serviceName);
    return queue ? queue.length : 0;
  }

  /**
   * 获取服务统计信息
   * @param {string} serviceName - 服务名称
   * @returns {{processing: number, queued: number, limit: number, totalRequests: number, totalQueued: number}}
   */
  getStats(serviceName) {
    return {
      processing: this.getProcessingCount(serviceName),
      queued: this.getQueueLength(serviceName),
      limit: this.getLimit(serviceName),
      totalRequests: this.totalRequests.get(serviceName) || 0,
      totalQueued: this.totalQueued.get(serviceName) || 0
    };
  }

  /**
   * 获取所有服务的统计信息
   * @returns {Map<string, {processing: number, queued: number, limit: number, totalRequests: number, totalQueued: number}>}
   */
  getAllStats() {
    const stats = new Map();
    for (const serviceName of this.queues.keys()) {
      stats.set(serviceName, this.getStats(serviceName));
    }
    return stats;
  }

  /**
   * 执行任务（带并发控制）
   * @param {string} serviceName - 服务名称
   * @param {() => Promise<any>} task - 要执行的任务函数
   * @returns {Promise<any>}
   */
  async execute(serviceName, task) {
    // 确保队列存在
    if (!this.queues.has(serviceName)) {
      this.queues.set(serviceName, []);
      this.processing.set(serviceName, 0);
      this.totalRequests.set(serviceName, 0);
      this.totalQueued.set(serviceName, 0);
    }

    const limit = this.getLimit(serviceName);
    const currentProcessing = this.getProcessingCount(serviceName);

    // 如果未达到并发限制，直接执行
    if (currentProcessing < limit) {
      return await this._executeDirect(serviceName, task);
    }

    // 否则加入队列等待
    return await this._enqueue(serviceName, task);
  }

  /**
   * 直接执行任务
   * @private
   * @param {string} serviceName - 服务名称
   * @param {() => Promise<any>} task - 要执行的任务函数
   * @returns {Promise<any>}
   */
  async _executeDirect(serviceName, task) {
    // 增加处理计数
    const currentCount = this.getProcessingCount(serviceName);
    this.processing.set(serviceName, currentCount + 1);
    this.totalRequests.set(serviceName, (this.totalRequests.get(serviceName) || 0) + 1);

    try {
      // 执行任务
      const result = await task();
      return result;
    } finally {
      // 减少处理计数
      const newCount = this.getProcessingCount(serviceName);
      this.processing.set(serviceName, Math.max(0, newCount - 1));

      // 处理队列中的下一个任务
      this._processNext(serviceName);
    }
  }

  /**
   * 将任务加入队列
   * @private
   * @param {string} serviceName - 服务名称
   * @param {() => Promise<any>} task - 要执行的任务函数
   * @returns {Promise<any>}
   */
  async _enqueue(serviceName, task) {
    const queue = this.queues.get(serviceName);

    return new Promise((resolve, reject) => {
      // 将任务加入队列
      queue.push({
        task,
        resolve,
        reject
      });

      // 更新排队统计
      this.totalQueued.set(serviceName, (this.totalQueued.get(serviceName) || 0) + 1);
    });
  }

  /**
   * 处理队列中的下一个任务
   * @private
   * @param {string} serviceName - 服务名称
   */
  async _processNext(serviceName) {
    const queue = this.queues.get(serviceName);
    if (!queue || queue.length === 0) {
      return;
    }

    // 取出第一个任务
    const { task, resolve, reject } = queue.shift();

    // 执行任务并处理结果
    try {
      const result = await this._executeDirect(serviceName, task);
      resolve(result);
    } catch (error) {
      reject(error);
    }
  }

  /**
   * 清空指定服务的队列
   * @param {string} serviceName - 服务名称
   * @returns {number} 清空的队列长度
   */
  clearQueue(serviceName) {
    const queue = this.queues.get(serviceName);
    if (!queue) {
      return 0;
    }

    const length = queue.length;
    queue.length = 0;
    return length;
  }

  /**
   * 清空所有服务的队列
   * @returns {Map<string, number>} 每个服务清空的队列长度
   */
  clearAllQueues() {
    const cleared = new Map();
    for (const [serviceName] of this.queues) {
      cleared.set(serviceName, this.clearQueue(serviceName));
    }
    return cleared;
  }

  /**
   * 重置指定服务的统计信息
   * @param {string} serviceName - 服务名称
   */
  resetStats(serviceName) {
    this.totalRequests.delete(serviceName);
    this.totalQueued.delete(serviceName);
  }

  /**
   * 重置所有统计信息
   */
  resetAllStats() {
    this.totalRequests.clear();
    this.totalQueued.clear();
  }
}

/**
 * 创建全局并发控制器实例
 */
export const globalConcurrencyController = new ServiceConcurrencyController();
