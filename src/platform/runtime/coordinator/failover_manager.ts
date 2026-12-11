/**
 * 故障转移管理器模块
 *
 * 本模块负责检测和处理智能体故障，确保系统的高可用性。
 *
 * 【设计初衷】
 * 在分布式系统中，智能体可能因为各种原因（网络故障、资源不足等）失效。
 * 故障转移管理器监控智能体健康状态，并在检测到故障时自动进行故障转移。
 *
 * 【主要功能】
 * 1. 健康检查：定期检查智能体健康状态
 * 2. 故障检测：识别失效的智能体
 * 3. 故障转移：将任务从失效智能体转移到健康智能体
 * 4. 故障恢复：智能体恢复后的处理
 * 5. 故障隔离：隔离故障智能体防止级联失败
 * 6. 容错机制：提供冗余和备份
 *
 * 【与其他模块的关系】
 * - 使用 LoadMonitor 获取智能体状态
 * - 使用 HealthChecker 进行健康检查
 * - 使用 CircuitBreaker 实现熔断机制
 * - 使用 AgentManager 管理智能体
 * - 与 TaskScheduler 配合进行任务重新分配
 *
 * @module runtime/coordinator/failover_manager
 */

import { HealthChecker, HealthStatus } from './health_checker.js';
import { CircuitBreaker, CircuitBreakerManager, CircuitBreakerState } from './circuit_breaker.js';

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
 * 智能体健康状态
 */
export enum AgentHealthStatus {
  /** 健康 */
  HEALTHY = 'healthy',
  /** 亚健康 */
  DEGRADED = 'degraded',
  /** 不健康 */
  UNHEALTHY = 'unhealthy',
  /** 失效 */
  FAILED = 'failed'
}

/**
 * 故障隔离级别
 */
export enum IsolationLevel {
  /** 不隔离 */
  NONE = 'none',
  /** 软隔离：减少流量 */
  SOFT = 'soft',
  /** 硬隔离：完全隔离 */
  HARD = 'hard'
}

/**
 * 故障转移配置
 */
export interface FailoverManagerConfig {
  /** 是否启用故障转移 */
  enabled?: boolean;
  /** 健康检查间隔（毫秒） */
  healthCheckInterval?: number;
  /** 失效阈值（连续失败次数） */
  failureThreshold?: number;
  /** 恢复阈值（连续成功次数） */
  recoveryThreshold?: number;
  /** 最大重试次数 */
  maxRetries?: number;
  /** 重试延迟（毫秒） */
  retryDelay?: number;
  /** 是否自动重启失效智能体 */
  autoRestart?: boolean;
  /** 是否启用故障隔离 */
  enableIsolation?: boolean;
  /** 是否启用熔断器 */
  enableCircuitBreaker?: boolean;
  /** 是否启用故障预测 */
  enablePrediction?: boolean;
  /** 故障隔离级别 */
  isolationLevel?: IsolationLevel;
  /** 冗余备份数量 */
  redundancyCount?: number;
  /** 任务转移超时（毫秒） */
  transferTimeout?: number;
  /** 是否启用级联故障保护 */
  enableCascadeProtection?: boolean;
  /** 级联故障阈值（同时失效的智能体数量） */
  cascadeThreshold?: number;
}

/**
 * 智能体健康信息
 */
export interface AgentHealthInfo {
  /** 智能体ID */
  agentId: string;
  /** 健康状态 */
  status: AgentHealthStatus;
  /** 连续失败次数 */
  consecutiveFailures: number;
  /** 连续成功次数 */
  consecutiveSuccesses: number;
  /** 最后检查时间 */
  lastCheckTime: number;
  /** 最后成功时间 */
  lastSuccessTime: number;
  /** 总检查次数 */
  totalChecks: number;
  /** 失败检查次数 */
  failedChecks: number;
  /** 隔离级别 */
  isolationLevel: IsolationLevel;
  /** 故障预测结果 */
  prediction?: {
    predictsFailure: boolean;
    confidence: number;
    reason: string;
  };
  /** 任务转移中标志 */
  isTransferring: boolean;
  /** 转移开始时间 */
  transferStartTime?: number;
}

/**
 * 故障事件
 */
export interface FailoverEvent {
  /** 事件ID */
  id: string;
  /** 时间戳 */
  timestamp: number;
  /** 事件类型 */
  type:
    | 'failure_detected'
    | 'failover_started'
    | 'failover_completed'
    | 'recovery_detected'
    | 'isolation_triggered'
    | 'isolation_lifted'
    | 'cascade_detected'
    | 'prediction_alert'
    | 'task_transferred'
    | 'agent_restarted';
  /** 智能体ID */
  agentId: string;
  /** 详情 */
  details: Record<string, unknown>;
}

/**
 * 故障转移管理器类
 */
export class FailoverManager {
  private agentManager: unknown;
  private runtime: { log?: Logger } | undefined;
  private config: Required<FailoverManagerConfig>;
  private healthCheckTimer?: NodeJS.Timeout;
  private agentHealthInfo = new Map<string, AgentHealthInfo>();
  private failoverHistory: FailoverEvent[] = [];
  private eventCounter = 0;
  private pendingFailovers = new Map<string, Set<string>>();
  private healthChecker?: HealthChecker;
  private circuitBreakerManager?: CircuitBreakerManager;
  private isolatedAgents = new Set<string>();
  private cascadeProtectionActive = false;
  private cascadeFailureCount = 0;
  private cascadeFailureWindow: number[] = [];

  /**
   * 创建故障转移管理器实例
   *
   * @param {object} agentManager - AgentManager 实例引用
   * @param {object} runtime - Runtime 实例引用
   * @param {FailoverManagerConfig} config - 配置选项
   */
  constructor(
    agentManager: unknown,
    runtime: { log?: Logger } | undefined,
    config: FailoverManagerConfig = {}
  ) {
    this.agentManager = agentManager;
    this.runtime = runtime;
    this.config = {
      enabled: config.enabled ?? true,
      healthCheckInterval: config.healthCheckInterval ?? 10000,
      failureThreshold: config.failureThreshold ?? 3,
      recoveryThreshold: config.recoveryThreshold ?? 2,
      maxRetries: config.maxRetries ?? 3,
      retryDelay: config.retryDelay ?? 5000,
      autoRestart: config.autoRestart ?? false,
      enableIsolation: config.enableIsolation ?? true,
      enableCircuitBreaker: config.enableCircuitBreaker ?? true,
      enablePrediction: config.enablePrediction ?? true,
      isolationLevel: config.isolationLevel ?? IsolationLevel.SOFT,
      redundancyCount: config.redundancyCount ?? 1,
      transferTimeout: config.transferTimeout ?? 30000,
      enableCascadeProtection: config.enableCascadeProtection ?? true,
      cascadeThreshold: config.cascadeThreshold ?? 3
    };

    // 初始化健康检查器
    if (this.config.enablePrediction) {
      this.healthChecker = new HealthChecker(agentManager, runtime, {
        checkInterval: this.config.healthCheckInterval,
        enablePrediction: true
      });
    }

    // 初始化熔断器管理器
    if (this.config.enableCircuitBreaker) {
      this.circuitBreakerManager = new CircuitBreakerManager(runtime, {
        enabled: true,
        failureThreshold: this.config.failureThreshold
      });
    }
  }

  /**
   * 启动故障转移管理器
   */
  start(): void {
    if (!this.config.enabled) {
      void this.runtime?.log?.info?.('故障转移管理器已禁用');
      return;
    }

    if (this.healthCheckTimer) {
      return;
    }

    // 启动健康检查器
    if (this.healthChecker) {
      this.healthChecker.start();
    }

    this.healthCheckTimer = setInterval(() => {
      void this.performHealthChecks();
    }, this.config.healthCheckInterval);

    void this.runtime?.log?.info?.('故障转移管理器已启动', {
      healthCheckInterval: this.config.healthCheckInterval,
      enableIsolation: this.config.enableIsolation,
      enableCircuitBreaker: this.config.enableCircuitBreaker,
      enablePrediction: this.config.enablePrediction
    });
  }

  /**
   * 停止故障转移管理器
   */
  stop(): void {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = undefined;
    }

    // 停止健康检查器
    if (this.healthChecker) {
      this.healthChecker.stop();
    }

    void this.runtime?.log?.info?.('故障转移管理器已停止');
  }

  /**
   * 执行健康检查
   *
   * @private
   */
  private async performHealthChecks(): Promise<void> {
    const agentIds = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];

    // 检查级联故障
    if (this.config.enableCascadeProtection) {
      await this.checkCascadeFailures(agentIds);
    }

    for (const agentId of agentIds) {
      // 跳过已隔离的智能体
      if (this.isolatedAgents.has(agentId)) {
        continue;
      }

      const isHealthy = await this.checkAgentHealth(agentId);
      await this.updateAgentHealthInfo(agentId, isHealthy);

      // 检查故障预测
      if (this.config.enablePrediction && this.healthChecker) {
        const prediction = this.healthChecker.predictHealthTrend(agentId, 300000);
        if (prediction.predictsFailure && prediction.confidence > 0.7) {
          this.handlePredictionAlert(agentId, prediction);
        }
      }
    }
  }

  /**
   * 检查级联故障
   *
   * @param {string[]} agentIds - 智能体ID列表
   * @private
   */
  private async checkCascadeFailures(agentIds: string[]): Promise<void> {
    const now = Date.now();

    // 清理过期的级联故障记录
    const windowStart = now - 60000; // 1分钟窗口
    this.cascadeFailureWindow = this.cascadeFailureWindow.filter(t => t >= windowStart);

    // 统计当前窗口内的失效数量
    const recentFailures = this.cascadeFailureWindow.length;

    if (recentFailures >= this.config.cascadeThreshold && !this.cascadeProtectionActive) {
      this.cascadeProtectionActive = true;

      this.recordFailoverEvent({
        id: `event_${++this.eventCounter}`,
        timestamp: now,
        type: 'cascade_detected',
        agentId: 'system',
        details: {
          failureCount: recentFailures,
          threshold: this.config.cascadeThreshold
        }
      });

      void this.runtime?.log?.warn?.('检测到级联故障，启用保护模式', {
        failureCount: recentFailures,
        threshold: this.config.cascadeThreshold
      });

      // 隔离所有亚健康和不健康的智能体
      for (const agentId of agentIds) {
        const healthInfo = this.agentHealthInfo.get(agentId);
        if (
          healthInfo &&
          (healthInfo.status === AgentHealthStatus.DEGRADED ||
            healthInfo.status === AgentHealthStatus.UNHEALTHY)
        ) {
          await this.isolateAgent(agentId, IsolationLevel.HARD);
        }
      }

      // 5分钟后解除保护模式
      setTimeout(() => {
        this.cascadeProtectionActive = false;
        void this.runtime?.log?.info?.('级联故障保护模式已解除');
      }, 300000);
    }
  }

  /**
   * 处理故障预测告警
   *
   * @param {string} agentId - 智能体ID
   * @param {{predictsFailure: boolean, confidence: number, reason: string}} prediction - 预测结果
   * @private
   */
  private handlePredictionAlert(
    agentId: string,
    prediction: { predictsFailure: boolean; confidence: number; reason: string }
  ): void {
    this.recordFailoverEvent({
      id: `event_${++this.eventCounter}`,
      timestamp: Date.now(),
      type: 'prediction_alert',
      agentId,
      details: {
        confidence: prediction.confidence,
        reason: prediction.reason
      }
    });

    void this.runtime?.log?.warn?.('故障预测告警', {
      agentId,
      confidence: prediction.confidence,
      reason: prediction.reason
    });

    // 根据置信度决定是否提前隔离
    if (prediction.confidence > 0.8) {
      void this.isolateAgent(agentId, this.config.isolationLevel);
    }
  }

  /**
   * 隔离智能体
   *
   * @param {string} agentId - 智能体ID
   * @param {IsolationLevel} level - 隔离级别
   * @returns {Promise<void>}
   * @private
   */
  private async isolateAgent(agentId: string, level: IsolationLevel): Promise<void> {
    const healthInfo = this.agentHealthInfo.get(agentId);
    if (!healthInfo) {
      return;
    }

    healthInfo.isolationLevel = level;
    this.isolatedAgents.add(agentId);

    this.recordFailoverEvent({
      id: `event_${++this.eventCounter}`,
      timestamp: Date.now(),
      type: 'isolation_triggered',
      agentId,
      details: {
        level,
        previousStatus: healthInfo.status
      }
    });

    void this.runtime?.log?.warn?.('智能体已被隔离', {
      agentId,
      level
    });

    // 如果是硬隔离，触发故障转移
    if (level === IsolationLevel.HARD) {
      const tasks = await this.getAgentTasks(agentId);
      const replacementAgentId = await this.selectReplacementAgent(agentId);

      if (replacementAgentId) {
        for (const task of tasks) {
          try {
            await this.transferTask(task, replacementAgentId);
          } catch (error) {
            void this.runtime?.log?.error?.('隔离期间任务转移失败', {
              taskId: task.id,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }
      }
    }

    // 触发熔断器
    if (this.config.enableCircuitBreaker && this.circuitBreakerManager) {
      const breaker = this.circuitBreakerManager.getOrCreateCircuitBreaker(agentId);
      breaker.reset(); // 重置熔断器状态，让它在下次请求时检测
    }
  }

  /**
   * 解除智能体隔离
   *
   * @param {string} agentId - 智能体ID
   * @returns {void}
   */
  liftIsolation(agentId: string): void {
    const healthInfo = this.agentHealthInfo.get(agentId);
    if (!healthInfo) {
      return;
    }

    healthInfo.isolationLevel = IsolationLevel.NONE;
    this.isolatedAgents.delete(agentId);

    this.recordFailoverEvent({
      id: `event_${++this.eventCounter}`,
      timestamp: Date.now(),
      type: 'isolation_lifted',
      agentId,
      details: {
        currentStatus: healthInfo.status
      }
    });

    void this.runtime?.log?.info?.('智能体隔离已解除', {
      agentId
    });

    // 重置熔断器
    if (this.config.enableCircuitBreaker && this.circuitBreakerManager) {
      const breaker = this.circuitBreakerManager.getOrCreateCircuitBreaker(agentId);
      breaker.reset();
    }
  }

  /**
   * 检查单个智能体的健康状态
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<boolean>} 是否健康
   * @private
   */
  private async checkAgentHealth(agentId: string): Promise<boolean> {
    try {
      // 获取智能体状态
      const status = (this.agentManager as any)?.getAgentStatus?.(agentId);

      if (!status) {
        return false;
      }

      // 检查队列深度（如果过大，可能不健康）
      if (status.queueDepth > 100) {
        return false;
      }

      // 检查最后活动时间（如果太久没有活动，可能不健康）
      const lastActivity = (this.agentManager as any)?.getAgentLastActivityTime?.(agentId);
      if (lastActivity) {
        const idleTime = Date.now() - lastActivity;
        // 如果空闲超过1小时且有队列，可能卡住
        if (idleTime > 3600000 && status.queueDepth > 0) {
          return false;
        }
      }

      return true;
    } catch (error) {
      void this.runtime?.log?.error?.('健康检查失败', {
        agentId,
        error: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  }

  /**
   * 更新智能体健康信息
   *
   * @param {string} agentId - 智能体ID
   * @param {boolean} isHealthy - 是否健康
   * @private
   */
  private async updateAgentHealthInfo(agentId: string, isHealthy: boolean): Promise<void> {
    let healthInfo = this.agentHealthInfo.get(agentId);

    if (!healthInfo) {
      healthInfo = {
        agentId,
        status: AgentHealthStatus.HEALTHY,
        consecutiveFailures: 0,
        consecutiveSuccesses: 0,
        lastCheckTime: Date.now(),
        lastSuccessTime: Date.now(),
        totalChecks: 0,
        failedChecks: 0,
        isolationLevel: IsolationLevel.NONE,
        isTransferring: false
      };
      this.agentHealthInfo.set(agentId, healthInfo);
    }

    healthInfo.lastCheckTime = Date.now();
    healthInfo.totalChecks++;

    if (isHealthy) {
      healthInfo.consecutiveSuccesses++;
      healthInfo.consecutiveFailures = 0;
      healthInfo.lastSuccessTime = Date.now();

      // 检查是否从失效状态恢复
      if (healthInfo.status === AgentHealthStatus.FAILED) {
        if (healthInfo.consecutiveSuccesses >= this.config.recoveryThreshold) {
          healthInfo.status = AgentHealthStatus.HEALTHY;
          this.recordFailoverEvent({
            id: `event_${++this.eventCounter}`,
            timestamp: Date.now(),
            type: 'recovery_detected',
            agentId,
            details: {
              consecutiveSuccesses: healthInfo.consecutiveSuccesses
            }
          });

          void this.runtime?.log?.info?.('智能体已恢复', {
            agentId,
            consecutiveSuccesses: healthInfo.consecutiveSuccesses
          });

          // 解除隔离
          if (healthInfo.isolationLevel !== IsolationLevel.NONE) {
            this.liftIsolation(agentId);
          }
        }
      } else if (healthInfo.status === AgentHealthStatus.UNHEALTHY) {
        healthInfo.status = AgentHealthStatus.DEGRADED;
      }
    } else {
      healthInfo.consecutiveFailures++;
      healthInfo.consecutiveSuccesses = 0;
      healthInfo.failedChecks++;

      // 记录级联故障
      this.cascadeFailureWindow.push(Date.now());

      // 检查是否达到失效阈值
      if (
        healthInfo.consecutiveFailures >= this.config.failureThreshold &&
        healthInfo.status !== AgentHealthStatus.FAILED
      ) {
        healthInfo.status = AgentHealthStatus.FAILED;

        this.recordFailoverEvent({
          id: `event_${++this.eventCounter}`,
          timestamp: Date.now(),
          type: 'failure_detected',
          agentId,
          details: {
            consecutiveFailures: healthInfo.consecutiveFailures,
            totalChecks: healthInfo.totalChecks
          }
        });

        void this.runtime?.log?.warn?.('检测到智能体失效', {
          agentId,
          consecutiveFailures: healthInfo.consecutiveFailures
        });

        // 触发故障隔离
        if (this.config.enableIsolation) {
          await this.isolateAgent(agentId, this.config.isolationLevel);
        }

        // 触发故障转移
        await this.handleAgentFailure(agentId);
      } else if (
        healthInfo.consecutiveFailures > 1 &&
        healthInfo.status === AgentHealthStatus.HEALTHY
      ) {
        healthInfo.status = AgentHealthStatus.UNHEALTHY;
      }
    }

    // 更新熔断器状态
    if (this.config.enableCircuitBreaker && this.circuitBreakerManager) {
      const breaker = this.circuitBreakerManager.getOrCreateCircuitBreaker(agentId);
      const allowRequest = breaker.allowRequest();

      if (!allowRequest && healthInfo.isolationLevel === IsolationLevel.NONE) {
        void this.runtime?.log?.warn?.('熔断器已打开，隔离智能体', {
          agentId
        });
        await this.isolateAgent(agentId, IsolationLevel.SOFT);
      }
    }
  }

  /**
   * 处理智能体故障
   *
   * @param {string} agentId - 失效的智能体ID
   * @private
   */
  private async handleAgentFailure(agentId: string): Promise<void> {
    const healthInfo = this.agentHealthInfo.get(agentId);
    if (healthInfo?.isTransferring) {
      void this.runtime?.log?.debug?.('智能体已在转移中，跳过', { agentId });
      return;
    }

    void this.runtime?.log?.info?.('开始故障转移', { agentId });

    // 标记转移中
    if (healthInfo) {
      healthInfo.isTransferring = true;
      healthInfo.transferStartTime = Date.now();
    }

    this.recordFailoverEvent({
      id: `event_${++this.eventCounter}`,
      timestamp: Date.now(),
      type: 'failover_started',
      agentId,
      details: {}
    });

    try {
      // 获取失效智能体的任务
      const tasks = await this.getAgentTasks(agentId);

      // 选择替代智能体
      const replacementAgentId = await this.selectReplacementAgent(agentId);

      if (replacementAgentId) {
        // 转移任务
        let transferredTasks = 0;
        let failedTasks = 0;

        for (const task of tasks) {
          try {
            await this.transferTask(task, replacementAgentId);
            transferredTasks++;

            this.recordFailoverEvent({
              id: `event_${++this.eventCounter}`,
              timestamp: Date.now(),
              type: 'task_transferred',
              agentId,
              details: {
                taskId: task.id,
                fromAgentId: agentId,
                toAgentId: replacementAgentId
              }
            });
          } catch (error) {
            failedTasks++;
            void this.runtime?.log?.error?.('任务转移失败', {
              taskId: task.id,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }

        this.recordFailoverEvent({
          id: `event_${++this.eventCounter}`,
          timestamp: Date.now(),
          type: 'failover_completed',
          agentId,
          details: {
            replacementAgentId,
            transferredTasks,
            failedTasks,
            totalTasks: tasks.length
          }
        });

        void this.runtime?.log?.info?.('故障转移完成', {
          failedAgentId: agentId,
          replacementAgentId,
          transferredTasks,
          failedTasks,
          totalTasks: tasks.length
        });
      } else {
        void this.runtime?.log?.warn?.('无可用替代智能体', {
          failedAgentId: agentId
        });
      }

      // 如果启用自动重启
      if (this.config.autoRestart) {
        await this.restartAgent(agentId);
      }
    } finally {
      // 清除转移标志
      if (healthInfo) {
        healthInfo.isTransferring = false;
        healthInfo.transferStartTime = undefined;
      }
    }
  }

  /**
   * 获取智能体的任务列表
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<Array<{id: string}>>} 任务列表
   * @private
   */
  private async getAgentTasks(agentId: string): Promise<Array<{ id: string }>> {
    // 这里应该从任务调度器获取该智能体的任务
    // 暂时返回空数组
    return [];
  }

  /**
   * 选择替代智能体
   *
   * @param {string} failedAgentId - 失效的智能体ID
   * @returns {Promise<string | null>} 替代智能体ID
   * @private
   */
  private async selectReplacementAgent(failedAgentId: string): Promise<string | null> {
    const agentIds = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];

    // 过滤掉失效的智能体
    const healthyAgents = agentIds.filter(id => {
      if (id === failedAgentId) return false;
      const health = this.agentHealthInfo.get(id);
      return health?.status === AgentHealthStatus.HEALTHY || health?.status === AgentHealthStatus.DEGRADED;
    });

    if (healthyAgents.length === 0) {
      return null;
    }

    // 选择负载最低的健康智能体
    // 暂时返回第一个
    return healthyAgents[0];
  }

  /**
   * 转移任务到替代智能体
   *
   * @param {{id: string}} task - 任务
   * @param {string} targetAgentId - 目标智能体ID
   * @returns {Promise<void>}
   * @private
   */
  private async transferTask(task: { id: string }, targetAgentId: string): Promise<void> {
    // 这里应该将任务重新分配给目标智能体
    // 暂时只记录日志
    void this.runtime?.log?.debug?.('转移任务', {
      taskId: task.id,
      targetAgentId
    });
  }

  /**
   * 重启智能体
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<void>}
   * @private
   */
  private async restartAgent(agentId: string): Promise<void> {
    void this.runtime?.log?.info?.('尝试重启智能体', { agentId });

    // 获取智能体元数据
    const meta = (this.agentManager as any)?._agentMetaById?.get?.(agentId);
    if (!meta) {
      void this.runtime?.log?.error?.('无法重启智能体：找不到元数据', { agentId });
      return;
    }

    try {
      // 终止旧智能体
      const ctx = { agent: { id: meta.parentAgentId ?? 'root' } };
      await (this.agentManager as any)?.terminateAgent?.(ctx, {
        agentId,
        reason: 'auto_restart_after_failure'
      });

      // 创建新智能体
      const newAgent = await (this.agentManager as any)?.spawnAgent?.({
        roleId: meta.roleId,
        parentAgentId: meta.parentAgentId ?? 'root'
      });

      void this.runtime?.log?.info?.('智能体已重启', {
        oldAgentId: agentId,
        newAgentId: newAgent.id
      });
    } catch (error) {
      void this.runtime?.log?.error?.('重启智能体失败', {
        agentId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * 记录故障转移事件
   *
   * @param {FailoverEvent} event - 故障转移事件
   * @private
   */
  private recordFailoverEvent(event: FailoverEvent): void {
    this.failoverHistory.push(event);

    // 保留最近1000条事件
    if (this.failoverHistory.length > 1000) {
      this.failoverHistory.shift();
    }
  }

  /**
   * 获取智能体健康信息
   *
   * @param {string} agentId - 智能体ID
   * @returns {AgentHealthInfo | null} 健康信息
   */
  getAgentHealthInfo(agentId: string): AgentHealthInfo | null {
    return this.agentHealthInfo.get(agentId) ?? null;
  }

  /**
   * 获取所有智能体健康信息
   *
   * @returns {Map<string, AgentHealthInfo>} 健康信息映射
   */
  getAllAgentHealthInfo(): Map<string, AgentHealthInfo> {
    return new Map(this.agentHealthInfo);
  }

  /**
   * 获取故障转移历史
   *
   * @returns {FailoverEvent[]} 故障转移历史
   */
  getFailoverHistory(): FailoverEvent[] {
    return [...this.failoverHistory];
  }

  /**
   * 手动触发健康检查
   *
   * @returns {Promise<void>}
   */
  async triggerHealthCheck(): Promise<void> {
    await this.performHealthChecks();
  }

  /**
   * 更新配置
   *
   * @param {Partial<FailoverManagerConfig>} config - 新配置
   */
  updateConfig(config: Partial<FailoverManagerConfig>): void {
    this.config = { ...this.config, ...config };

    void this.runtime?.log?.info?.('故障转移配置已更新', {
      config
    });

    // 如果被禁用，停止定时器
    if (!this.config.enabled && this.healthCheckTimer) {
      this.stop();
    }
  }

  /**
   * 获取当前配置
   *
   * @returns {Required<FailoverManagerConfig>} 当前配置
   */
  getConfig(): Required<FailoverManagerConfig> {
    return { ...this.config };
  }

  /**
   * 标记智能体为失效（手动触发）
   *
   * @param {string} agentId - 智能体ID
   * @param {string} reason - 失效原因
   */
  async markAgentAsFailed(agentId: string, reason: string): Promise<void> {
    void this.runtime?.log?.warn?.('手动标记智能体失效', {
      agentId,
      reason
    });

    const healthInfo = this.agentHealthInfo.get(agentId);
    if (healthInfo) {
      healthInfo.status = AgentHealthStatus.FAILED;
      healthInfo.consecutiveFailures = this.config.failureThreshold;
    }

    // 触发故障转移
    await this.handleAgentFailure(agentId);
  }

  /**
   * 获取健康检查器
   *
   * @returns {HealthChecker | undefined} 健康检查器实例
   */
  getHealthChecker(): HealthChecker | undefined {
    return this.healthChecker;
  }

  /**
   * 获取熔断器管理器
   *
   * @returns {CircuitBreakerManager | undefined} 熔断器管理器实例
   */
  getCircuitBreakerManager(): CircuitBreakerManager | undefined {
    return this.circuitBreakerManager;
  }

  /**
   * 获取已隔离的智能体列表
   *
   * @returns {string[]} 已隔离的智能体ID列表
   */
  getIsolatedAgents(): string[] {
    return Array.from(this.isolatedAgents);
  }

  /**
   * 生成容错报告
   *
   * @returns {object} 容错报告
   */
  generateFaultToleranceReport(): {
    timestamp: number;
    totalAgents: number;
    healthyAgents: number;
    degradedAgents: number;
    unhealthyAgents: number;
    failedAgents: number;
    isolatedAgents: number;
    cascadeProtectionActive: boolean;
    healthReport?: object;
    circuitBreakerReport?: object;
    recentEvents: FailoverEvent[];
  } {
    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;
    let failedCount = 0;

    for (const healthInfo of this.agentHealthInfo.values()) {
      switch (healthInfo.status) {
        case AgentHealthStatus.HEALTHY:
          healthyCount++;
          break;
        case AgentHealthStatus.DEGRADED:
          degradedCount++;
          break;
        case AgentHealthStatus.UNHEALTHY:
          unhealthyCount++;
          break;
        case AgentHealthStatus.FAILED:
          failedCount++;
          break;
      }
    }

    const recentEvents = this.failoverHistory.slice(-100);

    return {
      timestamp: Date.now(),
      totalAgents: this.agentHealthInfo.size,
      healthyAgents: healthyCount,
      degradedAgents: degradedCount,
      unhealthyAgents: unhealthyCount,
      failedAgents: failedCount,
      isolatedAgents: this.isolatedAgents.size,
      cascadeProtectionActive: this.cascadeProtectionActive,
      healthReport: this.healthChecker?.generateHealthReport(),
      circuitBreakerReport: this.circuitBreakerManager?.generateReport(),
      recentEvents
    };
  }

  /**
   * 检查智能体是否被隔离
   *
   * @param {string} agentId - 智能体ID
   * @returns {boolean} 是否被隔离
   */
  isAgentIsolated(agentId: string): boolean {
    return this.isolatedAgents.has(agentId);
  }

  /**
   * 使用熔断器执行操作
   *
   * @param {string} agentId - 智能体ID
   * @param {() => Promise<T>} fn - 要执行的函数
   * @param {FallbackFunction<T>} fallback - 降级函数
   * @returns {Promise<T>} 执行结果
   */
  async executeWithCircuitBreaker<T>(
    agentId: string,
    fn: () => Promise<T>,
    fallback?: () => Promise<T>
  ): Promise<T> {
    if (!this.config.enableCircuitBreaker || !this.circuitBreakerManager) {
      return await fn();
    }

    const breaker = this.circuitBreakerManager.getOrCreateCircuitBreaker(agentId);
    return await breaker.execute(fn, fallback);
  }
}
