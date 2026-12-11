/**
 * 协作模式选择器
 *
 * 本模块根据系统状态和任务特征自动选择最合适的协作模式。
 *
 * 【设计初衷】
 * 不同场景下需要使用不同的协作模式以达到最优性能：
 * - 集中式任务：主从模式
 * - 分布式任务：对等模式
 * - 多层组织：层次模式
 *
 * 【主要功能】
 * 1. 根据任务特征选择模式
 * 2. 根据系统状态选择模式
 * 3. 支持自定义选择策略
 * 4. 提供模式推荐
 *
 * 【与其他模块的关系】
 * - 被 CollaborationManager 用来自动选择协作模式
 * - 使用 LoadMonitor 获取系统状态
 * - 分析 Task 特征以做出决策
 *
 * @module runtime/coordinator/collaboration/mode_selector
 */

import type {
  CollaborationTask,
  NodeInfo
} from './types.js';
import { CollaborationModeType } from './types.js';

/**
 * 模式选择策略
 */
export enum ModeSelectionStrategy {
  /** 自动选择（基于规则） */
  AUTOMATIC = 'automatic',
  /** 手动选择 */
  MANUAL = 'manual',
  /** 基于负载 */
  LOAD_BASED = 'load_based',
  /** 基于任务类型 */
  TASK_TYPE_BASED = 'task_type_based'
}

/**
 * 模式选择器配置
 */
export interface ModeSelectorConfig {
  /** 选择策略 */
  strategy: ModeSelectionStrategy;
  /** 最小节点数（主从模式） */
  minNodesForMasterSlave?: number;
  /** 最小节点数（对等模式） */
  minNodesForPeerToPeer?: number;
  /** 最小节点数（层次模式） */
  minNodesForHierarchical?: number;
  /** 高负载阈值 */
  highLoadThreshold?: number;
  /** 低负载阈值 */
  lowLoadThreshold?: number;
  /** 自定义选择函数 */
  customSelector?: (
    task: CollaborationTask,
    nodes: NodeInfo[],
    currentMode: CollaborationModeType
  ) => Promise<CollaborationModeType>;
}

/**
 * 系统状态
 */
export interface SystemStatus {
  /** 节点数量 */
  nodeCount: number;
  /** 平均负载 */
  averageLoad: number;
  /** 当前模式 */
  currentMode: CollaborationModeType;
  /** 活跃任务数 */
  activeTaskCount: number;
}

/**
 * 模式选择器类
 */
export class CollaborationModeSelector {
  /** 选择器配置 */
  private readonly config: ModeSelectorConfig;

  /** 默认配置 */
  private static readonly DEFAULT_CONFIG: ModeSelectorConfig = {
    strategy: ModeSelectionStrategy.AUTOMATIC,
    minNodesForMasterSlave: 2,
    minNodesForPeerToPeer: 3,
    minNodesForHierarchical: 5,
    highLoadThreshold: 0.8,
    lowLoadThreshold: 0.3
  };

  /**
   * 构造函数
   * @param config 选择器配置
   */
  constructor(config?: Partial<ModeSelectorConfig>) {
    this.config = {
      ...CollaborationModeSelector.DEFAULT_CONFIG,
      ...config,
      strategy: config?.strategy ?? ModeSelectionStrategy.AUTOMATIC
    };
  }

  /**
   * 选择协作模式
   * @param task 任务信息
   * @param nodes 节点列表
   * @param currentMode 当前模式
   * @param systemStatus 系统状态（可选）
   * @returns 推荐的协作模式
   */
  async selectMode(
    task: CollaborationTask,
    nodes: NodeInfo[],
    currentMode: CollaborationModeType,
    systemStatus?: SystemStatus
  ): Promise<CollaborationModeType> {
    // 使用自定义选择器
    if (this.config.customSelector) {
      return await this.config.customSelector(task, nodes, currentMode);
    }

    // 根据策略选择
    switch (this.config.strategy) {
      case ModeSelectionStrategy.MANUAL:
        return currentMode;

      case ModeSelectionStrategy.LOAD_BASED:
        return this.selectByLoad(nodes, systemStatus);

      case ModeSelectionStrategy.TASK_TYPE_BASED:
        return this.selectByTaskType(task, nodes);

      case ModeSelectionStrategy.AUTOMATIC:
      default:
        return this.selectAutomatic(task, nodes, systemStatus);
    }
  }

  /**
   * 自动选择模式
   * @param task 任务信息
   * @param nodes 节点列表
   * @param systemStatus 系统状态（可选）
   * @returns 推荐的协作模式
   */
  private selectAutomatic(
    task: CollaborationTask,
    nodes: NodeInfo[],
    systemStatus?: SystemStatus
  ): CollaborationModeType {
    const nodeCount = nodes.length;

    // 根据节点数量选择
    if (nodeCount < (this.config.minNodesForPeerToPeer ?? 3)) {
      return CollaborationModeType.MASTER_SLAVE;
    }

    if (nodeCount < (this.config.minNodesForHierarchical ?? 5)) {
      return CollaborationModeType.PEER_TO_PEER;
    }

    // 根据任务类型选择
    const taskType = task.type.toLowerCase();
    if (
      taskType.includes('hierarchical') ||
      taskType.includes('tree') ||
      taskType.includes('layer')
    ) {
      return CollaborationModeType.HIERARCHICAL;
    }

    if (
      taskType.includes('distributed') ||
      taskType.includes('parallel') ||
      taskType.includes('shared')
    ) {
      return CollaborationModeType.PEER_TO_PEER;
    }

    // 根据系统负载选择
    if (systemStatus) {
      if (systemStatus.averageLoad > (this.config.highLoadThreshold ?? 0.8)) {
        return CollaborationModeType.PEER_TO_PEER;
      }
      if (systemStatus.averageLoad < (this.config.lowLoadThreshold ?? 0.3)) {
        return CollaborationModeType.MASTER_SLAVE;
      }
    }

    // 默认使用对等模式
    return CollaborationModeType.PEER_TO_PEER;
  }

  /**
   * 基于负载选择模式
   * @param nodes 节点列表
   * @param systemStatus 系统状态
   * @returns 推荐的协作模式
   */
  private selectByLoad(
    nodes: NodeInfo[],
    systemStatus?: SystemStatus
  ): CollaborationModeType {
    const avgLoad = systemStatus?.averageLoad ?? this.calculateAverageLoad(nodes);
    const nodeCount = nodes.length;

    // 高负载使用对等模式分散压力
    if (avgLoad > (this.config.highLoadThreshold ?? 0.8)) {
      if (nodeCount >= (this.config.minNodesForPeerToPeer ?? 3)) {
        return CollaborationModeType.PEER_TO_PEER;
      }
    }

    // 低负载使用主从模式简化管理
    if (avgLoad < (this.config.lowLoadThreshold ?? 0.3)) {
      return CollaborationModeType.MASTER_SLAVE;
    }

    // 中等负载根据节点数量选择
    if (nodeCount >= (this.config.minNodesForHierarchical ?? 5)) {
      return CollaborationModeType.HIERARCHICAL;
    }

    return CollaborationModeType.PEER_TO_PEER;
  }

  /**
   * 基于任务类型选择模式
   * @param task 任务信息
   * @param nodes 节点列表
   * @returns 推荐的协作模式
   */
  private selectByTaskType(
    task: CollaborationTask,
    nodes: NodeInfo[]
  ): CollaborationModeType {
    const taskType = task.type.toLowerCase();
    const nodeCount = nodes.length;

    // 层次型任务
    if (
      taskType.includes('hierarchical') ||
      taskType.includes('tree') ||
      taskType.includes('layer') ||
      taskType.includes('multi-level')
    ) {
      if (nodeCount >= (this.config.minNodesForHierarchical ?? 5)) {
        return CollaborationModeType.HIERARCHICAL;
      }
    }

    // 分布式任务
    if (
      taskType.includes('distributed') ||
      taskType.includes('parallel') ||
      taskType.includes('shared') ||
      taskType.includes('consensus')
    ) {
      if (nodeCount >= (this.config.minNodesForPeerToPeer ?? 3)) {
        return CollaborationModeType.PEER_TO_PEER;
      }
    }

    // 集中式任务
    if (
      taskType.includes('centralized') ||
      taskType.includes('coordinated') ||
      taskType.includes('sequential')
    ) {
      return CollaborationModeType.MASTER_SLAVE;
    }

    // 默认根据节点数量
    return this.selectByNodeCount(nodeCount);
  }

  /**
   * 基于节点数量选择模式
   * @param nodeCount 节点数量
   * @returns 推荐的协作模式
   */
  private selectByNodeCount(nodeCount: number): CollaborationModeType {
    if (nodeCount < (this.config.minNodesForPeerToPeer ?? 3)) {
      return CollaborationModeType.MASTER_SLAVE;
    }

    if (nodeCount < (this.config.minNodesForHierarchical ?? 5)) {
      return CollaborationModeType.PEER_TO_PEER;
    }

    return CollaborationModeType.HIERARCHICAL;
  }

  /**
   * 计算平均负载
   * @param nodes 节点列表
   * @returns 平均负载（0-1）
   */
  private calculateAverageLoad(nodes: NodeInfo[]): number {
    if (nodes.length === 0) {
      return 0;
    }

    const totalLoad = nodes.reduce((sum, node) => sum + node.load, 0);
    return totalLoad / nodes.length;
  }

  /**
   * 评估模式适用性
   * @param mode 协作模式类型
   * @param nodes 节点列表
   * @param systemStatus 系统状态（可选）
   * @returns 适用性分数（0-1）
   */
  evaluateModeSuitability(
    mode: CollaborationModeType,
    nodes: NodeInfo[],
    systemStatus?: SystemStatus
  ): number {
    const nodeCount = nodes.length;
    let score = 0;

    switch (mode) {
      case CollaborationModeType.MASTER_SLAVE:
        // 主从模式适合小规模、低负载场景
        score = nodeCount >= (this.config.minNodesForMasterSlave ?? 2) ? 0.8 : 0.3;
        if (systemStatus?.averageLoad && systemStatus.averageLoad < 0.5) {
          score += 0.2;
        }
        break;

      case CollaborationModeType.PEER_TO_PEER:
        // 对等模式适合中等规模、高负载场景
        score = nodeCount >= (this.config.minNodesForPeerToPeer ?? 3) ? 0.8 : 0.3;
        if (systemStatus?.averageLoad && systemStatus.averageLoad > 0.5) {
          score += 0.2;
        }
        break;

      case CollaborationModeType.HIERARCHICAL:
        // 层次模式适合大规模、复杂场景
        score = nodeCount >= (this.config.minNodesForHierarchical ?? 5) ? 0.8 : 0.3;
        if (systemStatus?.activeTaskCount && systemStatus.activeTaskCount > 10) {
          score += 0.2;
        }
        break;
    }

    return Math.min(score, 1);
  }
}
