/**
 * 轮询策略
 *
 * 【策略说明】
 * 按顺序依次选择每个智能体，实现简单的轮询分配。
 * 这是最简单也是最基本的负载均衡策略。
 *
 * 【适用场景】
 * - 智能体性能相近
 * - 任务执行时间相似
 * - 需要公平分配的场景
 *
 * @module strategy/round_robin
 */

import type {
  LoadBalancingStrategy,
  LoadBalancingStrategyType,
  SelectionContext,
  AgentLoadInfo
} from '../load_balancer.js';

/**
 * 轮询策略类
 */
export class RoundRobinStrategy {
  private currentIndex = 0;
  private readonly strategyType: LoadBalancingStrategyType = 'round_robin';

  /**
   * 选择智能体
   *
   * @param {string[]} agents - 智能体ID列表
   * @param {Map<string, AgentLoadInfo>} _loadInfo - 智能体负载信息（未使用）
   * @param {SelectionContext} _context - 选择上下文（未使用）
   * @returns {string | null} 选中的智能体ID
   */
  selectAgent(
    agents: string[],
    _loadInfo: Map<string, AgentLoadInfo>,
    _context: SelectionContext
  ): string | null {
    if (agents.length === 0) {
      return null;
    }

    const selected = agents[this.currentIndex % agents.length];
    this.currentIndex = (this.currentIndex + 1) % agents.length;

    return selected;
  }

  /**
   * 重置索引
   */
  reset(): void {
    this.currentIndex = 0;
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
