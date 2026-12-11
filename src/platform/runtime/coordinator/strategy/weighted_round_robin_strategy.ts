/**
 * 加权轮询策略
 *
 * 【策略说明】
 * 根据智能体的权重按比例分配任务，权重高的智能体获得更多任务。
 * 使用平滑加权算法避免连续分配给同一个智能体。
 *
 * 【适用场景】
 * - 智能体性能不同（需要根据性能分配不同权重）
 * - 需要按比例分配资源
 * - 有部分高性能智能体的场景
 *
 * @module strategy/weighted_round_robin
 */

import type {
  LoadBalancingStrategyType,
  SelectionContext,
  AgentLoadInfo
} from '../load_balancer.js';

/**
 * 智能体权重状态
 */
interface AgentWeightState {
  /** 当前权重值 */
  currentWeight: number;
  /** 配置的权重值 */
  effectiveWeight: number;
}

/**
 * 加权轮询策略类
 */
export class WeightedRoundRobinStrategy {
  private readonly strategyType: LoadBalancingStrategyType = 'weighted_round_robin';
  private weightStates = new Map<string, AgentWeightState>();

  /**
   * 选择智能体
   *
   * @param {string[]} agents - 智能体ID列表
   * @param {Map<string, AgentLoadInfo>} loadInfo - 智能体负载信息
   * @param {SelectionContext} _context - 选择上下文（未使用）
   * @returns {string | null} 选中的智能体ID
   */
  selectAgent(
    agents: string[],
    loadInfo: Map<string, AgentLoadInfo>,
    _context: SelectionContext
  ): string | null {
    if (agents.length === 0) {
      return null;
    }

    // 初始化权重状态
    let totalWeight = 0;
    for (const agentId of agents) {
      const info = loadInfo.get(agentId);
      const weight = info?.weight ?? 1;

      let state = this.weightStates.get(agentId);
      if (!state) {
        state = {
          currentWeight: 0,
          effectiveWeight: weight
        };
        this.weightStates.set(agentId, state);
      } else {
        state.effectiveWeight = weight;
      }

      totalWeight += state.effectiveWeight;
    }

    // 如果总权重为0，使用简单轮询
    if (totalWeight === 0) {
      return agents[0];
    }

    // 增加所有智能体的当前权重
    let selectedAgent: string | null = null;
    let maxCurrentWeight = -1;

    for (const agentId of agents) {
      const state = this.weightStates.get(agentId);
      if (!state) continue;

      state.currentWeight += state.effectiveWeight;

      if (state.currentWeight > maxCurrentWeight) {
        maxCurrentWeight = state.currentWeight;
        selectedAgent = agentId;
      }
    }

    // 减少选中智能体的当前权重
    if (selectedAgent) {
      const state = this.weightStates.get(selectedAgent);
      if (state) {
        state.currentWeight -= totalWeight;
      }
    }

    return selectedAgent ?? agents[0];
  }

  /**
   * 重置所有权重状态
   */
  reset(): void {
    this.weightStates.clear();
  }

  /**
   * 获取策略类型
   *
   * @returns {LoadBalancingStrategyType} 策略类型
   */
  getStrategyType(): LoadBalancingStrategyType {
    return this.strategyType;
  }
}
