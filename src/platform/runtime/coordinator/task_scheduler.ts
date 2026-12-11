/**
 * 任务调度器模块
 *
 * 本模块负责任务队列管理、优先级调度、任务抢占和超时处理。
 *
 * 【设计初衷】
 * 智能体系统需要高效地管理任务队列，确保重要任务优先处理，
 * 并支持任务抢占和超时处理以提高系统响应能力。
 *
 * 【主要功能】
 * 1. 任务队列：管理待处理的任务队列
 * 2. 优先级调度：根据任务优先级进行调度
 * 3. 任务抢占：高优先级任务可以抢占低优先级任务
 * 4. 超时处理：处理超时的任务
 *
 * 【与其他模块的关系】
 * - 与 LoadBalancer 配合选择执行智能体
 * - 使用 Runtime 的日志系统记录事件
 *
 * @module runtime/coordinator/task_scheduler
 */

/**
 * Logger 接口
 */
interface Logger {
  warn?: (message: string, data?: Record<string, unknown>) => void;
  info?: (message: string, data?: Record<string, unknown>) => void;
  error?: (message: string, data?: Record<string, unknown>) => void;
  debug?: (message: string, data?: Record<string, unknown>) => void;
}

/**
 * 任务优先级
 */
export enum TaskPriority {
  /** 低优先级 */
  LOW = 1,
  /** 正常优先级 */
  NORMAL = 5,
  /** 高优先级 */
  HIGH = 10,
  /** 紧急优先级 */
  URGENT = 20
}

/**
 * 任务状态
 */
export enum TaskStatus {
  /** 等待中 */
  PENDING = 'pending',
  /** 运行中 */
  RUNNING = 'running',
  /** 已完成 */
  COMPLETED = 'completed',
  /** 已取消 */
  CANCELLED = 'cancelled',
  /** 超时 */
  TIMEOUT = 'timeout',
  /** 失败 */
  FAILED = 'failed'
}

/**
 * 任务定义
 */
export interface Task {
  /** 任务ID */
  id: string;
  /** 任务类型 */
  type: string;
  /** 任务优先级 */
  priority: TaskPriority;
  /** 任务数据 */
  data: unknown;
  /** 目标智能体ID（可选，由调度器决定） */
  targetAgentId?: string;
  /** 超时时间（毫秒，0表示不超时） */
  timeout: number;
  /** 创建时间 */
  createdAt: number;
  /** 开始时间 */
  startedAt?: number;
  /** 完成时间 */
  completedAt?: number;
  /** 状态 */
  status: TaskStatus;
  /** 结果 */
  result?: unknown;
  /** 错误 */
  error?: Error;
  /** 重试次数 */
  retryCount: number;
  /** 最大重试次数 */
  maxRetries: number;
  /** 是否可抢占 */
  preemptible: boolean;
}

/**
 * 任务调度器配置
 */
export interface TaskSchedulerConfig {
  /** 最大并发任务数 */
  maxConcurrentTasks?: number;
  /** 默认超时时间（毫秒） */
  defaultTimeout?: number;
  /** 任务检查间隔（毫秒） */
  checkInterval?: number;
  /** 是否启用抢占 */
  enablePreemption?: boolean;
}

/**
 * 任务事件监听器
 */
export interface TaskEventListener {
  /** 任务开始时调用 */
  onTaskStart?: (task: Task) => void;
  /** 任务完成时调用 */
  onTaskComplete?: (task: Task) => void;
  /** 任务失败时调用 */
  onTaskFail?: (task: Task) => void;
  /** 任务超时时调用 */
  onTaskTimeout?: (task: Task) => void;
  /** 任务取消时调用 */
  onTaskCancel?: (task: Task) => void;
}

/**
 * 任务调度器类
 */
export class TaskScheduler {
  private runtime: { log?: Logger } | undefined;
  private config: Required<TaskSchedulerConfig>;
  private taskQueue: Task[] = [];
  private runningTasks = new Map<string, Task>();
  private completedTasks = new Map<string, Task>();
  private checkTimer?: NodeJS.Timeout;
  private taskCounter = 0;
  private eventListeners: TaskEventListener[] = [];

  /**
   * 创建任务调度器实例
   *
   * @param {object} runtime - Runtime 实例引用
   * @param {TaskSchedulerConfig} config - 配置选项
   */
  constructor(runtime: { log?: Logger } | undefined, config: TaskSchedulerConfig = {}) {
    this.runtime = runtime;
    this.config = {
      maxConcurrentTasks: config.maxConcurrentTasks ?? 100,
      defaultTimeout: config.defaultTimeout ?? 30000,
      checkInterval: config.checkInterval ?? 1000,
      enablePreemption: config.enablePreemption ?? true
    };
  }

  /**
   * 启动调度器
   */
  start(): void {
    if (this.checkTimer) {
      return;
    }

    this.checkTimer = setInterval(() => {
      void this.checkTasks();
    }, this.config.checkInterval);

    void this.runtime?.log?.info?.('任务调度器已启动', {
      checkInterval: this.config.checkInterval
    });
  }

  /**
   * 停止调度器
   */
  stop(): void {
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = undefined;
    }

    void this.runtime?.log?.info?.('任务调度器已停止');
  }

  /**
   * 添加任务到队列
   *
   * @param {Partial<Task>} taskData - 任务数据
   * @returns {Task} 创建的任务
   */
  addTask(taskData: Partial<Task>): Task {
    const task: Task = {
      id: taskData.id ?? `task_${++this.taskCounter}`,
      type: taskData.type ?? 'default',
      priority: taskData.priority ?? TaskPriority.NORMAL,
      data: taskData.data ?? {},
      targetAgentId: taskData.targetAgentId,
      timeout: taskData.timeout ?? this.config.defaultTimeout,
      createdAt: Date.now(),
      status: TaskStatus.PENDING,
      retryCount: 0,
      maxRetries: taskData.maxRetries ?? 3,
      preemptible: taskData.preemptible ?? true
    };

    this.taskQueue.push(task);
    this.sortTaskQueue();

    void this.runtime?.log?.debug?.('任务已添加到队列', {
      taskId: task.id,
      type: task.type,
      priority: task.priority
    });

    return task;
  }

  /**
   * 获取下一个待处理的任务
   *
   * @returns {Task | null} 下一个任务，无任务返回 null
   */
  getNextTask(): Task | null {
    if (this.taskQueue.length === 0) {
      return null;
    }

    // 检查并发限制
    if (this.runningTasks.size >= this.config.maxConcurrentTasks) {
      return null;
    }

    const task = this.taskQueue.shift()!;
    task.status = TaskStatus.RUNNING;
    task.startedAt = Date.now();

    this.runningTasks.set(task.id, task);

    // 触发事件
    this.notifyTaskStart(task);

    void this.runtime?.log?.debug?.('任务已开始执行', {
      taskId: task.id,
      runningTasks: this.runningTasks.size
    });

    return task;
  }

  /**
   * 完成任务
   *
   * @param {string} taskId - 任务ID
   * @param {unknown} result - 任务结果
   * @returns {boolean} 是否成功完成
   */
  completeTask(taskId: string, result?: unknown): boolean {
    const task = this.runningTasks.get(taskId);
    if (!task) {
      return false;
    }

    task.status = TaskStatus.COMPLETED;
    task.completedAt = Date.now();
    task.result = result;

    this.runningTasks.delete(taskId);
    this.completedTasks.set(taskId, task);

    // 触发事件
    this.notifyTaskComplete(task);

    void this.runtime?.log?.debug?.('任务已完成', {
      taskId,
      duration: task.completedAt - (task.startedAt ?? task.createdAt)
    });

    return true;
  }

  /**
   * 标记任务失败
   *
   * @param {string} taskId - 任务ID
   * @param {Error} error - 错误信息
   * @returns {boolean} 是否成功标记
   */
  failTask(taskId: string, error?: Error): boolean {
    const task = this.runningTasks.get(taskId);
    if (!task) {
      return false;
    }

    // 检查是否可以重试
    if (task.retryCount < task.maxRetries) {
      task.retryCount++;
      task.status = TaskStatus.PENDING;
      task.startedAt = undefined;

      this.runningTasks.delete(taskId);
      this.taskQueue.push(task);
      this.sortTaskQueue();

      void this.runtime?.log?.debug?.('任务将重试', {
        taskId,
        retryCount: task.retryCount,
        maxRetries: task.maxRetries
      });

      return true;
    }

    // 达到最大重试次数，标记为失败
    task.status = TaskStatus.FAILED;
    task.completedAt = Date.now();
    task.error = error;

    this.runningTasks.delete(taskId);
    this.completedTasks.set(taskId, task);

    // 触发事件
    this.notifyTaskFail(task);

    void this.runtime?.log?.debug?.('任务已失败', {
      taskId,
      error: error?.message
    });

    return true;
  }

  /**
   * 取消任务
   *
   * @param {string} taskId - 任务ID
   * @returns {boolean} 是否成功取消
   */
  cancelTask(taskId: string): boolean {
    // 检查队列中的任务
    const queueIndex = this.taskQueue.findIndex(t => t.id === taskId);
    if (queueIndex >= 0) {
      const task = this.taskQueue.splice(queueIndex, 1)[0];
      task.status = TaskStatus.CANCELLED;
      task.completedAt = Date.now();

      this.completedTasks.set(taskId, task);

      // 触发事件
      this.notifyTaskCancel(task);

      void this.runtime?.log?.debug?.('队列中的任务已取消', { taskId });
      return true;
    }

    // 检查运行中的任务
    const runningTask = this.runningTasks.get(taskId);
    if (runningTask && runningTask.preemptible) {
      runningTask.status = TaskStatus.CANCELLED;
      runningTask.completedAt = Date.now();

      this.runningTasks.delete(taskId);
      this.completedTasks.set(taskId, runningTask);

      // 触发事件
      this.notifyTaskCancel(runningTask);

      void this.runtime?.log?.debug?.('运行中的任务已取消', { taskId });
      return true;
    }

    return false;
  }

  /**
   * 抢占任务
   *
   * @param {string} taskId - 要抢占的任务ID
   * @returns {boolean} 是否成功抢占
   */
  preemptTask(taskId: string): boolean {
    const task = this.runningTasks.get(taskId);
    if (!task || !task.preemptible) {
      return false;
    }

    // 将任务重新放回队列
    task.status = TaskStatus.PENDING;
    task.startedAt = undefined;

    this.runningTasks.delete(taskId);
    this.taskQueue.push(task);
    this.sortTaskQueue();

    void this.runtime?.log?.debug?.('任务已被抢占', { taskId });
    return true;
  }

  /**
   * 尝试抢占低优先级任务
   *
   * @param {TaskPriority} minPriority - 最小优先级
   * @returns {string | null} 被抢占的任务ID
   */
  tryPreemptLowPriorityTask(minPriority: TaskPriority): string | null {
    if (!this.config.enablePreemption) {
      return null;
    }

    // 找到优先级最低的可抢占任务
    let lowestTask: Task | null = null;
    let lowestPriority = TaskPriority.URGENT;

    for (const task of this.runningTasks.values()) {
      if (task.preemptible && task.priority < minPriority && task.priority < lowestPriority) {
        lowestTask = task;
        lowestPriority = task.priority;
      }
    }

    if (lowestTask) {
      this.preemptTask(lowestTask.id);
      return lowestTask.id;
    }

    return null;
  }

  /**
   * 获取任务信息
   *
   * @param {string} taskId - 任务ID
   * @returns {Task | null} 任务信息，不存在返回 null
   */
  getTask(taskId: string): Task | null {
    if (this.runningTasks.has(taskId)) {
      return this.runningTasks.get(taskId)!;
    }

    if (this.completedTasks.has(taskId)) {
      return this.completedTasks.get(taskId)!;
    }

    const queuedTask = this.taskQueue.find(t => t.id === taskId);
    return queuedTask ?? null;
  }

  /**
   * 获取队列统计信息
   *
   * @returns {object} 统计信息
   */
  getQueueStats(): {
    pendingTasks: number;
    runningTasks: number;
    completedTasks: number;
    totalTasks: number;
  } {
    return {
      pendingTasks: this.taskQueue.length,
      runningTasks: this.runningTasks.size,
      completedTasks: this.completedTasks.size,
      totalTasks: this.taskQueue.length + this.runningTasks.size + this.completedTasks.size
    };
  }

  /**
   * 添加事件监听器
   *
   * @param {TaskEventListener} listener - 监听器
   */
  addEventListener(listener: TaskEventListener): void {
    this.eventListeners.push(listener);
  }

  /**
   * 移除事件监听器
   *
   * @param {TaskEventListener} listener - 监听器
   */
  removeEventListener(listener: TaskEventListener): void {
    const index = this.eventListeners.indexOf(listener);
    if (index >= 0) {
      this.eventListeners.splice(index, 1);
    }
  }

  /**
   * 排序任务队列（按优先级降序）
   *
   * @private
   */
  private sortTaskQueue(): void {
    this.taskQueue.sort((a, b) => {
      // 优先级高的在前
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }
      // 优先级相同，创建时间早的在前
      return a.createdAt - b.createdAt;
    });
  }

  /**
   * 检查任务状态（超时等）
   *
   * @private
   */
  private checkTasks(): void {
    const now = Date.now();

    // 检查运行中的任务是否超时
    for (const [taskId, task] of this.runningTasks) {
      if (task.timeout > 0) {
        const elapsed = now - (task.startedAt ?? task.createdAt);
        if (elapsed > task.timeout) {
          task.status = TaskStatus.TIMEOUT;
          task.completedAt = now;

          this.runningTasks.delete(taskId);
          this.completedTasks.set(taskId, task);

          // 触发事件
          this.notifyTaskTimeout(task);

          void this.runtime?.log?.warn?.('任务超时', {
            taskId,
            timeout: task.timeout,
            elapsed
          });
        }
      }
    }
  }

  /**
   * 触发任务开始事件
   *
   * @param {Task} task - 任务
   * @private
   */
  private notifyTaskStart(task: Task): void {
    for (const listener of this.eventListeners) {
      try {
        listener.onTaskStart?.(task);
      } catch (error) {
        void this.runtime?.log?.error?.('任务开始事件处理失败', {
          taskId: task.id,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  /**
   * 触发任务完成事件
   *
   * @param {Task} task - 任务
   * @private
   */
  private notifyTaskComplete(task: Task): void {
    for (const listener of this.eventListeners) {
      try {
        listener.onTaskComplete?.(task);
      } catch (error) {
        void this.runtime?.log?.error?.('任务完成事件处理失败', {
          taskId: task.id,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  /**
   * 触发任务失败事件
   *
   * @param {Task} task - 任务
   * @private
   */
  private notifyTaskFail(task: Task): void {
    for (const listener of this.eventListeners) {
      try {
        listener.onTaskFail?.(task);
      } catch (error) {
        void this.runtime?.log?.error?.('任务失败事件处理失败', {
          taskId: task.id,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  /**
   * 触发任务超时事件
   *
   * @param {Task} task - 任务
   * @private
   */
  private notifyTaskTimeout(task: Task): void {
    for (const listener of this.eventListeners) {
      try {
        listener.onTaskTimeout?.(task);
      } catch (error) {
        void this.runtime?.log?.error?.('任务超时事件处理失败', {
          taskId: task.id,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  /**
   * 触发任务取消事件
   *
   * @param {Task} task - 任务
   * @private
   */
  private notifyTaskCancel(task: Task): void {
    for (const listener of this.eventListeners) {
      try {
        listener.onTaskCancel?.(task);
      } catch (error) {
        void this.runtime?.log?.error?.('任务取消事件处理失败', {
          taskId: task.id,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  /**
   * 清理已完成的任务
   *
   * @param {number} olderThanMs - 清理早于指定时间的任务（毫秒）
   */
  cleanupCompletedTasks(olderThanMs: number): void {
    const now = Date.now();
    const cutoffTime = now - olderThanMs;

    for (const [taskId, task] of this.completedTasks) {
      if ((task.completedAt ?? 0) < cutoffTime) {
        this.completedTasks.delete(taskId);
      }
    }
  }

  /**
   * 获取所有运行中的任务
   *
   * @returns {Task[]} 运行中的任务列表
   */
  getRunningTasks(): Task[] {
    return Array.from(this.runningTasks.values());
  }

  /**
   * 获取所有等待中的任务
   *
   * @returns {Task[]} 等待中的任务列表
   */
  getPendingTasks(): Task[] {
    return [...this.taskQueue];
  }

  /**
   * 获取所有已完成的任务
   *
   * @returns {Task[]} 已完成的任务列表
   */
  getCompletedTasks(): Task[] {
    return Array.from(this.completedTasks.values());
  }
}
