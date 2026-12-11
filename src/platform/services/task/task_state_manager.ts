// @ts-nocheck
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const TASK_STATUS_MODEL = Object.freeze({
  pending: {
    terminal: false,
    incomplete: true,
    recoverable: true,
    next: ['running', 'cancelled', 'timeout'],
  },
  running: {
    terminal: false,
    incomplete: true,
    recoverable: true,
    next: ['waiting', 'paused', 'completed', 'failed', 'cancelled', 'timeout'],
  },
  waiting: {
    terminal: false,
    incomplete: true,
    recoverable: true,
    next: ['running', 'cancelled', 'timeout'],
  },
  paused: {
    terminal: false,
    incomplete: true,
    recoverable: true,
    next: ['running', 'cancelled', 'timeout'],
  },
  completed: {
    terminal: true,
    incomplete: false,
    recoverable: false,
    next: [],
  },
  failed: {
    terminal: true,
    incomplete: false,
    recoverable: false,
    next: [],
  },
  cancelled: {
    terminal: true,
    incomplete: false,
    recoverable: false,
    next: [],
  },
  timeout: {
    terminal: true,
    incomplete: false,
    recoverable: false,
    next: [],
  },
});

export const TASK_STATUSES = Object.freeze(Object.keys(TASK_STATUS_MODEL));

export const TASK_INCOMPLETE_STATUSES = Object.freeze(
  TASK_STATUSES.filter((status) => TASK_STATUS_MODEL[status].incomplete)
);

export const TASK_TERMINAL_STATUSES = Object.freeze(
  TASK_STATUSES.filter((status) => TASK_STATUS_MODEL[status].terminal)
);

export const TASK_RECOVERABLE_STATUSES = Object.freeze(
  TASK_STATUSES.filter((status) => TASK_STATUS_MODEL[status].recoverable)
);

export function isKnownTaskStatus(status) {
  return Object.hasOwn(TASK_STATUS_MODEL, status);
}

export function isIncompleteTaskStatus(status) {
  return TASK_STATUS_MODEL[status]?.incomplete === true;
}

export function isTerminalTaskStatus(status) {
  return TASK_STATUS_MODEL[status]?.terminal === true;
}

export function isRecoverableTaskStatus(status) {
  return TASK_STATUS_MODEL[status]?.recoverable === true;
}

/**
 * 任务状态管理器（通用模型 v3）
 * 负责管理任务的状态、进度、检查点等信息。
 * 完全通用的设计，适用于所有类型的任务。
 */
export class TaskStateManager {
  /**
   * @param {string} dataDir - 数据目录
   * @param {object} logger - 日志记录器
   */
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.taskStatesPath = path.join(this.stateDir, 'task_states.json');
    this.logger = logger;
    this._states = new Map();
  }

  /**
   * 初始化状态管理器
   * @returns {Promise<void>}
   */
  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
    await this.load();
  }

  /**
   * 创建任务（通用）
   * @param {string} taskId - 任务ID
   * @param {string} objective - 任务目标
   * @param {string} entryAgentId - 入口智能体ID
   * @param {string} entryAgentRoleId - 入口智能体角色ID
   * @param {Object} options - 可选参数
   * @returns {Object} 任务状态对象
   */
  createTask(taskId, objective, entryAgentId, entryAgentRoleId, options = {}) {
    const now = new Date().toISOString();
    const state = {
      // === 必填字段 ===
      id: taskId,
      objective: objective,
      status: 'pending', // 核心状态：pending | running | waiting | paused | completed | failed | cancelled | timeout
      entryAgentId: entryAgentId,
      entryAgentRoleId: entryAgentRoleId,
      createdAt: now,
      updatedAt: now,
      lastActivityAt: now,

      // === 可选字段 ===
      subStatus: options.subStatus || null, // 子状态（任务类型自定义）
      workspacePath: options.workspacePath || null,
      taskDirName: options.taskDirName || null, // 描述性目录名
      activeAgentId: options.activeAgentId || null,

      // === dataDir 配置（新增） ===
      dataDirId: options.dataDirId || null, // 任务绑定的 dataDir ID
      dataDirPath: options.dataDirPath || null, // 实际路径（快照，确保恢复时能找到）

      // === 任务负责人字段（新增） ===
      ownerAgentId: options.ownerAgentId || entryAgentId, // 负责人智能体ID
      ownerRoleId: options.ownerRoleId || entryAgentRoleId, // 负责人角色ID
      ownerStrategy: options.ownerStrategy || 'auto', // 负责人策略: auto|manual|delegate

      // === 进度（通用） ===
      progress: options.progress || {
        percentage: 0, // 0-100：完成百分比
        currentItem: '待开始', // 当前正在做的事情
        completedItems: 0, // 已完成的项目数
        totalItems: null, // 总项目数（如果可计算）
        estimatedRemainingMs: null, // 预计剩余时间（毫秒）
      },

      // === 检查点 ===
      checkpoint: null,

      // === 元数据（完全自由） ===
      metadata: options.metadata || {},
      pendingMessageCount: options.pendingMessageCount || 0,
    };

    this._states.set(taskId, state);
    void this._persist();

    void this.logger?.info?.('任务已创建', {
      taskId,
      objective,
      entryAgentId,
      taskDirName: state.taskDirName,
      dataDirId: state.dataDirId,
      status: state.status,
    });

    return state;
  }

  /**
   * 更新任务状态（通用）
   * @param {string} taskId - 任务ID
   * @param {Object} updates - 更新的字段
   * @returns {Object|null} 更新后的任务状态，如果任务不存在则返回 null
   */
  updateTask(taskId, updates) {
    const state = this._states.get(taskId);
    if (!state) {
      void this.logger?.warn?.('任务不存在，无法更新', { taskId });
      return null;
    }

    // 记录旧状态，用于比较
    const oldStatus = state.status;

    // 合并更新，保留 updatedAt
    Object.assign(state, updates, {
      updatedAt: new Date().toISOString(),
    });

    // 如果更新了状态或进度，也更新 lastActivityAt
    if (updates.status || updates.progress) {
      state.lastActivityAt = state.updatedAt;
    }

    this._states.set(taskId, state);
    void this._persist();

    void this.logger?.debug?.('任务已更新', {
      taskId,
      updatedFields: Object.keys(updates),
      status: state.status,
    });

    // 触发任务状态变化事件
    void this._emitTaskStatusChange(taskId, oldStatus, state.status, state);

    return state;
  }

  /**
   * 刷新任务的最后活跃时间。
   * 消息处理、LLM 调用和工具执行共用此方法，避免仅更新智能体活动时间而遗漏任务活动。
   * @param {string} taskId - 任务ID
   * @returns {Object|null} 更新后的任务状态，如果任务不存在则返回 null
   */
  touchTask(taskId) {
    return this.updateTask(taskId, {
      lastActivityAt: new Date().toISOString(),
    });
  }

  /**
   * 触发任务状态变化事件
   * @private
   * @param {string} taskId - 任务ID
   * @param {string} oldStatus - 旧状态
   * @param {string} newStatus - 新状态
   * @param {Object} taskState - 完整任务状态
   */
  _emitTaskStatusChange(taskId, oldStatus, newStatus, taskState) {
    // 如果状态发生变化，通知任务恢复服务
    if (oldStatus !== newStatus && this._statusChangeCallback) {
      try {
        void this._statusChangeCallback(taskId, newStatus, taskState);
      } catch (err) {
        void this.logger?.warn?.('任务状态变化回调失败', {
          taskId,
          oldStatus,
          newStatus,
          error: err.message,
        });
      }
    }
  }

  /**
   * 设置任务状态变化回调
   * @param {Function} callback - 回调函数 (taskId, newStatus, taskState) => void
   */
  onStatusChange(callback) {
    this._statusChangeCallback = callback;
  }

  /**
   * 更新任务进度（通用）
   * @param {string} taskId - 任务ID
   * @param {Object} progressUpdate - 进度更新
   * @returns {Object|null} 更新后的任务状态
   */
  updateProgress(taskId, progressUpdate) {
    const state = this._states.get(taskId);
    if (!state) {
      void this.logger?.warn?.('任务不存在，无法更新进度', { taskId });
      return null;
    }

    // 合并进度更新
    state.progress = {
      ...state.progress,
      ...progressUpdate,
    };
    state.updatedAt = new Date().toISOString();
    state.lastActivityAt = state.updatedAt;

    this._states.set(taskId, state);
    void this._persist();

    void this.logger?.debug?.('任务进度已更新', {
      taskId,
      percentage: state.progress.percentage,
      currentItem: state.progress.currentItem,
    });

    return state;
  }

  /**
   * 创建/更新检查点（通用）
   * @param {string} taskId - 任务ID
   * @param {Object} checkpointData - 检查点数据
   * @returns {Promise<Object>} 检查点对象
   */
  async setCheckpoint(taskId, checkpointData) {
    const state = this._states.get(taskId);
    if (!state) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const checkpoint = {
      checkpointId: checkpointData.checkpointId || randomUUID(),
      createdAt: new Date().toISOString(),
      ...checkpointData,
    };

    state.checkpoint = checkpoint;
    state.updatedAt = new Date().toISOString();
    state.lastActivityAt = state.updatedAt;

    this._states.set(taskId, state);
    await this._persist();

    void this.logger?.info?.('任务检查点已设置', {
      taskId,
      checkpointId: checkpoint.checkpointId,
      summary: checkpoint.summary,
      canResume: checkpoint.canResume,
    });

    return checkpoint;
  }

  /**
   * 标记任务完成（通用）
   * @param {string} taskId - 任务ID
   * @param {Object} result - 任务结果（可选）
   * @returns {Object|null} 更新后的任务状态
   */
  completeTask(taskId, result = null) {
    const state = this.updateTask(taskId, {
      status: 'completed',
      progress: {
        percentage: 100,
        currentItem: '已完成',
        completedItems: this._states.get(taskId)?.progress?.totalItems || 0,
      },
      checkpoint: null, // 清空检查点
      result: result, // 保存结果
      pendingMessageCount: 0,
    });

    if (state) {
      void this.logger?.info?.('任务已完成', {
        taskId,
        objective: state.objective,
        duration: new Date(state.updatedAt).getTime() - new Date(state.createdAt).getTime(),
      });
    }

    return state;
  }

  /**
   * 标记任务失败（通用）
   * @param {string} taskId - 任务ID
   * @param {Error|string} error - 错误信息
   * @returns {Object|null} 更新后的任务状态
   */
  failTask(taskId, error) {
    const state = this.updateTask(taskId, {
      status: 'failed',
      progress: {
        currentItem: `失败: ${error?.message || String(error)}`,
      },
      error: {
        message: error?.message || String(error),
        stack: error?.stack || null,
        at: new Date().toISOString(),
      },
      pendingMessageCount: 0,
    });

    if (state) {
      void this.logger?.error?.('任务失败', {
        taskId,
        objective: state.objective,
        error: error?.message || String(error),
      });
    }

    return state;
  }

  /**
   * 标记任务为运行中
   * @param {string} taskId - 任务ID
   * @param {Object} options - 可选参数
   * @returns {Object|null} 更新后的任务状态
   */
  startTask(taskId, options = {}) {
    return this.updateTask(taskId, {
      status: 'running',
      ...(options.activeAgentId && { activeAgentId: options.activeAgentId }),
      ...(options.subStatus && { subStatus: options.subStatus }),
    });
  }

  /**
   * 标记任务为等待状态
   * @param {string} taskId - 任务ID
   * @param {string} reason - 等待原因
   * @returns {Object|null} 更新后的任务状态
   */
  waitTask(taskId, reason = '等待资源') {
    return this.updateTask(taskId, {
      status: 'waiting',
      progress: {
        currentItem: reason,
      },
    });
  }

  /**
   * 标记任务为暂停状态
   * @param {string} taskId - 任务ID
   * @param {string} reason - 暂停原因
   * @returns {Object|null} 更新后的任务状态
   */
  pauseTask(taskId, reason = '用户暂停') {
    return this.updateTask(taskId, {
      status: 'paused',
      progress: {
        currentItem: reason,
      },
    });
  }

  /**
   * 取消任务
   * @param {string} taskId - 任务ID
   * @param {string} reason - 取消原因
   * @returns {Object|null} 更新后的任务状态
   */
  cancelTask(taskId, reason = '用户取消') {
    const state = this.updateTask(taskId, {
      status: 'cancelled',
      progress: {
        currentItem: `已取消: ${reason}`,
      },
      checkpoint: null,
      pendingMessageCount: 0,
    });

    if (state) {
      void this.logger?.info?.('任务已取消', {
        taskId,
        objective: state.objective,
        reason,
      });
    }

    return state;
  }

  /**
   * 获取任务状态
   * @param {string} taskId - 任务ID
   * @returns {Object|undefined} 任务状态对象
   */
  getTask(taskId) {
    return this._states.get(taskId);
  }

  /**
   * 获取所有任务
   * @returns {Array<Object>} 任务列表
   */
  getAllTasks() {
    return Array.from(this._states.values());
  }

  /**
   * 获取未完成任务（通用）
   * @returns {Array<Object>} 未完成任务列表
   */
  getIncompleteTasks() {
    return Array.from(this._states.values()).filter((state) =>
      isIncompleteTaskStatus(state.status)
    );
  }

  /**
   * 获取可恢复任务（通用）⭐
   * @returns {Array<Object>} 可恢复任务列表
   */
  getResumableTasks() {
    return Array.from(this._states.values()).filter(
      (state) => state.checkpoint?.canResume === true
    );
  }

  /**
   * 删除任务
   * @param {string} taskId - 任务ID
   * @returns {boolean} 是否删除成功
   */
  deleteTask(taskId) {
    const deleted = this._states.delete(taskId);
    if (deleted) {
      void this._persist();
      void this.logger?.info?.('任务已删除', { taskId });
    }
    return deleted;
  }

  /**
   * 清空所有任务（慎用）
   * @returns {number} 清空的任务数量
   */
  clearAll() {
    const count = this._states.size;
    this._states.clear();
    void this._persist();
    void this.logger?.warn?.('所有任务状态已清空', { count });
    return count;
  }

  /**
   * 持久化任务状态（带防抖）
   * @private
   * @returns {Promise<void>}
   */
  async _persist() {
    try {
      const data = {
        version: 3, // 通用版本 v3
        updatedAt: new Date().toISOString(),
        tasks: Object.fromEntries(this._states),
      };

      await writeFile(this.taskStatesPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      void this.logger?.error?.('持久化任务状态失败', { error: err.message });
    }
  }

  /**
   * 加载任务状态
   * @returns {Promise<{loaded: number}>}
   */
  async load() {
    try {
      const content = await readFile(this.taskStatesPath, 'utf8');
      const data = JSON.parse(content);

      // 版本兼容性检查
      if (data.version < 3) {
        void this.logger?.warn?.('任务状态版本过旧（v3以下），可能需要迁移', {
          version: data.version,
        });
      }

      for (const [taskId, state] of Object.entries(data.tasks)) {
        this._states.set(taskId, state);
      }

      void this.logger?.info?.('任务状态已加载', {
        count: this._states.size,
        version: data.version,
        updatedAt: data.updatedAt,
      });

      return { loaded: this._states.size };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.('任务状态文件不存在，将创建新的');
        return { loaded: 0 };
      }
      throw err;
    }
  }

  /**
   * 获取统计信息
   * @returns {Object} 统计信息
   */
  getStats() {
    const tasks = Array.from(this._states.values());
    const byStatus = {};
    for (const task of tasks) {
      byStatus[task.status] = (byStatus[task.status] || 0) + 1;
    }

    return {
      totalTasks: tasks.length,
      byStatus: byStatus,
      incompleteTasks: this.getIncompleteTasks().length,
      resumableTasks: this.getResumableTasks().length,
      filePath: this.taskStatesPath,
    };
  }

  // ==================== 任务负责人相关方法 ====================

  /**
   * 获取任务负责人信息
   * @param {string} taskId - 任务ID
   * @returns {Object|null} 负责人信息 {ownerAgentId, ownerRoleId, ownerStrategy}
   */
  getTaskOwner(taskId) {
    const task = this._states.get(taskId);
    if (!task) {
      return null;
    }
    return {
      ownerAgentId: task.ownerAgentId,
      ownerRoleId: task.ownerRoleId,
      ownerStrategy: task.ownerStrategy,
    };
  }

  /**
   * 设置任务负责人
   * @param {string} taskId - 任务ID
   * @param {string} ownerAgentId - 新的负责人智能体ID
   * @param {string} ownerRoleId - 新的负责人角色ID
   * @param {string} ownerStrategy - 负责人策略
   * @returns {Object|null} 更新后的任务状态
   */
  setTaskOwner(taskId, ownerAgentId, ownerRoleId, ownerStrategy = 'auto') {
    return this.updateTask(taskId, {
      ownerAgentId,
      ownerRoleId,
      ownerStrategy,
    });
  }

  /**
   * 检查指定智能体是否是任务负责人
   * @param {string} taskId - 任务ID
   * @param {string} agentId - 智能体ID
   * @returns {boolean}
   */
  isTaskOwner(taskId, agentId) {
    const task = this._states.get(taskId);
    return task?.ownerAgentId === agentId;
  }

  /**
   * 获取智能体作为负责人的所有任务
   * @param {string} agentId - 智能体ID
   * @returns {Array<Object>} 任务列表
   */
  getTasksByOwner(agentId) {
    return Array.from(this._states.values()).filter((task) => task.ownerAgentId === agentId);
  }
}
