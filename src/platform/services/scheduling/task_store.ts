// @ts-nocheck
/**
 * TaskStore - 定时任务持久化存储
 *
 * 负责定时任务的持久化和加载
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export class ScheduledTaskStore {
  constructor(dataPath) {
    this.dataPath = dataPath;
    this.tasksFilePath = path.join(dataPath, 'state', 'scheduled_tasks.json');
  }

  async initialize() {
    // 确保目录存在
    const dir = path.dirname(this.tasksFilePath);
    try {
      await mkdir(dir, { recursive: true });
    } catch (err) {
      // 目录可能已存在，忽略错误
    }
  }

  /**
   * 保存任务到文件
   * @param {Map} tasks
   */
  async saveTasks(tasks) {
    const data = {
      version: 1,
      updatedAt: new Date().toISOString(),
      tasks: Array.from(tasks.entries())
    };

    try {
      await writeFile(this.tasksFilePath, JSON.stringify(data, null, 2), 'utf8');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * 从文件加载任务
   */
  async loadTasks() {
    try {
      const content = await readFile(this.tasksFilePath, 'utf8');
      const data = JSON.parse(content);

      return new Map(data.tasks || []);
    } catch (err) {
      if (err.code === 'ENOENT') {
        // 文件不存在，返回空 Map
        return new Map();
      }
      throw err;
    }
  }
}
