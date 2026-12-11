/**
 * 一致性哈希策略
 *
 * 【策略说明】
 * 使用一致性哈希算法将任务分配到智能体，相同类型的任务总是分配到同一个智能体。
 * 这有助于保持任务的局部性和缓存的命中率。
 *
 * 【适用场景】
 * - 需要保持任务亲和性
 * - 有状态的任务处理
 * - 需要最小化重新分配
 *
 * @module strategy/consistent_hash
 */

import type {
  LoadBalancingStrategyType,
  SelectionContext,
  AgentLoadInfo
} from '../load_balancer.js';
import { createHash } from 'node:crypto';

/**
 * 一致性哈希策略类
 */
export class ConsistentHashStrategy {
  private readonly strategyType: LoadBalancingStrategyType = 'consistent_hash';
  private readonly virtualNodes = 150; // 虚拟节点数量

  /**
   * 生成哈希值
   *
   * @param {string} key - 哈希键
   * @returns {number} 哈希值
   * @private
   */
  private hash(key: string): number {
    const hash = createHash('md5').update(key).digest('hex');
    return parseInt(hash.substring(0, 8), 16);
  }

  /**
   * 选择智能体
   *
   * @param {string[]} agents - 智能体ID列表
   * @param {Map<string, AgentLoadInfo>} _loadInfo - 智能体负载信息（未使用）
   * @param {SelectionContext} context - 选择上下文
   * @returns {string | null} 选中的智能体ID
   */
  selectAgent(
    agents: string[],
    _loadInfo: Map<string, AgentLoadInfo>,
    context: SelectionContext
  ): string | null {
    if (agents.length === 0) {
      return null;
    }

    // 如果只有一个智能体，直接返回
    if (agents.length === 1) {
      return agents[0];
    }

    // 生成哈希键
    const hashKey = this.generateHashKey(context);

    // 如果没有哈希键，使用轮询
    if (!hashKey) {
      return agents[0];
    }

    // 使用一致性哈希选择智能体
    return this.consistentHashSelect(agents, hashKey);
  }

  /**
   * 生成哈希键
   *
   * @param {SelectionContext} context - 选择上下文
   * @returns {string} 哈希键
   * @private
   */
  private generateHashKey(context: SelectionContext): string {
    // 优先使用任务类型
    if (context.taskType) {
      return context.taskType;
    }

    // 其次使用任务ID
    if (context.taskId) {
      return context.taskId;
    }

    // 最后使用自定义属性
    if (context.attributes) {
      const keys = Object.keys(context.attributes).sort();
      if (keys.length > 0) {
        return keys.map(k => `${k}:${context.attributes![k]}`).join('|');
      }
    }

    return '';
  }

  /**
   * 一致性哈希选择
   *
   * @param {string[]} agents - 智能体ID列表
   * @param {string} key - 哈希键
   * @returns {string} 选中的智能体ID
   * @private
   */
  private consistentHashSelect(agents: string[], key: string): string {
    // 构建虚拟节点环
    const ring: Array<{ hash: number; agentId: string }> = [];

    for (const agentId of agents) {
      for (let i = 0; i < this.virtualNodes; i++) {
        const virtualKey = `${agentId}#${i}`;
        const hashValue = this.hash(virtualKey);
        ring.push({ hash: hashValue, agentId });
      }
    }

    // 按哈希值排序
    ring.sort((a, b) => a.hash - b.hash);

    // 计算键的哈希值
    const keyHash = this.hash(key);

    // 查找第一个大于等于键哈希值的节点
    for (const node of ring) {
      if (node.hash >= keyHash) {
        return node.agentId;
      }
    }

    // 如果没找到，返回第一个节点（环形）
    return ring[0].agentId;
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
