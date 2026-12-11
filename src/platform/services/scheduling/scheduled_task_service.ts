// @ts-nocheck
/**
 * 定时任务系统实现
 *
 * 本文件包含定时任务的核心实现
 * 完整实现请参考设计文档：docs/scheduled_task_system_design.md
 */

import { ScheduledTaskStore } from './task_store.js';
import { CronScheduler } from './cron_scheduler.js';

/**
 * ScheduledTaskService - 定时任务服务
 *
 * 负责管理和执行定时任务
 */
export class ScheduledTaskService {
  /**
   * @param {{logger?: object, dataDir?: string}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.dataDir = options.dataDir || './agent-society-data';
    this.store = new ScheduledTaskStore(this.dataDir);
    this.scheduler = new CronScheduler();
    this.tasks = new Map();
    // 延迟任务队列（内存中，不持久化）
    this.delayedTasks = new Map();
    this.initialized = false;
  }

  /**
   * 初始化服务
   */
  async initialize() {
    if (this.initialized) {
      return;
    }

    await this.store.initialize();

    // 加载已保存的任务
    this.tasks = await this.store.loadTasks();

    // 重新调度所有已启用的任务
    let rescheduledCount = 0;
    let failedCount = 0;

    for (const [taskId, task] of this.tasks) {
      if (task.enabled) {
        try {
          await this._rescheduleTask(taskId, task);
          rescheduledCount++;
        } catch (err) {
          failedCount++;
          void this.log?.error?.("重新调度定时任务失败", {
            taskId,
            error: err.message
          });
        }
      }
    }

    this.initialized = true;

    void this.log?.info?.("定时任务服务已初始化", {
      taskCount: this.tasks.size,
      rescheduledCount,
      failedCount
    });
  }

  /**
   * 设置消息总线
   * @param {object} messageBus
   */
  setMessageBus(messageBus) {
    this.messageBus = messageBus;
  }

  /**
   * 创建任务执行回调
   * @private
   * @param {{id: string, message: object, targetAgentId: string}} task
   * @returns {function}
   */
  _createTaskCallback(task) {
    const { id, message, targetAgentId } = task;

    return async () => {
      void this.log?.info?.("执行定时任务", { taskId: id, targetAgentId });

      // 发送消息到目标智能体
      if (this.messageBus) {
        try {
          this.messageBus.send({
            to: targetAgentId,
            from: 'system',
            payload: {
              type: 'scheduled_task',
              taskId: id,
              ...message
            }
          });
        } catch (err) {
          void this.log?.error?.("定时任务发送消息失败", { taskId: id, error: err.message });
        }
      }
    };
  }

  /**
   * 重新调度任务（用于初始化时恢复）
   * @private
   * @param {string} taskId
   * @param {{cronExpression: string, message: object, targetAgentId: string}} task
   */
  async _rescheduleTask(taskId, task) {
    const callback = this._createTaskCallback(task);
    const result = this.scheduler.schedule(taskId, task.cronExpression, callback);

    if (!result.success) {
      throw new Error(result.error || 'Failed to schedule task');
    }

    void this.log?.info?.("定时任务已重新调度", {
      taskId,
      cronExpression: task.cronExpression
    });
  }

  /**
   * 添加定时任务
   * @param {{id: string, cronExpression: string, message: object, targetAgentId: string}} task
   */
  async addTask(task) {
    if (!this.initialized) {
      await this.initialize();
    }

    const { id, cronExpression } = task;

    // 创建调度回调
    const callback = this._createTaskCallback(task);

    // 调度任务
    const result = this.scheduler.schedule(id, cronExpression, callback);

    if (result.success) {
      this.tasks.set(id, { ...task, enabled: true });
      await this.store.saveTasks(this.tasks);
      void this.log?.info?.("定时任务已添加", { taskId: id, cronExpression });
    }

    return result;
  }

  /**
   * 启用/禁用任务
   * @param {string} taskId
   * @param {boolean} enabled
   */
  async toggleTask(taskId, enabled) {
    const task = this.tasks.get(taskId);

    if (!task) {
      return { success: false, error: 'Task not found' };
    }

    if (enabled) {
      // 重新调度任务
      try {
        await this._rescheduleTask(taskId, task);
        task.enabled = true;
        await this.store.saveTasks(this.tasks);
        void this.log?.info?.("定时任务已启用", { taskId });
        return { success: true, taskId };
      } catch (err) {
        return { success: false, error: err.message };
      }
    } else {
      // 暂停任务（停止调度但保留数据）
      this.scheduler.stop(taskId);
      task.enabled = false;
      await this.store.saveTasks(this.tasks);
      void this.log?.info?.("定时任务已暂停", { taskId });
      return { success: true, taskId };
    }
  }

  /**
   * 获取单个任务详情
   * @param {string} taskId
   */
  getTask(taskId) {
    return this.tasks.get(taskId) || null;
  }

  /**
   * 移除定时任务
   * @param {string} taskId
   */
  async removeTask(taskId) {
    // 停止调度
    this.scheduler.stop(taskId);

    // 从内存中删除
    this.tasks.delete(taskId);

    // 持久化
    await this.store.saveTasks(this.tasks);

    void this.log?.info?.("定时任务已移除", { taskId });
  }

  /**
   * 列出所有任务
   */
  listTasks() {
    return Array.from(this.tasks.values());
  }

  /**
   * =========================
   * 延迟任务功能（新增）
   * =========================
   */

  /**
   * 调度延迟任务（一次性，不持久化）
   * @param {{targetAgentId: string, delayMs: number, executeAt?: string, message: object, autoDelete?: boolean}} task
   * @returns {{success: boolean, scheduleId: string, executeAt: string}}
   */
  scheduleDelayedTask(task) {
    const { targetAgentId, delayMs, executeAt, message, autoDelete = true } = task;

    if (!targetAgentId || !message) {
      return { success: false, error: 'Missing required parameters: targetAgentId and message' };
    }

    if (!delayMs && !executeAt) {
      return { success: false, error: 'Must specify either delayMs or executeAt' };
    }

    // 计算执行时间
    let executeAtTime;
    if (executeAt) {
      executeAtTime = new Date(executeAt);
      if (isNaN(executeAtTime.getTime())) {
        return { success: false, error: 'Invalid executeAt format' };
      }
    } else {
      executeAtTime = new Date(Date.now() + delayMs);
    }

    // 生成调度ID
    const scheduleId = 'delayed-' + targetAgentId + '-' + Date.now();

    // 创建任务对象
    const delayedTask = {
      id: scheduleId,
      targetAgentId,
      message,
      executeAt: executeAtTime.toISOString(),
      autoDelete,
      timerId: null
    };

    // 计算延迟毫秒数
    const delay = executeAtTime.getTime() - Date.now();
    if (delay <= 0) {
      return { success: false, error: 'Execute time must be in the future' };
    }

    // 创建执行回调
    const callback = async () => {
      void this.log?.info?.("执行延迟任务", { scheduleId, targetAgentId });

      // 发送消息到目标智能体
      if (this.messageBus) {
        try {
          this.messageBus.send({
            to: targetAgentId,
            from: 'system',
            payload: {
              type: 'delayed_task',
              scheduleId,
              ...message
            }
          });
        } catch (err) {
          void this.log?.error?.("延迟任务发送消息失败", { scheduleId, error: err.message });
        }
      }

      // 如果设置了自动删除，从队列中移除
      if (autoDelete) {
        this.delayedTasks.delete(scheduleId);
      }
    };

    // 设置定时器
    delayedTask.timerId = setTimeout(callback, delay);
    this.delayedTasks.set(scheduleId, delayedTask);

    void this.log?.info?.("延迟任务已调度", {
      scheduleId,
      targetAgentId,
      executeAt: delayedTask.executeAt,
      delay
    });

    return {
      success: true,
      scheduleId,
      executeAt: delayedTask.executeAt
    };
  }

  /**
   * 取消延迟任务
   * @param {string} scheduleId
   * @returns {{success: boolean, error?: string}}
   */
  cancelDelayedTask(scheduleId) {
    const task = this.delayedTasks.get(scheduleId);

    if (!task) {
      return { success: false, error: 'Delayed task not found' };
    }

    // 清除定时器
    if (task.timerId) {
      clearTimeout(task.timerId);
    }

    // 从队列中删除
    this.delayedTasks.delete(scheduleId);

    void this.log?.info?.("延迟任务已取消", { scheduleId });

    return { success: true };
  }

  /**
   * 获取延迟任务详情
   * @param {string} scheduleId
   */
  getDelayedTask(scheduleId) {
    return this.delayedTasks.get(scheduleId) || null;
  }

  /**
   * 列出所有延迟任务
   */
  listDelayedTasks() {
    return Array.from(this.delayedTasks.values()).map(task => ({
      id: task.id,
      targetAgentId: task.targetAgentId,
      executeAt: task.executeAt,
      autoDelete: task.autoDelete
    }));
  }

  /**
   * 关闭服务
   */
  async close() {
    // 停止所有调度任务
    this.scheduler.stopAll();

    // 清空任务
    this.tasks.clear();

    // 清除所有延迟任务定时器
    for (const [scheduleId, task] of this.delayedTasks) {
      if (task.timerId) {
        clearTimeout(task.timerId);
      }
    }
    this.delayedTasks.clear();

    void this.log?.info?.("定时任务服务已关闭");
  }
}

export const SCHEDULED_TASK_SYSTEM_ENABLED = true;
