/**
 * 对等协作模式
 *
 * 本模块实现对等协作模式，所有节点地位平等，可以互相通信和共享任务。
 *
 * 【设计初衷】
 * 对等模式适合分布式协作和资源共享的场景：
 * - 所有节点地位平等，无中心节点
 * - 节点可以直接通信和协作
 * - 支持节点动态加入和离开
 *
 * 【主要功能】
 * 1. 节点发现和注册
 * 2. 对等通信和消息传递
 * 3. 任务共享和协作
 * 4. 动态拓扑变化处理
 *
 * 【与其他模块的关系】
 * - 实现 ICollaborationMode 接口
 * - 使用消息传递机制进行节点通信
 * - 动态适应网络拓扑变化
 *
 * @module runtime/coordinator/collaboration/peer_to_peer
 */

import type {
  ICollaborationMode,
  CollaborationModeType,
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
 * 对等模式配置
 */
export interface PeerToPeerConfig {
  /** 最大节点数 */
  maxNodes?: number;
  /** 心跳间隔（毫秒） */
  heartbeatInterval?: number;
  /** 节点超时时间（毫秒） */
  nodeTimeout?: number;
  /** 是否启用自动发现 */
  enableAutoDiscovery?: boolean;
  /** 本节点ID（如果当前节点参与协作） */
  localNodeId?: string;
  /** 邻居节点数量（用于 gossip 协议） */
  gossipFanout?: number;
}

/**
 * 对等节点状态
 */
interface PeerNodeState {
  /** 节点信息 */
  nodeInfo: NodeInfo;
  /** 已分配任务 */
  assignedTasks: Set<string>;
  /** 共享任务 */
  sharedTasks: Set<string>;
  /** 最后活跃时间 */
  lastActive: number;
  /** 邻居节点列表 */
  neighbors: Set<string>;
}

/**
 * 共享任务信息
 */
interface SharedTaskInfo {
  /** 任务ID */
  taskId: string;
  /** 任务数据 */
  task: CollaborationTask;
  /** 持有节点列表 */
  holderNodes: Set<string>;
  /** 执行节点列表 */
  executorNodes: Set<string>;
  /** 创建时间 */
  createdAt: number;
}

/**
 * 对等协作模式类
 */
export class PeerToPeerMode implements ICollaborationMode {
  /** 模式名称 */
  readonly name = 'Peer-to-Peer Collaboration Mode';

  /** 模式类型 */
  readonly type = ModeType.PEER_TO_PEER;

  /** 配置 */
  private readonly config: Required<PeerToPeerConfig>;

  /** 所有对等节点 */
  private readonly peers: Map<string, PeerNodeState> = new Map();

  /** 共享任务列表 */
  private readonly sharedTasks: Map<string, SharedTaskInfo> = new Map();

  /** 事件监听器列表 */
  private readonly listeners: Set<CollaborationEventListener> = new Set();

  /** 是否已初始化 */
  private initialized = false;

  /** 心跳定时器 */
  private heartbeatTimer?: NodeJS.Timeout;

  /** 默认配置 */
  private static readonly DEFAULT_CONFIG: Required<PeerToPeerConfig> = {
    maxNodes: 100,
    heartbeatInterval: 2000,
    nodeTimeout: 10000,
    enableAutoDiscovery: true,
    localNodeId: '',
    gossipFanout: 3
  };

  /**
   * 构造函数
   * @param config 对等模式配置
   */
  constructor(config?: PeerToPeerConfig) {
    this.config = {
      ...PeerToPeerMode.DEFAULT_CONFIG,
      ...config,
      maxNodes: config?.maxNodes ?? PeerToPeerMode.DEFAULT_CONFIG.maxNodes,
      heartbeatInterval: config?.heartbeatInterval ?? PeerToPeerMode.DEFAULT_CONFIG.heartbeatInterval,
      nodeTimeout: config?.nodeTimeout ?? PeerToPeerMode.DEFAULT_CONFIG.nodeTimeout,
      enableAutoDiscovery: config?.enableAutoDiscovery ?? PeerToPeerMode.DEFAULT_CONFIG.enableAutoDiscovery,
      localNodeId: config?.localNodeId ?? PeerToPeerMode.DEFAULT_CONFIG.localNodeId,
      gossipFanout: config?.gossipFanout ?? PeerToPeerMode.DEFAULT_CONFIG.gossipFanout
    };
  }

  /**
   * 初始化对等模式
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // 如果有本地节点ID，将自己添加到对等网络
    if (this.config.localNodeId) {
      const localNode: NodeInfo = {
        id: this.config.localNodeId,
        address: 'localhost',
        port: 0,
        status: NodeStatus.ONLINE,
        capabilities: [],
        load: 0,
        lastHeartbeat: Date.now(),
        metadata: { local: true }
      };

      await this.handleNodeJoin(localNode);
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

    if (this.peers.size === 0) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No peer nodes available'
      };
    }

    // 选择最佳节点执行任务
    const selectedNodes = this.selectPeersForTask(task);

    if (selectedNodes.length === 0) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No suitable nodes found'
      };
    }

    // 创建共享任务信息
    const sharedTask: SharedTaskInfo = {
      taskId: task.id,
      task,
      holderNodes: new Set(selectedNodes),
      executorNodes: new Set([selectedNodes[0]]),
      createdAt: Date.now()
    };

    this.sharedTasks.set(task.id, sharedTask);

    // 更新节点状态
    for (const nodeId of selectedNodes) {
      const peerState = this.peers.get(nodeId);
      if (peerState) {
        peerState.assignedTasks.add(task.id);
        peerState.sharedTasks.add(task.id);
        peerState.lastActive = Date.now();
      }
    }

    this.emitEvent({
      type: 'task_shared',
      data: {
        taskId: task.id,
        holderNodes: selectedNodes,
        executorNode: selectedNodes[0]
      },
      timestamp: Date.now()
    });

    return {
      success: true,
      assignedNodes: selectedNodes
    };
  }

  /**
   * 处理节点故障
   * @param nodeId 故障节点ID
   */
  async handleNodeFailure(nodeId: string): Promise<void> {
    const peerState = this.peers.get(nodeId);
    if (!peerState) {
      return;
    }

    this.emitEvent({
      type: 'peer_failure',
      data: { nodeId },
      timestamp: Date.now()
    });

    // 重新分配该节点的任务
    await this.redistributePeerTasks(nodeId);

    // 从邻居列表中移除
    for (const otherPeer of this.peers.values()) {
      otherPeer.neighbors.delete(nodeId);
    }

    // 移除故障节点
    this.peers.delete(nodeId);
  }

  /**
   * 处理节点加入
   * @param nodeInfo 加入的节点信息
   */
  async handleNodeJoin(nodeInfo: NodeInfo): Promise<void> {
    // 检查是否已达到最大节点数
    if (this.peers.size >= this.config.maxNodes) {
      this.emitEvent({
        type: 'peer_rejected',
        data: {
          nodeId: nodeInfo.id,
          reason: 'Maximum nodes reached'
        },
        timestamp: Date.now()
      });
      return;
    }

    // 如果节点已存在，更新信息
    if (this.peers.has(nodeInfo.id)) {
      const peerState = this.peers.get(nodeInfo.id);
      if (peerState) {
        peerState.nodeInfo = nodeInfo;
        peerState.lastActive = Date.now();
      }
      return;
    }

    // 选择一些邻居节点
    const neighbors = this.selectNeighbors();

    // 创建新的对等节点状态
    const peerState: PeerNodeState = {
      nodeInfo,
      assignedTasks: new Set(),
      sharedTasks: new Set(),
      lastActive: Date.now(),
      neighbors: new Set(neighbors)
    };

    this.peers.set(nodeInfo.id, peerState);

    // 更新邻居关系
    for (const neighborId of neighbors) {
      const neighborState = this.peers.get(neighborId);
      if (neighborState) {
        neighborState.neighbors.add(nodeInfo.id);
      }
    }

    this.emitEvent({
      type: 'peer_joined',
      data: {
        nodeId: nodeInfo.id,
        neighbors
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
      case 'task_assign':
        await this.handleTaskAssign(message);
        break;
      case 'task_complete':
        await this.handleTaskComplete(message);
        break;
      case 'coordination_request':
        await this.handleCoordinationRequest(message);
        break;
      default:
        // gossip 消息传播
        await this.gossipMessage(message);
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
    return {
      mode: this.type,
      initialized: this.initialized,
      nodeCount: this.peers.size,
      activeTasks: this.sharedTasks.size,
      info: {
        peerIds: Array.from(this.peers.keys()),
        totalSharedTasks: this.sharedTasks.size,
        totalConnections: Array.from(this.peers.values()).reduce(
          (sum, peer) => sum + peer.neighbors.size,
          0
        ),
        averageConnections:
          Array.from(this.peers.values()).reduce(
            (sum, peer) => sum + peer.neighbors.size,
            0
          ) / Math.max(this.peers.size, 1)
      }
    };
  }

  /**
   * 关闭对等模式
   */
  async shutdown(): Promise<void> {
    // 清除定时器
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    // 清理状态
    this.peers.clear();
    this.sharedTasks.clear();
    this.initialized = false;

    this.emitEvent({
      type: 'mode_shutdown',
      data: { mode: this.type },
      timestamp: Date.now()
    });
  }

  /**
   * 选择任务执行节点
   * @param task 任务信息
   * @returns 选中的节点ID列表
   */
  private selectPeersForTask(task: CollaborationTask): string[] {
    if (this.peers.size === 0) {
      return [];
    }

    // 获取所有在线节点
    const onlinePeers = Array.from(this.peers.entries()).filter(
      ([, state]) => state.nodeInfo.status === NodeStatus.ONLINE
    );

    if (onlinePeers.length === 0) {
      return [];
    }

    // 根据负载和连接数排序
    const sorted = onlinePeers.sort(([, a], [, b]) => {
      // 优先选择负载低的节点
      if (a.nodeInfo.load !== b.nodeInfo.load) {
        return a.nodeInfo.load - b.nodeInfo.load;
      }
      // 其次选择连接数少的节点
      return a.neighbors.size - b.neighbors.size;
    });

    // 选择第一个节点作为主执行节点
    const primaryNode = sorted[0][0];

    // 选择一些节点作为备份节点
    const backupNodes: string[] = [];
    for (let i = 1; i < Math.min(sorted.length, 4); i++) {
      backupNodes.push(sorted[i][0]);
    }

    return [primaryNode, ...backupNodes];
  }

  /**
   * 选择邻居节点
   * @returns 邻居节点ID列表
   */
  private selectNeighbors(): string[] {
    const peerIds = Array.from(this.peers.keys());
    if (peerIds.length === 0) {
      return [];
    }

    // 随机选择一些节点作为邻居
    const shuffled = peerIds.sort(() => Math.random() - 0.5);
    return shuffled.slice(0, Math.min(this.config.gossipFanout, peerIds.length));
  }

  /**
   * 重新分配节点任务
   * @param nodeId 故障节点ID
   */
  private async redistributePeerTasks(nodeId: string): Promise<void> {
    const peerState = this.peers.get(nodeId);
    if (!peerState) {
      return;
    }

    // 重新分配该节点持有的任务
    for (const taskId of peerState.sharedTasks) {
      const sharedTask = this.sharedTasks.get(taskId);
      if (!sharedTask) {
        continue;
      }

      // 从故障节点移除
      sharedTask.holderNodes.delete(nodeId);
      sharedTask.executorNodes.delete(nodeId);

      // 如果没有持有节点了，删除任务
      if (sharedTask.holderNodes.size === 0) {
        this.sharedTasks.delete(taskId);
        this.emitEvent({
          type: 'task_lost',
          data: { taskId },
          timestamp: Date.now()
        });
        continue;
      }

      // 如果执行节点故障了，选择新的执行节点
      if (sharedTask.executorNodes.size === 0) {
        const newExecutor = Array.from(sharedTask.holderNodes)[0];
        if (newExecutor) {
          sharedTask.executorNodes.add(newExecutor);
        }
      }

      // 添加新的持有节点
      const newHolders = this.selectPeersForTask(sharedTask.task);
      for (const holderId of newHolders) {
        const holderState = this.peers.get(holderId);
        if (holderState) {
          holderState.sharedTasks.add(taskId);
          sharedTask.holderNodes.add(holderId);
        }
      }

      this.emitEvent({
        type: 'task_redistributed',
        data: {
          taskId,
          fromNodeId: nodeId,
          newHolders: Array.from(sharedTask.holderNodes)
        },
        timestamp: Date.now()
      });
    }
  }

  /**
   * 处理心跳消息
   * @param message 心跳消息
   */
  private async handleHeartbeat(message: CollaborationMessage): Promise<void> {
    const peerState = this.peers.get(message.fromNodeId);
    if (peerState) {
      peerState.lastActive = Date.now();
      peerState.nodeInfo.lastHeartbeat = Date.now();
    }
  }

  /**
   * 处理任务分配消息
   * @param message 任务分配消息
   */
  private async handleTaskAssign(message: CollaborationMessage): Promise<void> {
    const data = message.data as {
      taskId: string;
      task: CollaborationTask;
    };

    const peerState = this.peers.get(message.fromNodeId);
    if (peerState) {
      peerState.assignedTasks.add(data.taskId);
      peerState.sharedTasks.add(data.taskId);
    }
  }

  /**
   * 处理任务完成消息
   * @param message 任务完成消息
   */
  private async handleTaskComplete(message: CollaborationMessage): Promise<void> {
    const data = message.data as { taskId: string };

    // 从所有节点移除任务
    for (const peerState of this.peers.values()) {
      peerState.assignedTasks.delete(data.taskId);
      peerState.sharedTasks.delete(data.taskId);
    }

    // 删除共享任务
    this.sharedTasks.delete(data.taskId);

    this.emitEvent({
      type: 'task_completed',
      data: { taskId: data.taskId },
      timestamp: Date.now()
    });
  }

  /**
   * 处理协调请求消息
   * @param message 协调请求消息
   */
  private async handleCoordinationRequest(
    message: CollaborationMessage
  ): Promise<void> {
    // 处理协调请求逻辑
    this.emitEvent({
      type: 'coordination_request',
      data: {
        fromNodeId: message.fromNodeId,
        requestData: message.data
      },
      timestamp: Date.now()
    });
  }

  /**
   * Gossip 消息传播
   * @param message 要传播的消息
   */
  private async gossipMessage(message: CollaborationMessage): Promise<void> {
    const peerState = this.peers.get(this.config.localNodeId);
    if (!peerState) {
      return;
    }

    // 向随机选择的邻居传播消息
    const neighbors = Array.from(peerState.neighbors).slice(
      0,
      this.config.gossipFanout
    );

    for (const neighborId of neighbors) {
      // 这里应该实际发送消息到邻居节点
      // 由于这是简化实现，我们只记录事件
      this.emitEvent({
        type: 'message_gossiped',
        data: {
          messageId: message.id,
          toNodeId: neighborId
        },
        timestamp: Date.now()
      });
    }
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
      for (const [nodeId, peerState] of this.peers) {
        if (now - peerState.lastActive > this.config.nodeTimeout) {
          await this.handleNodeFailure(nodeId);
        }
      }

      // 发送心跳到邻居
      if (this.config.localNodeId) {
        const localPeer = this.peers.get(this.config.localNodeId);
        if (localPeer) {
          for (const neighborId of localPeer.neighbors) {
            // 这里应该实际发送心跳消息
            this.emitEvent({
              type: 'heartbeat_sent',
              data: {
                fromNodeId: this.config.localNodeId,
                toNodeId: neighborId
              },
              timestamp: now
            });
          }
        }
      }
    }, this.config.heartbeatInterval);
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
   * 获取所有对等节点ID
   * @returns 对等节点ID数组
   */
  getPeerIds(): string[] {
    return Array.from(this.peers.keys());
  }

  /**
   * 获取节点的邻居列表
   * @param nodeId 节点ID
   * @returns 邻居节点ID数组
   */
  getNeighbors(nodeId: string): string[] {
    const peerState = this.peers.get(nodeId);
    return peerState ? Array.from(peerState.neighbors) : [];
  }

  /**
   * 获取共享任务信息
   * @param taskId 任务ID
   * @returns 共享任务信息，如果不存在则返回 undefined
   */
  getSharedTask(taskId: string): SharedTaskInfo | undefined {
    return this.sharedTasks.get(taskId);
  }
}
