/**
 * 层次协作模式
 *
 * 本模块实现层次协作模式，节点组织成多层树状结构，支持上下级协调。
 *
 * 【设计初衷】
 * 层次模式适合复杂的多层组织结构：
 * - 节点按层级组织，形成树状结构
 * - 上级节点协调下级节点的工作
 * - 支持多级委托和汇总
 * - 适合大规模智能体系统
 *
 * 【主要功能】
 * 1. 层级结构管理
 * 2. 上级节点协调
 * 3. 下级节点管理
 * 4. 层级变更处理
 *
 * 【与其他模块的关系】
 * - 实现 ICollaborationMode 接口
 * - 支持多级任务分解和汇总
 * - 处理层级动态变化
 *
 * @module runtime/coordinator/collaboration/hierarchical
 */

import type {
  ICollaborationMode,
  CollaborationTask,
  AssignmentResult,
  NodeInfo,
  CollaborationMessage,
  CollaborationEvent,
  CollaborationEventListener,
  CollaborationStatus
} from './types.js';
import { CollaborationModeType as ModeType, NodeStatus } from './types.js';

/**
 * 层次模式配置
 */
export interface HierarchicalConfig {
  /** 最大层级深度 */
  maxDepth?: number;
  /** 每层最大节点数 */
  maxNodesPerLevel?: number;
  /** 根节点ID（可选） */
  rootNodeId?: string;
  /** 本节点ID（如果当前节点参与协作） */
  localNodeId?: string;
  /** 是否启用自动层级构建 */
  enableAutoHierarchy?: boolean;
}

/**
 * 层级节点信息
 */
interface HierarchicalNodeInfo {
  /** 节点信息 */
  nodeInfo: NodeInfo;
  /** 节点层级（0 为根节点） */
  level: number;
  /** 父节点ID */
  parentId: string | null;
  /** 子节点ID列表 */
  childrenIds: Set<string>;
  /** 分配的任务 */
  assignedTasks: Set<string>;
  /** 子任务映射 */
  subTasks: Map<string, string[]>; // 父任务ID -> 子任务ID列表
  /** 最后活跃时间 */
  lastActive: number;
}

/**
 * 任务分解信息
 */
interface TaskDecomposition {
  /** 父任务ID */
  parentTaskId: string;
  /** 子任务列表 */
  subTasks: CollaborationTask[];
  /** 分配的节点 */
  assignedNodes: string[];
}

/**
 * 层次协作模式类
 */
export class HierarchicalMode implements ICollaborationMode {
  /** 模式名称 */
  readonly name = 'Hierarchical Collaboration Mode';

  /** 模式类型 */
  readonly type = ModeType.HIERARCHICAL;

  /** 配置 */
  private readonly config: Required<HierarchicalConfig>;

  /** 所有层级节点 */
  private readonly nodes: Map<string, HierarchicalNodeInfo> = new Map();

  /** 根节点ID */
  private rootId: string | null = null;

  /** 事件监听器列表 */
  private readonly listeners: Set<CollaborationEventListener> = new Set();

  /** 任务分解记录 */
  private readonly taskDecompositions: Map<string, TaskDecomposition> =
    new Map();

  /** 是否已初始化 */
  private initialized = false;

  /** 心跳定时器 */
  private heartbeatTimer?: NodeJS.Timeout;

  /** 默认配置 */
  private static readonly DEFAULT_CONFIG: Required<HierarchicalConfig> = {
    maxDepth: 5,
    maxNodesPerLevel: 10,
    rootNodeId: '',
    localNodeId: '',
    enableAutoHierarchy: true
  };

  /**
   * 构造函数
   * @param config 层次模式配置
   */
  constructor(config?: HierarchicalConfig) {
    this.config = {
      ...HierarchicalMode.DEFAULT_CONFIG,
      ...config,
      maxDepth: config?.maxDepth ?? HierarchicalMode.DEFAULT_CONFIG.maxDepth,
      maxNodesPerLevel: config?.maxNodesPerLevel ?? HierarchicalMode.DEFAULT_CONFIG.maxNodesPerLevel,
      rootNodeId: config?.rootNodeId ?? HierarchicalMode.DEFAULT_CONFIG.rootNodeId,
      localNodeId: config?.localNodeId ?? HierarchicalMode.DEFAULT_CONFIG.localNodeId,
      enableAutoHierarchy: config?.enableAutoHierarchy ?? HierarchicalMode.DEFAULT_CONFIG.enableAutoHierarchy
    };
  }

  /**
   * 初始化层次模式
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // 如果指定了根节点，创建根节点
    if (this.config.rootNodeId) {
      await this.ensureRootNode(this.config.rootNodeId);
    }

    // 启动心跳定时器
    this.startHeartbeat();

    this.initialized = true;
    this.emitEvent({
      type: 'mode_initialized',
      data: { mode: this.type },
      timestamp: Date.now()
    });
  }

  /**
   * 分配任务
   * @param task 要分配的任务
   * @returns 分配结果
   */
  async assignTask(task: CollaborationTask): Promise<AssignmentResult> {
    if (!this.initialized) {
      return {
        success: false,
        assignedNodes: [],
        error: 'Mode not initialized'
      };
    }

    if (!this.rootId) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No root node available'
      };
    }

    // 从根节点开始分配任务
    const assignedNodes = await this.assignTaskToNode(task, this.rootId);

    if (assignedNodes.length === 0) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No available nodes'
      };
    }

    this.emitEvent({
      type: 'task_assigned',
      data: {
        taskId: task.id,
        assignedNodes,
        rootId: this.rootId
      },
      timestamp: Date.now()
    });

    return {
      success: true,
      assignedNodes
    };
  }

  /**
   * 处理节点故障
   * @param nodeId 故障节点ID
   */
  async handleNodeFailure(nodeId: string): Promise<void> {
    const nodeInfo = this.nodes.get(nodeId);
    if (!nodeInfo) {
      return;
    }

    this.emitEvent({
      type: 'node_failure',
      data: { nodeId, level: nodeInfo.level },
      timestamp: Date.now()
    });

    // 将子节点重新挂载到父节点或其他节点
    const parentInfo = nodeInfo.parentId
      ? this.nodes.get(nodeInfo.parentId)
      : null;

    const children = Array.from(nodeInfo.childrenIds);

    // 移除故障节点
    this.nodes.delete(nodeId);

    // 如果是根节点故障，需要重新选举根节点
    if (nodeId === this.rootId) {
      await this.rebuildHierarchy();
      return;
    }

    // 重新挂载子节点
    if (parentInfo) {
      parentInfo.childrenIds.delete(nodeId);

      for (const childId of children) {
        const childInfo = this.nodes.get(childId);
        if (childInfo) {
          childInfo.parentId = parentInfo.nodeInfo.id;
          parentInfo.childrenIds.add(childId);
        }
      }
    } else {
      // 如果没有父节点，尝试重建层次结构
      await this.rebuildHierarchy();
    }

    // 重新分配任务
    await this.reassignNodeTasks(nodeId);
  }

  /**
   * 处理节点加入
   * @param nodeInfo 加入的节点信息
   */
  async handleNodeJoin(nodeInfo: NodeInfo): Promise<void> {
    // 如果节点已存在，更新信息
    if (this.nodes.has(nodeInfo.id)) {
      const existingNode = this.nodes.get(nodeInfo.id);
      if (existingNode) {
        existingNode.nodeInfo = nodeInfo;
        existingNode.lastActive = Date.now();
      }
      return;
    }

    // 找到合适的父节点
    const parentId = await this.findParentForNode(nodeInfo);

    // 创建新的层级节点
    const level = parentId
      ? (this.nodes.get(parentId)?.level ?? 0) + 1
      : 0;

    const hierarchicalNode: HierarchicalNodeInfo = {
      nodeInfo,
      level,
      parentId: parentId ?? null,
      childrenIds: new Set(),
      assignedTasks: new Set(),
      subTasks: new Map(),
      lastActive: Date.now()
    };

    this.nodes.set(nodeInfo.id, hierarchicalNode);

    // 如果是根节点
    if (level === 0) {
      if (this.rootId && this.rootId !== nodeInfo.id) {
        // 已有根节点，将旧根节点作为子节点
        const oldRoot = this.nodes.get(this.rootId);
        if (oldRoot) {
          oldRoot.parentId = nodeInfo.id;
          oldRoot.level = 1;
          hierarchicalNode.childrenIds.add(this.rootId);
        }
      }
      this.rootId = nodeInfo.id;
    } else if (parentId) {
      // 添加到父节点的子节点列表
      const parentNode = this.nodes.get(parentId);
      if (parentNode) {
        parentNode.childrenIds.add(nodeInfo.id);
      }
    }

    this.emitEvent({
      type: 'node_joined',
      data: {
        nodeId: nodeInfo.id,
        level,
        parentId
      },
      timestamp: Date.now()
    });
  }

  /**
   * 处理节点离开
   * @param nodeId 离开的节点ID
   */
  async handleNodeLeave(nodeId: string): Promise<void> {
    await this.handleNodeFailure(nodeId);
  }

  /**
   * 处理协作消息
   * @param message 协作消息
   */
  async handleMessage(message: CollaborationMessage): Promise<void> {
    switch (message.type) {
      case 'heartbeat':
        await this.handleHeartbeat(message);
        break;
      case 'coordination_request':
        await this.handleCoordinationRequest(message);
        break;
      case 'coordination_response':
        await this.handleCoordinationResponse(message);
        break;
      case 'task_complete':
        await this.handleTaskComplete(message);
        break;
      default:
        break;
    }
  }

  /**
   * 添加事件监听器
   * @param listener 事件监听器
   */
  addEventListener(listener: CollaborationEventListener): void {
    this.listeners.add(listener);
  }

  /**
   * 移除事件监听器
   * @param listener 事件监听器
   */
  removeEventListener(listener: CollaborationEventListener): void {
    this.listeners.delete(listener);
  }

  /**
   * 获取当前模式状态
   * @returns 协作状态
   */
  async getStatus(): Promise<CollaborationStatus> {
    const levelCounts = new Map<number, number>();

    for (const node of this.nodes.values()) {
      const count = levelCounts.get(node.level) ?? 0;
      levelCounts.set(node.level, count + 1);
    }

    return {
      mode: this.type,
      initialized: this.initialized,
      nodeCount: this.nodes.size,
      activeTasks: Array.from(this.nodes.values()).reduce(
        (sum, node) => sum + node.assignedTasks.size,
        0
      ),
      info: {
        rootId: this.rootId,
        maxLevel: Math.max(...Array.from(levelCounts.keys()), 0),
        levelCounts: Object.fromEntries(levelCounts),
        totalDecompositions: this.taskDecompositions.size
      }
    };
  }

  /**
   * 关闭层次模式
   */
  async shutdown(): Promise<void> {
    // 清除定时器
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    // 清理状态
    this.nodes.clear();
    this.taskDecompositions.clear();
    this.rootId = null;
    this.initialized = false;

    this.emitEvent({
      type: 'mode_shutdown',
      data: { mode: this.type },
      timestamp: Date.now()
    });
  }

  /**
   * 将任务分配给节点
   * @param task 任务
   * @param nodeId 节点ID
   * @returns 分配的节点列表
   */
  private async assignTaskToNode(
    task: CollaborationTask,
    nodeId: string
  ): Promise<string[]> {
    const nodeInfo = this.nodes.get(nodeId);
    if (!nodeInfo) {
      return [];
    }

    // 如果节点没有子节点，直接执行任务
    if (nodeInfo.childrenIds.size === 0) {
      nodeInfo.assignedTasks.add(task.id);
      return [nodeId];
    }

    // 如果有子节点，分解任务
    const subTasks = await this.decomposeTask(task, nodeId);
    const assignedNodes: string[] = [];

    // 将子任务分配给子节点
    const children = Array.from(nodeInfo.childrenIds);
    for (let i = 0; i < subTasks.length; i++) {
      const childNodeId = children[i % children.length];
      const childAssigned = await this.assignTaskToNode(
        subTasks[i],
        childNodeId
      );
      assignedNodes.push(...childAssigned);
    }

    // 记录任务分解
    this.taskDecompositions.set(task.id, {
      parentTaskId: task.id,
      subTasks,
      assignedNodes
    });

    // 更新节点的子任务映射
    nodeInfo.subTasks.set(
      task.id,
      subTasks.map((t) => t.id)
    );

    return assignedNodes.length > 0 ? assignedNodes : [nodeId];
  }

  /**
   * 分解任务
   * @param task 父任务
   * @param nodeId 节点ID
   * @returns 子任务列表
   */
  private async decomposeTask(
    task: CollaborationTask,
    nodeId: string
  ): Promise<CollaborationTask[]> {
    const nodeInfo = this.nodes.get(nodeId);
    if (!nodeInfo || nodeInfo.childrenIds.size === 0) {
      return [task];
    }

    const childCount = nodeInfo.childrenIds.size;
    const subTasks: CollaborationTask[] = [];

    // 简单任务分解：根据子节点数量创建子任务
    for (let i = 0; i < childCount; i++) {
      subTasks.push({
        id: `${task.id}-sub-${i}`,
        type: task.type,
        priority: task.priority,
        data: {
          parentTaskId: task.id,
          subTaskIndex: i,
          totalSubTasks: childCount,
          parentData: task.data
        },
        timeout: task.timeout,
        createdAt: Date.now()
      });
    }

    return subTasks;
  }

  /**
   * 为节点寻找父节点
   * @param nodeInfo 节点信息
   * @returns 父节点ID，如果找不到则返回 null
   */
  private async findParentForNode(
    nodeInfo: NodeInfo
  ): Promise<string | null> {
    if (this.rootId && this.nodes.has(this.rootId)) {
      return this.rootId;
    }

    // 如果没有根节点，返回 null（节点将成为根节点）
    return null;
  }

  /**
   * 确保根节点存在
   * @param nodeId 根节点ID
   */
  private async ensureRootNode(nodeId: string): Promise<void> {
    if (!this.nodes.has(nodeId)) {
      const rootNodeInfo: NodeInfo = {
        id: nodeId,
        address: 'localhost',
        port: 0,
        status: NodeStatus.ONLINE,
        capabilities: ['root'],
        load: 0,
        lastHeartbeat: Date.now(),
        metadata: { root: true }
      };

      await this.handleNodeJoin(rootNodeInfo);
    }
  }

  /**
   * 重建层次结构
   */
  private async rebuildHierarchy(): Promise<void> {
    // 找到最浅层的节点作为新的根节点
    let shallowestNode: { id: string; level: number } | null = null;

    for (const [id, node] of this.nodes) {
      if (!shallowestNode || node.level < shallowestNode.level) {
        shallowestNode = { id, level: node.level };
      }
    }

    if (shallowestNode) {
      this.rootId = shallowestNode.id;
      const rootNode = this.nodes.get(this.rootId);
      if (rootNode) {
        rootNode.level = 0;
        rootNode.parentId = null;
      }

      this.emitEvent({
        type: 'hierarchy_rebuilt',
        data: { newRootId: this.rootId },
        timestamp: Date.now()
      });
    }
  }

  /**
   * 重新分配节点任务
   * @param nodeId 故障节点ID
   */
  private async reassignNodeTasks(nodeId: string): Promise<void> {
    const nodeInfo = this.nodes.get(nodeId);
    if (!nodeInfo) {
      return;
    }

    // 重新分配所有任务
    for (const taskId of nodeInfo.assignedTasks) {
      // 尝试将任务分配给同级节点
      const siblings = this.getSiblings(nodeId);
      if (siblings.length > 0) {
        const siblingId = siblings[0];
        const siblingInfo = this.nodes.get(siblingId);
        if (siblingInfo) {
          siblingInfo.assignedTasks.add(taskId);
        }
      } else {
        // 如果没有同级节点，分配给父节点
        if (nodeInfo.parentId) {
          const parentInfo = this.nodes.get(nodeInfo.parentId);
          if (parentInfo) {
            parentInfo.assignedTasks.add(taskId);
          }
        }
      }
    }
  }

  /**
   * 获取节点的同级节点
   * @param nodeId 节点ID
   * @returns 同级节点ID列表
   */
  private getSiblings(nodeId: string): string[] {
    const nodeInfo = this.nodes.get(nodeId);
    if (!nodeInfo || !nodeInfo.parentId) {
      return [];
    }

    const parentInfo = this.nodes.get(nodeInfo.parentId);
    if (!parentInfo) {
      return [];
    }

    return Array.from(parentInfo.childrenIds).filter((id) => id !== nodeId);
  }

  /**
   * 处理心跳消息
   * @param message 心跳消息
   */
  private async handleHeartbeat(message: CollaborationMessage): Promise<void> {
    const nodeInfo = this.nodes.get(message.fromNodeId);
    if (nodeInfo) {
      nodeInfo.lastActive = Date.now();
      nodeInfo.nodeInfo.lastHeartbeat = Date.now();
    }
  }

  /**
   * 处理协调请求
   * @param message 协调请求消息
   */
  private async handleCoordinationRequest(
    message: CollaborationMessage
  ): Promise<void> {
    const nodeInfo = this.nodes.get(message.fromNodeId);
    if (!nodeInfo) {
      return;
    }

    // 处理协调请求
    this.emitEvent({
      type: 'coordination_request',
      data: {
        fromNodeId: message.fromNodeId,
        fromLevel: nodeInfo.level,
        requestData: message.data
      },
      timestamp: Date.now()
    });

    // 如果是从下级来的请求，上级节点应该协调
    if (nodeInfo.parentId) {
      const parentInfo = this.nodes.get(nodeInfo.parentId);
      if (parentInfo) {
        // 向上级节点发送协调响应
        this.emitEvent({
          type: 'coordination_response',
          data: {
            toNodeId: message.fromNodeId,
            response: 'Coordination approved'
          },
          timestamp: Date.now()
        });
      }
    }
  }

  /**
   * 处理协调响应
   * @param message 协调响应消息
   */
  private async handleCoordinationResponse(
    message: CollaborationMessage
  ): Promise<void> {
    this.emitEvent({
      type: 'coordination_response',
      data: {
        fromNodeId: message.fromNodeId,
        responseData: message.data
      },
      timestamp: Date.now()
    });
  }

  /**
   * 处理任务完成
   * @param message 任务完成消息
   */
  private async handleTaskComplete(message: CollaborationMessage): Promise<void> {
    const data = message.data as { taskId: string };

    // 从节点移除任务
    for (const nodeInfo of this.nodes.values()) {
      nodeInfo.assignedTasks.delete(data.taskId);
    }

    // 检查是否是子任务
    for (const [nodeId, nodeInfo] of this.nodes) {
      for (const [parentTaskId, subTaskIds] of nodeInfo.subTasks) {
        if (subTaskIds.includes(data.taskId)) {
          // 检查是否所有子任务都完成了
          const allCompleted = subTaskIds.every((subTaskId) => {
            for (const node of this.nodes.values()) {
              if (node.assignedTasks.has(subTaskId)) {
                return false;
              }
            }
            return true;
          });

          if (allCompleted) {
            // 所有子任务完成，父任务也完成
            this.emitEvent({
              type: 'parent_task_completed',
              data: { parentTaskId },
              timestamp: Date.now()
            });
          }
          break;
        }
      }
    }

    this.emitEvent({
      type: 'task_completed',
      data: { taskId: data.taskId },
      timestamp: Date.now()
    });
  }

  /**
   * 启动心跳定时器
   */
  private startHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }

    this.heartbeatTimer = setInterval(async () => {
      const now = Date.now();

      // 检查节点超时
      for (const [nodeId, nodeInfo] of this.nodes) {
        if (now - nodeInfo.lastActive > 30000) {
          await this.handleNodeFailure(nodeId);
        }
      }
    }, 10000);
  }

  /**
   * 发射事件
   * @param event 协作事件
   */
  private emitEvent(event: CollaborationEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Error in collaboration event listener:', error);
      }
    }
  }

  /**
   * 获取根节点ID
   * @returns 根节点ID，如果没有则返回 null
   */
  getRootId(): string | null {
    return this.rootId;
  }

  /**
   * 获取节点的子节点列表
   * @param nodeId 节点ID
   * @returns 子节点ID数组
   */
  getChildren(nodeId: string): string[] {
    const nodeInfo = this.nodes.get(nodeId);
    return nodeInfo ? Array.from(nodeInfo.childrenIds) : [];
  }

  /**
   * 获取节点的父节点ID
   * @param nodeId 节点ID
   * @returns 父节点ID，如果没有则返回 null
   */
  getParent(nodeId: string): string | null {
    const nodeInfo = this.nodes.get(nodeId);
    return nodeInfo?.parentId ?? null;
  }

  /**
   * 获取节点的层级
   * @param nodeId 节点ID
   * @returns 节点层级，如果节点不存在则返回 -1
   */
  getNodeLevel(nodeId: string): number {
    const nodeInfo = this.nodes.get(nodeId);
    return nodeInfo ? nodeInfo.level : -1;
  }
}
