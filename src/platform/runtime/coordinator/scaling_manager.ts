/**
 * 智能体扩缩容管理器模块
 *
 * 本模块负责根据负载情况动态调整智能体数量。
 *
 * 【设计初衷】
 * 为了优化资源利用率和响应时间，系统需要根据实际负载动态增加或减少智能体实例。
 * 扩缩容管理器监控负载数据，自动做出扩缩容决策。
 *
 * 【主要功能】
 * 1. 负载监控：持续监控系统和智能体的负载状态
 * 2. 扩容决策：当负载过高时自动扩容
 * 3. 缩容决策：当负载过低时自动缩容
 * 4. 冷却期：避免频繁扩缩容
 *
 * 【与其他模块的关系】
 * - 使用 LoadMonitor 获取负载数据
 * - 使用 AgentManager 创建和终止智能体
 * - 使用 Runtime 的日志系统记录事件
 *
 * @module runtime/coordinator/scaling_manager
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
 * 扩缩容策略类型
 */
export type ScalingPolicyType =
  | 'threshold'
  | 'prediction_based'
  | 'schedule_based';

/**
 * 扩缩容动作
 */
export enum ScalingAction {
  /** 扩容 */
  SCALE_UP = 'scale_up',
  /** 缩容 */
  SCALE_DOWN = 'scale_down',
  /** 无动作 */
  NO_ACTION = 'no_action'
}

/**
 * 扩缩容配置
 */
export interface ScalingManagerConfig {
  /** 是否启用扩缩容 */
  enabled?: boolean;
  /** 监控间隔（毫秒） */
  checkInterval?: number;
  /** 扩容策略 */
  scaleUpPolicy?: ScalingPolicyType;
  /** 缩容策略 */
  scaleDownPolicy?: ScalingPolicyType;
  /** 最小智能体数量 */
  minAgents?: number;
  /** 最大智能体数量 */
  maxAgents?: number;
  /** 扩容阈值（CPU使用率） */
  scaleUpThreshold?: number;
  /** 缩容阈值（CPU使用率） */
  scaleDownThreshold?: number;
  /** 冷却期（毫秒） */
  cooldownPeriod?: number;
  /** 扩容步长 */
  scaleUpStep?: number;
  /** 缩容步长 */
  scaleDownStep?: number;
}

/**
 * 扩缩容事件
 */
export interface ScalingEvent {
  /** 时间戳 */
  timestamp: number;
  /** 动作 */
  action: ScalingAction;
  /** 原因 */
  reason: string;
  /** 当前智能体数量 */
  currentAgentCount: number;
  /** 目标智能体数量 */
  targetAgentCount: number;
  /** 变化量 */
  delta: number;
}

/**
 * 智能体扩缩容管理器类
 */
export class ScalingManager {
  private agentManager: unknown;
  private runtime: { log?: Logger } | undefined;
  private loadBalancer?: import('./load_balancer.js').LoadBalancer;
  private config: Required<ScalingManagerConfig>;
  private checkTimer?: NodeJS.Timeout;
  private lastScalingTime = 0;
  private scalingHistory: ScalingEvent[] = [];
  private roleId?: string;

  /**
   * 创建智能体扩缩容管理器实例
   *
   * @param {object} agentManager - AgentManager 实例引用
   * @param {object} runtime - Runtime 实例引用
   * @param {ScalingManagerConfig} config - 配置选项
   */
  constructor(
    agentManager: unknown,
    runtime: { log?: Logger } | undefined,
    config: ScalingManagerConfig = {}
  ) {
    this.agentManager = agentManager;
    this.runtime = runtime;
    this.config = {
      enabled: config.enabled ?? true,
      checkInterval: config.checkInterval ?? 10000,
      scaleUpPolicy: config.scaleUpPolicy ?? 'threshold',
      scaleDownPolicy: config.scaleDownPolicy ?? 'threshold',
      minAgents: config.minAgents ?? 1,
      maxAgents: config.maxAgents ?? 10,
      scaleUpThreshold: config.scaleUpThreshold ?? 0.7,
      scaleDownThreshold: config.scaleDownThreshold ?? 0.3,
      cooldownPeriod: config.cooldownPeriod ?? 60000,
      scaleUpStep: config.scaleUpStep ?? 1,
      scaleDownStep: config.scaleDownStep ?? 1
    };
  }

  /**
   * 设置负载均衡器
   *
   * @param {import('./load_balancer.js').LoadBalancer} loadBalancer - 负载均衡器实例
   */
  setLoadBalancer(loadBalancer: import('./load_balancer.js').LoadBalancer): void {
    this.loadBalancer = loadBalancer;
  }

  /**
   * 设置要管理的角色ID
   *
   * @param {string} roleId - 角色ID
   */
  setRoleId(roleId: string): void {
    this.roleId = roleId;
  }

  /**
   * 启动扩缩容管理器
   */
  start(): void {
    if (!this.config.enabled) {
      void this.runtime?.log?.info?.('扩缩容管理器已禁用');
      return;
    }

    if (this.checkTimer) {
      return;
    }

    this.checkTimer = setInterval(() => {
      void this.checkAndScale();
    }, this.config.checkInterval);

    void this.runtime?.log?.info?.('扩缩容管理器已启动', {
      checkInterval: this.config.checkInterval,
      minAgents: this.config.minAgents,
      maxAgents: this.config.maxAgents
    });
  }

  /**
   * 停止扩缩容管理器
   */
  stop(): void {
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = undefined;
    }

    void this.runtime?.log?.info?.('扩缩容管理器已停止');
  }

  /**
   * 检查并执行扩缩容
   *
   * @private
   */
  private async checkAndScale(): Promise<void> {
    const now = Date.now();

    // 检查冷却期
    if (now - this.lastScalingTime < this.config.cooldownPeriod) {
      return;
    }

    // 获取当前智能体数量
    const currentAgentCount = this.getCurrentAgentCount();
    const loadStats = this.getLoadStats();

    // 决策是否需要扩缩容
    const action = this.decideScalingAction(currentAgentCount, loadStats);

    if (action !== ScalingAction.NO_ACTION) {
      await this.executeScaling(action, currentAgentCount);
      this.lastScalingTime = now;
    }
  }

  /**
   * 决策扩缩容动作
   *
   * @param {number} currentAgentCount - 当前智能体数量
   * @param {object} loadStats - 负载统计
   * @returns {ScalingAction} 扩缩容动作
   * @private
   */
  private decideScalingAction(
    currentAgentCount: number,
    loadStats: { avgCpuUsage?: number; avgQueueDepth: number }
  ): ScalingAction {
    // 扩容决策
    if (this.shouldScaleUp(currentAgentCount, loadStats)) {
      return ScalingAction.SCALE_UP;
    }

    // 缩容决策
    if (this.shouldScaleDown(currentAgentCount, loadStats)) {
      return ScalingAction.SCALE_DOWN;
    }

    return ScalingAction.NO_ACTION;
  }

  /**
   * 判断是否应该扩容
   *
   * @param {number} currentAgentCount - 当前智能体数量
   * @param {object} loadStats - 负载统计
   * @returns {boolean} 是否应该扩容
   * @private
   */
  private shouldScaleUp(
    currentAgentCount: number,
    loadStats: { avgCpuUsage?: number; avgQueueDepth: number }
  ): boolean {
    // 检查是否达到最大数量
    if (currentAgentCount >= this.config.maxAgents) {
      return false;
    }

    // 基于阈值的扩容
    if (this.config.scaleUpPolicy === 'threshold') {
      const avgCpu = loadStats.avgCpuUsage ?? 0;
      const avgQueue = loadStats.avgQueueDepth ?? 0;

      // CPU使用率高或队列深度大时扩容
      if (avgCpu > this.config.scaleUpThreshold || avgQueue > 10) {
        return true;
      }
    }

    // 基于预测的扩容
    if (this.config.scaleUpPolicy === 'prediction_based' && this.loadBalancer) {
      const monitor = this.loadBalancer.getLoadMonitor();
      const agentIds = this.getManagedAgentIds();

      // 检查是否有智能体预测负载会超过阈值
      for (const agentId of agentIds) {
        const predictedLoad = monitor.predictLoad(agentId, 60000); // 预测1分钟后
        if (predictedLoad !== null && predictedLoad > this.config.scaleUpThreshold) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * 判断是否应该缩容
   *
   * @param {number} currentAgentCount - 当前智能体数量
   * @param {object} loadStats - 负载统计
   * @returns {boolean} 是否应该缩容
   * @private
   */
  private shouldScaleDown(
    currentAgentCount: number,
    loadStats: { avgCpuUsage?: number; avgQueueDepth: number }
  ): boolean {
    // 检查是否低于最小数量
    if (currentAgentCount <= this.config.minAgents) {
      return false;
    }

    // 基于阈值的缩容
    if (this.config.scaleDownPolicy === 'threshold') {
      const avgCpu = loadStats.avgCpuUsage ?? 0;
      const avgQueue = loadStats.avgQueueDepth ?? 0;

      // CPU使用率低且队列深度小时缩容
      if (avgCpu < this.config.scaleDownThreshold && avgQueue < 2) {
        return true;
      }
    }

    return false;
  }

  /**
   * 执行扩缩容
   *
   * @param {ScalingAction} action - 扩缩容动作
   * @param {number} currentAgentCount - 当前智能体数量
   * @private
   */
  private async executeScaling(
    action: ScalingAction,
    currentAgentCount: number
  ): Promise<void> {
    let targetAgentCount = currentAgentCount;
    let delta = 0;
    let reason = '';

    if (action === ScalingAction.SCALE_UP) {
      delta = Math.min(
        this.config.scaleUpStep,
        this.config.maxAgents - currentAgentCount
      );
      targetAgentCount = currentAgentCount + delta;
      reason = `负载过高，扩容 ${delta} 个智能体`;

      // 创建新智能体
      for (let i = 0; i < delta; i++) {
        try {
          await this.createAgent();
        } catch (error) {
          void this.runtime?.log?.error?.('创建智能体失败', {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    } else if (action === ScalingAction.SCALE_DOWN) {
      delta = Math.min(
        this.config.scaleDownStep,
        currentAgentCount - this.config.minAgents
      );
      targetAgentCount = currentAgentCount - delta;
      reason = `负载过低，缩容 ${delta} 个智能体`;

      // 终止智能体
      for (let i = 0; i < delta; i++) {
        try {
          await this.terminateAgent();
        } catch (error) {
          void this.runtime?.log?.error?.('终止智能体失败', {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }

    // 记录扩缩容事件
    const event: ScalingEvent = {
      timestamp: Date.now(),
      action,
      reason,
      currentAgentCount,
      targetAgentCount,
      delta
    };

    this.scalingHistory.push(event);

    void this.runtime?.log?.info?.('扩缩容执行完成', {
      action,
      delta,
      before: currentAgentCount,
      after: targetAgentCount,
      reason
    });
  }

  /**
   * 创建新智能体
   *
   * @returns {Promise<void>}
   * @private
   */
  private async createAgent(): Promise<void> {
    if (!this.roleId) {
      throw new Error('roleId not set');
    }

    await (this.agentManager as any)?.spawnAgent?.({
      roleId: this.roleId,
      parentAgentId: 'root'
    });
  }

  /**
   * 终止一个智能体
   *
   * @returns {Promise<void>}
   * @private
   */
  private async terminateAgent(): Promise<void> {
    // 找到负载最低的智能体
    const agentIds = this.getManagedAgentIds();
    if (agentIds.length === 0) {
      return;
    }

    let targetAgentId: string | null = null;
    let minLoad = Infinity;

    if (this.loadBalancer) {
      const loadInfo = this.loadBalancer.getAgentsLoadInfo(agentIds);

      for (const agentId of agentIds) {
        const info = loadInfo.get(agentId);
        if (info) {
          const load = info.connections + info.queueDepth;
          if (load < minLoad) {
            minLoad = load;
            targetAgentId = agentId;
          }
        }
      }
    }

    if (!targetAgentId) {
      targetAgentId = agentIds[0];
    }

    // 终止智能体
    const ctx = { agent: { id: 'root' } };
    await (this.agentManager as any)?.terminateAgent?.(ctx, {
      agentId: targetAgentId,
      reason: 'auto_scale_down'
    });
  }

  /**
   * 获取当前管理的智能体数量
   *
   * @returns {number} 智能体数量
   * @private
   */
  private getCurrentAgentCount(): number {
    return this.getManagedAgentIds().length;
  }

  /**
   * 获取管理的智能体ID列表
   *
   * @returns {string[]} 智能体ID列表
   * @private
   */
  private getManagedAgentIds(): string[] {
    const allAgents = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];

    if (!this.roleId) {
      return allAgents;
    }

    // 过滤出指定角色的智能体
    return allAgents.filter((agentId: string) => {
      const meta = (this.agentManager as any)?._agentMetaById?.get?.(agentId);
      return meta?.roleId === this.roleId;
    });
  }

  /**
   * 获取负载统计
   *
   * @returns {object} 负载统计
   * @private
   */
  private getLoadStats(): { avgCpuUsage?: number; avgQueueDepth: number } {
    if (!this.loadBalancer) {
      return { avgQueueDepth: 0 };
    }

    const stats = this.loadBalancer.getLoadStats();
    return {
      avgCpuUsage: stats.avgCpuUsage,
      avgQueueDepth: stats.avgQueueDepth
    };
  }

  /**
   * 获取扩缩容历史
   *
   * @returns {ScalingEvent[]} 扩缩容历史
   */
  getScalingHistory(): ScalingEvent[] {
    return [...this.scalingHistory];
  }

  /**
   * 手动触发扩缩容检查
   *
   * @returns {Promise<void>}
   */
  async triggerScalingCheck(): Promise<void> {
    await this.checkAndScale();
  }

  /**
   * 手动扩容
   *
   * @param {number} count - 扩容数量
   * @returns {Promise<void>}
   */
  async manualScaleUp(count: number): Promise<void> {
    const currentCount = this.getCurrentAgentCount();
    const actualCount = Math.min(count, this.config.maxAgents - currentCount);

    for (let i = 0; i < actualCount; i++) {
      try {
        await this.createAgent();
      } catch (error) {
        void this.runtime?.log?.error?.('手动扩容失败', {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    void this.runtime?.log?.info?.('手动扩容完成', {
      requested: count,
      actual: actualCount
    });
  }

  /**
   * 手动缩容
   *
   * @param {number} count - 缩容数量
   * @returns {Promise<void>}
   */
  async manualScaleDown(count: number): Promise<void> {
    const currentCount = this.getCurrentAgentCount();
    const actualCount = Math.min(count, currentCount - this.config.minAgents);

    for (let i = 0; i < actualCount; i++) {
      try {
        await this.terminateAgent();
      } catch (error) {
        void this.runtime?.log?.error?.('手动缩容失败', {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    void this.runtime?.log?.info?.('手动缩容完成', {
      requested: count,
      actual: actualCount
    });
  }

  /**
   * 更新配置
   *
   * @param {Partial<ScalingManagerConfig>} config - 新配置
   */
  updateConfig(config: Partial<ScalingManagerConfig>): void {
    this.config = { ...this.config, ...config };

    void this.runtime?.log?.info?.('扩缩容配置已更新', {
      config
    });

    // 如果被禁用，停止定时器
    if (!this.config.enabled && this.checkTimer) {
      this.stop();
    }
  }

  /**
   * 获取当前配置
   *
   * @returns {Required<ScalingManagerConfig>} 当前配置
   */
  getConfig(): Required<ScalingManagerConfig> {
    return { ...this.config };
  }
}
