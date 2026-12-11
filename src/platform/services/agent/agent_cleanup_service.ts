// @ts-nocheck
/**
 * 智能体清理服务
 *
 * 新设计理念：
 * - 任务完成 → 立即归档（不等待超时）
 * - 定期清理 → 只清理长期服务型智能体（如有定时任务）
 * - 自动归档 → 监听任务状态变化
 */

export class AgentCleanupService {
  /**
   * @param {{runtime: object, logger: object, config: object}} options
   */
  constructor(options) {
    this.runtime = options.runtime;
    this.logger = options.logger;
    this.config = options.config || {};

    // 归档服务引用
    this.archiveService = null;

    // 内部状态
    this._isRunning = false;
  }

  /**
   * 设置归档服务
   * @param {object} archiveService
   */
  setArchiveService(archiveService) {
    this.archiveService = archiveService;
  }

  /**
   * 启动清理服务
   * @returns {Promise<void>}
   */
  async start() {
    if (this._isRunning) {
      this.logger?.warn?.("智能体清理服务已在运行");
      return;
    }

    this._isRunning = true;

    // 不再监听任务状态变化，智能体完成任务后保持活跃待命
    // 只在用户手动终止或长时间空闲时才清理
    // this._startTaskCompletionWatcher();

    this.logger?.info?.("智能体清理服务启动", {
      mode: "manual_only",
      description: "智能体完成任务后保持活跃，只响应手动终止请求"
    });
  }

  /**
   * 停止清理服务
   * @returns {Promise<void>}
   */
  async stop() {
    if (!this._isRunning) {
      return;
    }

    this._isRunning = false;

    // 停止监听
    if (this._taskWatcherInterval) {
      clearInterval(this._taskWatcherInterval);
      this._taskWatcherInterval = null;
    }

    this.logger?.info?.("智能体清理服务已停止");
  }

  /**
   * 启动任务完成监听器
   * @private
   */
  _startTaskCompletionWatcher() {
    // 每10秒检查一次任务状态
    this._taskWatcherInterval = setInterval(async () => {
      await this._checkTaskCompletion();
    }, 10000);
  }

  /**
   * 检查任务完成并自动归档
   * @private
   * @returns {Promise<void>}
   */
  async _checkTaskCompletion() {
    try {
      if (!this.runtime.taskStateManager) {
        return;
      }

      // 获取所有任务状态
      const taskStates = this.runtime.taskStateManager.getAllTasks();

      for (const state of taskStates) {
        // 检查任务是否已完成
        if (this._isTaskFinished(state.status)) {
          // 从任务状态中获取信息
          if (state.activeAgentId) {
            const agentId = state.activeAgentId;

            // 检查智能体是否仍在内存中
            const agent = this.runtime._agents?.get(agentId);
            if (agent && agentId !== "root" && agentId !== "user") {
              // 立即归档
              await this._archiveCompletedTaskAgent(agentId, state.id, state.status);
            }
          }
        }
      }
    } catch (error) {
      this.logger?.error?.("检查任务完成失败", {
        error: error.message
      });
    }
  }

  /**
   * 判断任务是否已完成
   * @private
   * @param {string} status
   * @returns {boolean}
   */
  _isTaskFinished(status) {
    return ["completed", "failed", "cancelled", "timeout"].includes(status);
  }

  /**
   * 归档已完成任务的智能体
   * @private
   * @param {string} agentId
   * @param {string} taskId
   * @param {string} taskStatus
   * @returns {Promise<void>}
   */
  async _archiveCompletedTaskAgent(agentId, taskId, taskStatus) {
    try {
      // 检查是否有定时任务（长期服务型智能体）
      if (this._isLongTermAgent(agentId)) {
        this.logger?.debug?.("跳过长期服务型智能体", {
          agentId,
          taskId,
          reason: "has_scheduled_tasks"
        });
        return;
      }

      // 执行归档
      if (this.archiveService) {
        const result = await this.archiveService.archiveAgent(agentId);

        if (result.ok) {
          this.logger?.info?.("任务完成，智能体已归档", {
            agentId,
            taskId,
            taskStatus,
            archivedAt: new Date().toISOString()
          });
        } else {
          this.logger?.warn?.("归档失败", {
            agentId,
            taskId,
            error: result.error
          });
        }
      } else {
        this.logger?.warn?.("归档服务未设置，无法归档智能体", { agentId });
      }
    } catch (error) {
      this.logger?.error?.("归档已完成任务的智能体失败", {
        agentId,
        taskId,
        error: error.message
      });
    }
  }

  /**
   * 判断是否为长期服务型智能体
   * @private
   * @param {string} agentId
   * @returns {boolean}
   */
  _isLongTermAgent(agentId) {
    // 检查是否有定时任务绑定
    if (this.runtime.scheduledTaskService) {
      const tasks = this.runtime.scheduledTaskService.listTasks();
      const hasScheduledTasks = tasks.some(t => t.targetAgentId === agentId);
      if (hasScheduledTasks) {
        return true;
      }
    }

    return false;
  }

  /**
   * 手动触发归档（用于立即归档特定智能体）
   * @param {string} agentId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async archiveAgentNow(agentId) {
    try {
      if (!this.archiveService) {
        return { ok: false, error: "archive_service_not_available" };
      }

      const result = await this.archiveService.archiveAgent(agentId);

      if (result.ok) {
        this.logger?.info?.("手动归档智能体", { agentId });
      }

      return result;
    } catch (error) {
      this.logger?.error?.("手动归档失败", {
        agentId,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * 手动触发恢复（用于恢复已归档的智能体）
   * @param {string} agentId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async restoreAgent(agentId) {
    try {
      if (!this.archiveService) {
        return { ok: false, error: "archive_service_not_available" };
      }

      const result = await this.archiveService.restoreAgent(agentId);

      if (result.ok) {
        this.logger?.info?.("手动恢复智能体", { agentId });
      }

      return result;
    } catch (error) {
      this.logger?.error?.("手动恢复失败", {
        agentId,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * 清理空闲智能体（保留用于兼容旧配置）
   * @deprecated 使用立即归档机制代替
   * @returns {Promise<{checkedCount: number, terminatedCount: number, skippedCount: number, details: Array}>}
   */
  async cleanupIdleAgents() {
    // 新设计中，这个方法不再需要
    // 保留用于兼容性，但返回空结果
    return {
      checkedCount: 0,
      terminatedCount: 0,
      skippedCount: 0,
      details: []
    };
  }
}
