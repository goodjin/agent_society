// @ts-nocheck
/* global setInterval, clearInterval */
import { isTerminalTaskStatus } from './task_state_manager.js';

export const TASK_RECOVERY_DECISIONS = Object.freeze({
  AUTO_START: 'auto_start',
  RESUME_WAITING: 'resume_waiting',
  KEEP_PAUSED: 'keep_paused',
  RESUME_FROM_CHECKPOINT: 'resume_from_checkpoint',
  NEEDS_RECOVERY_DECISION: 'needs_recovery_decision',
  OWNER_UNAVAILABLE: 'owner_unavailable',
  TERMINAL_IGNORED: 'terminal_ignored',
});

const NOTIFIABLE_DECISIONS = new Set([
  TASK_RECOVERY_DECISIONS.AUTO_START,
  TASK_RECOVERY_DECISIONS.RESUME_WAITING,
  TASK_RECOVERY_DECISIONS.RESUME_FROM_CHECKPOINT,
]);

function safeCheckpointSummary(checkpoint) {
  if (!checkpoint || typeof checkpoint !== 'object') {
    return null;
  }

  return {
    checkpointId: checkpoint.checkpointId || checkpoint.id || null,
    canResume: checkpoint.canResume === true,
    createdAt: checkpoint.createdAt || null,
  };
}

/**
 * 任务恢复服务
 *
 * 负责任务的持久化管理和自动恢复：
 * 1. 系统启动时自动加载未完成任务
 * 2. 任务状态变化时及时持久化
 * 3. 通知负责人继续未完成任务
 * 4. 任务完成后的清理
 */

export class TaskRecoveryService {
  /**
   * @param {{runtime: object, logger: object, config: object}} options
   */
  constructor(options) {
    this.runtime = options.runtime;
    this.logger = options.logger;
    this.config = options.config || {};

    // 内部状态
    this._isRunning = false;
    this._checkInterval = null;
    this._notifiedTasks = new Set(); // 已通知的任务ID
  }

  /**
   * 启动任务恢复服务
   * @returns {Promise<void>}
   */
  async start() {
    if (this._isRunning) {
      this.logger?.warn?.('任务恢复服务已在运行');
      return;
    }

    this._isRunning = true;

    // 立即检查一次未完成任务
    await this._checkIncompleteTasks();

    // 定期检查（每5分钟）
    this._checkInterval = setInterval(
      () => {
        void this._checkIncompleteTasks().catch((error) => {
          this.logger?.error?.('定期检查未完成任务失败', { error: error.message });
        });
      },
      5 * 60 * 1000
    );

    this.logger?.info?.('任务恢复服务已启动', {
      checkInterval: '5分钟',
    });
  }

  /**
   * 停止任务恢复服务
   * @returns {Promise<void>}
   */
  stop() {
    if (!this._isRunning) {
      return;
    }

    this._isRunning = false;

    if (this._checkInterval) {
      clearInterval(this._checkInterval);
      this._checkInterval = null;
    }

    this.logger?.info?.('任务恢复服务已停止');
  }

  /**
   * 检查未完成任务并通知负责人
   * @private
   * @returns {Promise<void>}
   */
  async _checkIncompleteTasks() {
    try {
      if (!this.runtime.taskStateManager) {
        return;
      }

      // 获取未完成任务
      const incompleteTasks = this.runtime.taskStateManager.getIncompleteTasks();

      if (incompleteTasks.length === 0) {
        return;
      }

      this.logger?.info?.('发现未完成任务', {
        count: incompleteTasks.length,
      });

      for (const task of incompleteTasks) {
        const evaluation = await this.evaluateTaskRecovery(task);
        this._persistRecoveryMetadata(task, evaluation);

        if (NOTIFIABLE_DECISIONS.has(evaluation.decision)) {
          await this._notifyOwner(evaluation.ownerAgentId, task, evaluation);
        }
      }

      // 记录未完成任务统计
      this._logIncompleteTasksStats(incompleteTasks);
    } catch (error) {
      this.logger?.error?.('检查未完成任务失败', {
        error: error.message,
      });
    }
  }

  /**
   * 按负责人分组任务
   * @private
   * @param {Array} tasks - 任务列表
   * @returns {Object} 按负责人分组的任务
   */
  _groupTasksByOwner(tasks) {
    const grouped = {};

    for (const task of tasks) {
      const ownerId = task.ownerAgentId || task.entryAgentId;
      if (!ownerId) {
        continue;
      }

      if (!grouped[ownerId]) {
        grouped[ownerId] = [];
      }

      grouped[ownerId].push(task);
    }

    return grouped;
  }

  /**
   * 评估任务重启后的恢复决策。
   *
   * @param {Object} task - 任务状态
   * @returns {Promise<Object>} 恢复决策
   */
  async evaluateTaskRecovery(task) {
    const status = task?.status || 'pending';
    const ownerAgentId = task?.ownerAgentId || task?.entryAgentId || null;
    const now = new Date().toISOString();
    const base = {
      taskId: task?.id || null,
      status,
      ownerAgentId,
      recoverable: true,
      autoExecutable: false,
      reason: 'unknown',
      checkpoint: null,
      checkpointId: null,
      lastEvaluatedAt: now,
      blockedReason: null,
    };

    if (isTerminalTaskStatus(status)) {
      return {
        ...base,
        decision: TASK_RECOVERY_DECISIONS.TERMINAL_IGNORED,
        recoverable: false,
        reason: 'terminal_task',
      };
    }

    const owner = await this._resolveOwnerAvailability(ownerAgentId);
    if (!owner.available) {
      return {
        ...base,
        decision: TASK_RECOVERY_DECISIONS.OWNER_UNAVAILABLE,
        recoverable: false,
        reason: owner.reason,
        blockedReason: owner.reason,
      };
    }

    if (status === 'pending') {
      return {
        ...base,
        decision: TASK_RECOVERY_DECISIONS.AUTO_START,
        autoExecutable: true,
        reason: 'pending_safe_to_start',
      };
    }

    if (status === 'waiting') {
      return {
        ...base,
        decision: TASK_RECOVERY_DECISIONS.RESUME_WAITING,
        recoverable: true,
        autoExecutable: false,
        reason: 'waiting_resume_listener',
      };
    }

    if (status === 'paused') {
      return {
        ...base,
        decision: TASK_RECOVERY_DECISIONS.KEEP_PAUSED,
        recoverable: true,
        autoExecutable: false,
        reason: 'paused_by_user',
      };
    }

    if (status === 'running') {
      const checkpoint = safeCheckpointSummary(task?.checkpoint);
      if (checkpoint?.canResume === true) {
        return {
          ...base,
          decision: TASK_RECOVERY_DECISIONS.RESUME_FROM_CHECKPOINT,
          recoverable: true,
          autoExecutable: true,
          reason: 'checkpoint_can_resume',
          checkpoint,
          checkpointId: checkpoint.checkpointId,
        };
      }

      return {
        ...base,
        decision: TASK_RECOVERY_DECISIONS.NEEDS_RECOVERY_DECISION,
        recoverable: true,
        autoExecutable: false,
        reason: 'running_without_checkpoint',
      };
    }

    return {
      ...base,
      decision: TASK_RECOVERY_DECISIONS.NEEDS_RECOVERY_DECISION,
      recoverable: true,
      autoExecutable: false,
      reason: 'unsupported_incomplete_status',
    };
  }

  async _resolveOwnerAvailability(ownerAgentId) {
    if (!ownerAgentId) {
      return { available: false, reason: 'owner_missing' };
    }

    if (this.runtime._agents?.has?.(ownerAgentId)) {
      return { available: true, reason: 'owner_loaded' };
    }

    const view = this.runtime._agentManager?.getAgentLifecycleView?.(ownerAgentId) ?? null;
    if (view && view.recoverable === false) {
      return {
        available: false,
        reason: view.recoveryStatus || 'owner_unrecoverable',
      };
    }

    const loaded = await this.runtime._agentManager?.getAgentOrLoad?.(ownerAgentId);
    if (loaded) {
      return { available: true, reason: view?.loaded ? 'owner_loaded' : 'owner_loaded_from_state' };
    }

    const refreshedView = this.runtime._agentManager?.getAgentLifecycleView?.(ownerAgentId) ?? view;
    return {
      available: false,
      reason: refreshedView?.recoveryStatus || 'owner_unavailable',
    };
  }

  _persistRecoveryMetadata(task, evaluation) {
    if (!task?.id || !this.runtime.taskStateManager?.updateTask) {
      return null;
    }

    const previousMetadata =
      task.metadata && typeof task.metadata === 'object' ? task.metadata : {};
    const recovery = {
      decision: evaluation.decision,
      reason: evaluation.reason,
      recoverable: evaluation.recoverable,
      autoExecutable: evaluation.autoExecutable,
      ownerAgentId: evaluation.ownerAgentId,
      checkpointId: evaluation.checkpointId || null,
      lastEvaluatedAt: evaluation.lastEvaluatedAt,
      lastNotifiedAt: previousMetadata.recovery?.lastNotifiedAt || null,
      notificationId: previousMetadata.recovery?.notificationId || null,
      blockedReason: evaluation.blockedReason || null,
    };

    return this.runtime.taskStateManager.updateTask(task.id, {
      metadata: {
        ...previousMetadata,
        recovery,
      },
    });
  }

  /**
   * 通知负责人有未完成任务
   * @private
   * @param {string} ownerAgentId - 负责人ID
   * @param {Array} tasks - 未完成任务列表
   * @returns {Promise<void>}
   */
  async _notifyOwner(ownerAgentId, task, evaluation) {
    try {
      if (!ownerAgentId || !task?.id) {
        return;
      }

      const notifyKey = [
        task.id,
        evaluation.decision,
        evaluation.checkpointId || 'no-checkpoint',
      ].join(':');
      if (this._notifiedTasks.has(notifyKey)) {
        return;
      }

      // 获取负责人信息
      const agent = this.runtime._agents?.get(ownerAgentId);
      const orgMeta = this.runtime.org?.getAgent(ownerAgentId);

      if (!agent) {
        this.logger?.warn?.('负责人智能体不存在', {
          ownerAgentId,
        });
        return;
      }

      const payload = this._buildNotificationPayload(task, evaluation);

      // 发送通知消息给负责人
      if (this.runtime.bus) {
        const result = await this.runtime.bus.send({
          to: ownerAgentId,
          from: 'system',
          taskId: task.id,
          payload: {
            ...payload,
          },
        });

        this.logger?.info?.('已发送任务恢复通知', {
          ownerAgentId,
          agentName: agent.agentName || orgMeta?.roleName,
          taskId: task.id,
          decision: evaluation.decision,
        });

        // 标记为已通知
        this._notifiedTasks.add(notifyKey);
        this._markTaskNotified(task, evaluation, result?.messageId || null);
      }
    } catch (error) {
      this.logger?.error?.('发送任务恢复通知失败', {
        ownerAgentId,
        error: error.message,
      });
    }
  }

  /**
   * 构建结构化恢复通知。
   * @private
   * @param {Object} task - 任务
   * @param {Object} evaluation - 恢复评估
   * @returns {Object} 通知 payload
   */
  _buildNotificationPayload(task, evaluation) {
    const payload = {
      type: 'task_recovery_notification',
      message_type: 'system',
      taskId: task.id,
      status: task.status || 'pending',
      decision: evaluation.decision,
      recoveryReason: evaluation.reason,
      recoverable: evaluation.recoverable,
      autoExecutable: evaluation.autoExecutable,
    };

    if (evaluation.checkpoint) {
      payload.checkpoint = evaluation.checkpoint;
    }

    return payload;
  }

  _markTaskNotified(task, evaluation, notificationId) {
    if (!task?.id || !this.runtime.taskStateManager?.updateTask) {
      return null;
    }
    const current = this.runtime.taskStateManager.getTask?.(task.id) || task;
    const metadata =
      current.metadata && typeof current.metadata === 'object' ? current.metadata : {};
    const recovery =
      metadata.recovery && typeof metadata.recovery === 'object' ? metadata.recovery : {};

    return this.runtime.taskStateManager.updateTask(task.id, {
      metadata: {
        ...metadata,
        recovery: {
          ...recovery,
          lastNotifiedAt: new Date().toISOString(),
          notificationId,
        },
      },
    });
  }

  /**
   * 记录未完成任务统计信息
   * @private
   * @param {Array} tasks - 未完成任务列表
   */
  _logIncompleteTasksStats(tasks) {
    // 按状态统计
    const byStatus = {};
    for (const task of tasks) {
      const status = task.status || 'unknown';
      byStatus[status] = (byStatus[status] || 0) + 1;
    }

    // 按负责人统计
    const byOwner = {};
    for (const task of tasks) {
      const ownerId = task.ownerAgentId || task.entryAgentId;
      byOwner[ownerId] = (byOwner[ownerId] || 0) + 1;
    }

    this.logger?.info?.('未完成任务统计', {
      total: tasks.length,
      byStatus: byStatus,
      byOwner: byOwner,
    });
  }

  /**
   * 任务状态变化时的回调
   * @param {string} taskId - 任务ID
   * @param {string} newStatus - 新状态
   * @returns {Promise<void>}
   */
  async onTaskStatusChanged(taskId, newStatus) {
    try {
      // 如果任务完成，从通知列表中移除
      if (isTerminalTaskStatus(newStatus)) {
        this._notifiedTasks.clear(); // 清除通知记录
        this.logger?.info?.('任务已结束', {
          taskId,
          status: newStatus,
        });
        return;
      }

      // 如果任务从等待/暂停变为运行中，可能需要重新通知
      if (newStatus === 'running' || newStatus === 'pending') {
        // 立即检查一次
        await this._checkIncompleteTasks();
      }
    } catch (error) {
      this.logger?.error?.('处理任务状态变化失败', {
        taskId,
        newStatus,
        error: error.message,
      });
    }
  }

  /**
   * 获取恢复服务状态
   * @returns {Object} 状态信息
   */
  getStatus() {
    const incompleteTasks = this.runtime.taskStateManager
      ? this.runtime.taskStateManager.getIncompleteTasks()
      : [];
    const tasks = incompleteTasks.map((task) => {
      const metadata = task.metadata?.recovery || {};
      const decision = metadata.decision || this._staticDecisionForStatus(task);
      const defaultAutoExecutable =
        decision === TASK_RECOVERY_DECISIONS.AUTO_START ||
        decision === TASK_RECOVERY_DECISIONS.RESUME_FROM_CHECKPOINT;
      return {
        id: task.id,
        status: task.status,
        decision,
        recoverable: metadata.recoverable ?? decision !== TASK_RECOVERY_DECISIONS.OWNER_UNAVAILABLE,
        autoExecutable: metadata.autoExecutable ?? defaultAutoExecutable,
        reason: metadata.reason || this._staticReasonForDecision(decision),
        ownerAgentId: metadata.ownerAgentId || task.ownerAgentId || task.entryAgentId || null,
        checkpoint:
          task.checkpoint?.canResume === true ? safeCheckpointSummary(task.checkpoint) : null,
        blockedReason: metadata.blockedReason || null,
        lastEvaluatedAt: metadata.lastEvaluatedAt || null,
        lastNotifiedAt: metadata.lastNotifiedAt || null,
      };
    });

    const counts = {
      autoExecutableCount: tasks.filter((task) => task.autoExecutable).length,
      waitingCount: tasks.filter((task) => task.decision === TASK_RECOVERY_DECISIONS.RESUME_WAITING)
        .length,
      pausedCount: tasks.filter((task) => task.decision === TASK_RECOVERY_DECISIONS.KEEP_PAUSED)
        .length,
      blockedCount: tasks.filter(
        (task) => task.decision === TASK_RECOVERY_DECISIONS.OWNER_UNAVAILABLE
      ).length,
      needsDecisionCount: tasks.filter(
        (task) => task.decision === TASK_RECOVERY_DECISIONS.NEEDS_RECOVERY_DECISION
      ).length,
    };

    return {
      isRunning: this._isRunning,
      incompleteTaskCount: incompleteTasks.length,
      notifiedTaskCount: this._notifiedTasks.size,
      ...counts,
      tasks,
    };
  }

  _staticDecisionForStatus(task) {
    if (isTerminalTaskStatus(task?.status)) {
      return TASK_RECOVERY_DECISIONS.TERMINAL_IGNORED;
    }
    if (task?.status === 'pending') {
      return TASK_RECOVERY_DECISIONS.AUTO_START;
    }
    if (task?.status === 'waiting') {
      return TASK_RECOVERY_DECISIONS.RESUME_WAITING;
    }
    if (task?.status === 'paused') {
      return TASK_RECOVERY_DECISIONS.KEEP_PAUSED;
    }
    if (task?.status === 'running' && task?.checkpoint?.canResume === true) {
      return TASK_RECOVERY_DECISIONS.RESUME_FROM_CHECKPOINT;
    }
    return TASK_RECOVERY_DECISIONS.NEEDS_RECOVERY_DECISION;
  }

  _staticReasonForDecision(decision) {
    switch (decision) {
      case TASK_RECOVERY_DECISIONS.AUTO_START:
        return 'pending_safe_to_start';
      case TASK_RECOVERY_DECISIONS.RESUME_WAITING:
        return 'waiting_resume_listener';
      case TASK_RECOVERY_DECISIONS.KEEP_PAUSED:
        return 'paused_by_user';
      case TASK_RECOVERY_DECISIONS.RESUME_FROM_CHECKPOINT:
        return 'checkpoint_can_resume';
      case TASK_RECOVERY_DECISIONS.TERMINAL_IGNORED:
        return 'terminal_task';
      default:
        return 'running_without_checkpoint';
    }
  }
}
