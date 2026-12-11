/**
 * 最少连接策略
 *
 * 【策略说明】
 * 选择当前连接数最少的智能体，确保每个智能体的负载相对均衡。
 *
 * 【适用场景】
 * - 任务执行时间差异较大
 * - 需要避免某些智能体过载
 * - 长连接场景
 *
 * @module strategy/least_connections
 */

import type {
  LoadBalancingStrategyType,
  SelectionContext,
  AgentLoadInfo
} from '../load_balancer.js';

/**
 * 最少连接策略类
 */
export class LeastConnectionsStrategy {
  private readonly strategyType: LoadBalancingStrategyType = 'least_connections';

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

    // 如果没有负载数据，返回第一个
    if (loadInfo.size === 0) {
      return agents[0];
    }

    // 找到连接数最少的智能体
    let selectedAgent = agents[0];
    let minConnections = Infinity;
    let minQueueDepth = Infinity;

    for (const agentId of agents) {
      const info = loadInfo.get(agentId);
      if (!info) {
        // 如果没有负载数据，选择该智能体
        return agentId;
      }

      // 优先选择连接数少的
      // 如果连接数相同，选择队列深度少的
      if (
        info.connections < minConnections ||
        (info.connections === minConnections && info.queueDepth < minQueueDepth)
      ) {
        minConnections = info.connections;
        minQueueDepth = info.queueDepth;
        selectedAgent = agentId;
      }
    }

    return selectedAgent;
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
