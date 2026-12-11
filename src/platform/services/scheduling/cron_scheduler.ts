// @ts-nocheck
/**
 * CronScheduler - Cron调度器封装
 *
 * 基于 node-cron 的调度器封装
 */

import cron from 'node-cron';

export class CronScheduler {
  constructor() {
    this.scheduledTasks = new Map();
  }

  /**
   * 调度任务
   * @param {string} taskId - 任务ID
   * @param {string} cronExpression - cron表达式
   * @param {function} callback - 执行回调
   * @returns {{success: boolean, taskId: string}}
   */
  schedule(taskId, cronExpression, callback) {
    // 验证cron表达式
    if (!cron.validate(cronExpression)) {
      return { success: false, error: 'Invalid cron expression' };
    }

    // 如果任务已存在，先停止
    if (this.scheduledTasks.has(taskId)) {
      this.stop(taskId);
    }

    // 创建调度任务
    const task = cron.schedule(cronExpression, async () => {
      try {
        await callback();
      } catch (err) {
        console.error('定时任务执行失败:', { taskId, error: err.message });
      }
    }, { scheduled: false });

    this.scheduledTasks.set(taskId, task);
    task.start();

    return { success: true, taskId };
  }

  /**
   * 停止任务
   */
  stop(taskId) {
    const task = this.scheduledTasks.get(taskId);
    if (task) {
      task.stop();
      this.scheduledTasks.delete(taskId);
      return { success: true };
    }
    return { success: false, error: 'Task not found' };
  }

  /**
   * 停止所有任务
   */
  stopAll() {
    for (const [taskId, task] of this.scheduledTasks) {
      task.stop();
    }
    this.scheduledTasks.clear();
  }

  /**
   * 获取任务数量
   */
  getTaskCount() {
    return this.scheduledTasks.size;
  }
}
