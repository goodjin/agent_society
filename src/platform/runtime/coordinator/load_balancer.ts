/**
 * 负载均衡器模块
 *
 * 本模块负责智能体的负载均衡和任务调度。
 *
 * 【设计初衷】
 * 智能体系统需要高效地分配任务到不同的智能体实例，以优化资源利用率和响应时间。
 * 负载均衡器提供了多种策略来智能地选择目标智能体，并根据实际负载动态调整。
 *
 * 【主要功能】
 * 1. 负载监控：收集智能体的性能指标和负载状态
 * 2. 策略选择：支持多种负载均衡策略（轮询、最少连接、加权轮询、一致性哈希）
 * 3. 任务分配：将任务分配给最合适的智能体
 * 4. 动态调整：根据负载情况动态调整权重和策略
 *
 * 【与其他模块的关系】
 * - 使用 AgentManager 获取智能体信息
 * - 使用 Runtime 的日志系统记录事件
 * - 与 TaskScheduler 配合实现任务调度
 *
 * @module runtime/coordinator/load_balancer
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
 * 负载均衡策略接口
 */
export interface LoadBalancingStrategy {
  selectAgent(
    agents: string[],
    loadInfo: Map<string, AgentLoadInfo>,
    context: SelectionContext
  ): string | null;
}

import { RoundRobinStrategy } from './strategy/round_robin_strategy.js';
import { LeastConnectionsStrategy } from './strategy/least_connections_strategy.js';
import { WeightedRoundRobinStrategy } from './strategy/weighted_round_robin_strategy.js';
import { ConsistentHashStrategy } from './strategy/consistent_hash_strategy.js';
import { LoadMonitor } from './load_monitor.js';

/**
 * 负载均衡策略类型
 */
export type LoadBalancingStrategyType =
  | 'round_robin'
  | 'least_connections'
  | 'weighted_round_robin'
  | 'consistent_hash';

/**
 * 智能体选择上下文
 */
export interface SelectionContext {
  /** 任务ID（可选） */
  taskId?: string;
  /** 任务优先级 */
  priority?: number;
  /** 任务类型（用于一致性哈希） */
  taskType?: string;
  /** 自定义属性 */
  attributes?: Record<string, unknown>;
}

/**
 * 智能体负载信息
 */
export interface AgentLoadInfo {
  /** 智能体ID */
  agentId: string;
  /** 当前连接数 */
  connections: number;
  /** 队列深度 */
  queueDepth: number;
  /** CPU使用率（0-1） */
  cpuUsage?: number;
  /** 内存使用率（0-1） */
  memoryUsage?: number;
  /** 平均响应时间（毫秒） */
  avgResponseTime?: number;
  /** 最后活动时间 */
  lastActivityTime: number;
  /** 当前权重 */
  weight: number;
}

/**
 * 负载均衡器配置
 */
export interface LoadBalancerConfig {
  /** 默认策略 */
  defaultStrategy: LoadBalancingStrategyType;
  /** 负载监控间隔（毫秒） */
  monitorInterval?: number;
  /** 是否启用动态权重调整 */
  enableDynamicWeighting?: boolean;
  /** 动态权重调整间隔（毫秒） */
  weightAdjustmentInterval?: number;
}

/**
 * 负载均衡器类
 */
export class LoadBalancer {
  private strategyMap: Map<LoadBalancingStrategyType, unknown>;
  private currentStrategy: LoadBalancingStrategyType;
  private loadMonitor: LoadMonitor;
  private config: LoadBalancerConfig;
  private weightAdjustmentTimer?: NodeJS.Timeout;

  /**
   * 创建负载均衡器实例
   *
   * @param {object} agentManager - AgentManager 实例引用
   * @param {object} runtime - Runtime 实例引用
   * @param {LoadBalancerConfig} config - 配置选项
   */
  constructor(agentManager: unknown, runtime: { log?: Logger } | undefined, config: LoadBalancerConfig = {
    defaultStrategy: 'round_robin',
    monitorInterval: 5000,
    enableDynamicWeighting: true,
    weightAdjustmentInterval: 30000
  }) {
    this.agentManager = agentManager;
    this.runtime = runtime;
    this.config = config;
    this.currentStrategy = config.defaultStrategy;

    // 初始化负载监控器
    this.loadMonitor = new LoadMonitor(agentManager, runtime, {
      interval: config.monitorInterval
    });

    // 初始化策略映射
    this.strategyMap = new Map<LoadBalancingStrategyType, unknown>([
      ['round_robin' as const, new RoundRobinStrategy()],
      ['least_connections' as const, new LeastConnectionsStrategy()],
      ['weighted_round_robin' as const, new WeightedRoundRobinStrategy()],
      ['consistent_hash' as const, new ConsistentHashStrategy()]
    ]);

    // 启动负载监控
    void this.loadMonitor.start();

    // 启动动态权重调整（如果启用）
    if (config.enableDynamicWeighting) {
      this.startDynamicWeightAdjustment();
    }
  }

  /**
   * agentManager 引用
   */
  private readonly agentManager: unknown;

  /**
   * runtime 引用
   */
  private readonly runtime: { log?: Logger } | undefined;

  /**
   * 选择智能体处理任务
   *
   * @param {string[]} agentIds - 候选智能体ID列表
   * @param {SelectionContext} context - 选择上下文
   * @returns {string | null} 选中的智能体ID，无可用智能体返回 null
   */
  selectAgent(agentIds: string[], context: SelectionContext = {}): string | null {
    if (!agentIds || agentIds.length === 0) {
      return null;
    }

    // 过滤出活跃的智能体
    const activeAgents = this.filterActiveAgents(agentIds);
    if (activeAgents.length === 0) {
      return null;
    }

    // 获取当前策略
    const strategy = this.strategyMap.get(this.currentStrategy);
    if (!strategy) {
      void this.runtime?.log?.error?.('负载均衡策略未找到', {
        strategy: this.currentStrategy
      });
      return activeAgents[0];
    }

    // 获取智能体负载信息
    const loadInfo = this.getAgentsLoadInfo(activeAgents);

    try {
      // 使用策略选择智能体
      const selectedId = (strategy as { selectAgent: (agents: string[], loadInfo: Map<string, AgentLoadInfo>, context: SelectionContext) => string | null })
        .selectAgent(activeAgents, loadInfo, context);

      if (selectedId) {
        // 记录选择事件
        void this.runtime?.log?.debug?.('负载均衡器选择智能体', {
          strategy: this.currentStrategy,
          agentId: selectedId,
          context
        });
      }

      return selectedId ?? activeAgents[0];
    } catch (error) {
      void this.runtime?.log?.error?.('负载均衡策略执行失败', {
        strategy: this.currentStrategy,
        error: error instanceof Error ? error.message : String(error)
      });
      return activeAgents[0];
    }
  }

  /**
   * 切换负载均衡策略
   *
   * @param {LoadBalancingStrategyType} strategyType - 新策略类型
   * @returns {boolean} 是否切换成功
   */
  switchStrategy(strategyType: LoadBalancingStrategyType): boolean {
    if (!this.strategyMap.has(strategyType)) {
      void this.runtime?.log?.error?.('负载均衡策略不存在', {
        strategy: strategyType
      });
      return false;
    }

    const oldStrategy = this.currentStrategy;
    this.currentStrategy = strategyType;

    void this.runtime?.log?.info?.('负载均衡策略已切换', {
      from: oldStrategy,
      to: strategyType
    });

    return true;
  }

  /**
   * 获取当前策略类型
   *
   * @returns {LoadBalancingStrategyType} 当前策略类型
   */
  getCurrentStrategy(): LoadBalancingStrategyType {
    return this.currentStrategy;
  }

  /**
   * 获取所有智能体的负载信息
   *
   * @param {string[]} agentIds - 智能体ID列表
   * @returns {Map<string, AgentLoadInfo>} 智能体负载信息映射
   */
  getAgentsLoadInfo(agentIds: string[]): Map<string, AgentLoadInfo> {
    const loadInfo = new Map<string, AgentLoadInfo>();

    for (const agentId of agentIds) {
      const info = this.loadMonitor.getAgentLoadInfo(agentId);
      if (info) {
        loadInfo.set(agentId, info);
      }
    }

    return loadInfo;
  }

  /**
   * 获取系统负载统计
   *
   * @returns {object} 负载统计信息
   */
  getLoadStats(): {
    totalAgents: number;
    activeAgents: number;
    totalConnections: number;
    avgQueueDepth: number;
    avgCpuUsage?: number;
    avgMemoryUsage?: number;
  } {
    const stats = this.loadMonitor.getSystemStats();
    return stats;
  }

  /**
   * 启动动态权重调整
   *
   * @private
   */
  private startDynamicWeightAdjustment(): void {
    if (this.weightAdjustmentTimer) {
      return;
    }

    const interval = this.config.weightAdjustmentInterval ?? 30000;

    this.weightAdjustmentTimer = setInterval(() => {
      void this.adjustWeights();
    }, interval);

    void this.runtime?.log?.info?.('动态权重调整已启动', {
      interval
    });
  }

  /**
   * 停止动态权重调整
   *
   * @private
   */
  private stopDynamicWeightAdjustment(): void {
    if (this.weightAdjustmentTimer) {
      clearInterval(this.weightAdjustmentTimer);
      this.weightAdjustmentTimer = undefined;
      void this.runtime?.log?.info?.('动态权重调整已停止');
    }
  }

  /**
   * 动态调整智能体权重
   *
   * @private
   */
  private async adjustWeights(): Promise<void> {
    try {
      const agentIds = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];
      if (agentIds.length === 0) {
        return;
      }

      const loadInfo = this.getAgentsLoadInfo(agentIds);

      // 计算平均负载
      let totalLoad = 0;
      let count = 0;

      for (const info of loadInfo.values()) {
        if (info.cpuUsage !== undefined) {
          totalLoad += info.cpuUsage;
          count++;
        }
      }

      if (count === 0) {
        return;
      }

      const avgLoad = totalLoad / count;

      // 调整权重
      for (const [agentId, info] of loadInfo) {
        let newWeight = info.weight;

        // 基于CPU使用率调整
        if (info.cpuUsage !== undefined) {
          if (info.cpuUsage > avgLoad * 1.5) {
            // 负载高，降低权重
            newWeight = Math.max(1, info.weight * 0.8);
          } else if (info.cpuUsage < avgLoad * 0.7) {
            // 负载低，提高权重
            newWeight = Math.min(10, info.weight * 1.2);
          }
        }

        // 基于队列深度调整
        if (info.queueDepth > 10) {
          newWeight = Math.max(1, newWeight * 0.9);
        }

        // 更新权重
        if (newWeight !== info.weight) {
          this.loadMonitor.setAgentWeight(agentId, newWeight);
        }
      }

      void this.runtime?.log?.debug?.('智能体权重已调整', {
        agents: loadInfo.size
      });
    } catch (error) {
      void this.runtime?.log?.error?.('权重调整失败', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * 过滤出活跃的智能体
   *
   * @param {string[]} agentIds - 智能体ID列表
   * @returns {string[]} 活跃的智能体ID列表
   * @private
   */
  private filterActiveAgents(agentIds: string[]): string[] {
    const activeAgents: string[] = [];

    for (const agentId of agentIds) {
      const agent = (this.agentManager as any)?._agents?.get?.(agentId);
      if (agent) {
        activeAgents.push(agentId);
      }
    }

    return activeAgents;
  }

  /**
   * 停止负载均衡器
   *
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    this.stopDynamicWeightAdjustment();
    await this.loadMonitor.stop();
  }

  /**
   * 获取负载监控器
   *
   * @returns {LoadMonitor} 负载监控器实例
   */
  getLoadMonitor(): LoadMonitor {
    return this.loadMonitor;
  }
}
