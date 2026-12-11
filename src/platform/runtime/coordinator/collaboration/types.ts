/**
 * 协作模式类型定义
 *
 * 本模块定义智能体协作模式的核心类型和接口。
 *
 * 【设计初衷】
 * 智能体系统需要支持多种协作模式以适应不同的应用场景：
 * - 主从模式：适合集中式管理和任务分发
 * - 对等模式：适合分布式协作和资源共享
 * - 层次模式：适合复杂的多层组织结构
 *
 * 【主要功能】
 * 1. 定义协作模式接口
 * 2. 提供统一的任务分配和故障处理机制
 * 3. 支持模式间的动态切换
 *
 * 【与其他模块的关系】
 * - 与 TaskScheduler 配合进行任务分配
 * - 与 LoadBalancer 配合选择执行节点
 * - 使用 FailoverManager 处理节点故障
 *
 * @module runtime/coordinator/collaboration/types
 */

/**
 * 协作模式类型
 */
export enum CollaborationModeType {
  /** 主从模式 */
  MASTER_SLAVE = 'master_slave',
  /** 对等模式 */
  PEER_TO_PEER = 'peer_to_peer',
  /** 层次模式 */
  HIERARCHICAL = 'hierarchical'
}

/**
 * 协作模式配置
 */
export interface CollaborationConfig {
  /** 模式类型 */
  type: CollaborationModeType;
  /** 模式特定配置 */
  options: Record<string, unknown>;
}

/**
 * 任务分配结果
 */
export interface AssignmentResult {
  /** 是否成功分配 */
  success: boolean;
  /** 分配的节点ID列表 */
  assignedNodes: string[];
  /** 主节点ID（仅主从模式） */
  masterNodeId?: string;
  /** 分配错误信息 */
  error?: string;
}

/**
 * 协作任务定义
 */
export interface CollaborationTask {
  /** 任务ID */
  id: string;
  /** 任务类型 */
  type: string;
  /** 任务优先级 */
  priority: number;
  /** 任务数据 */
  data: unknown;
  /** 超时时间（毫秒） */
  timeout: number;
  /** 创建时间 */
  createdAt: number;
}

/**
 * 节点信息
 */
export interface NodeInfo {
  /** 节点ID */
  id: string;
  /** 节点地址 */
  address: string;
  /** 节点端口 */
  port: number;
  /** 节点状态 */
  status: NodeStatus;
  /** 节点能力 */
  capabilities: string[];
  /** 节点负载 */
  load: number;
  /** 最后心跳时间 */
  lastHeartbeat: number;
  /** 节点元数据 */
  metadata: Record<string, unknown>;
}

/**
 * 节点状态
 */
export enum NodeStatus {
  /** 在线 */
  ONLINE = 'online',
  /** 离线 */
  OFFLINE = 'offline',
  /** 忙碌 */
  BUSY = 'busy',
  /** 故障 */
  FAILED = 'failed'
}

/**
 * 协作消息类型
 */
export enum CollaborationMessageType {
  /** 任务分配 */
  TASK_ASSIGN = 'task_assign',
  /** 任务完成 */
  TASK_COMPLETE = 'task_complete',
  /** 任务失败 */
  TASK_FAIL = 'task_fail',
  /** 心跳 */
  HEARTBEAT = 'heartbeat',
  /** 节点加入 */
  NODE_JOIN = 'node_join',
  /** 节点离开 */
  NODE_LEAVE = 'node_leave',
  /** 选举请求 */
  ELECTION_REQUEST = 'election_request',
  /** 选举响应 */
  ELECTION_RESPONSE = 'election_response',
  /** 协调请求 */
  COORDINATION_REQUEST = 'coordination_request',
  /** 协调响应 */
  COORDINATION_RESPONSE = 'coordination_response'
}

/**
 * 协作消息
 */
export interface CollaborationMessage {
  /** 消息ID */
  id: string;
  /** 消息类型 */
  type: CollaborationMessageType;
  /** 发送节点ID */
  fromNodeId: string;
  /** 接收节点ID（广播时为空） */
  toNodeId?: string;
  /** 消息数据 */
  data: unknown;
  /** 时间戳 */
  timestamp: number;
  /** 消息优先级 */
  priority: number;
}

/**
 * 协作事件
 */
export interface CollaborationEvent {
  /** 事件类型 */
  type: string;
  /** 事件数据 */
  data: unknown;
  /** 时间戳 */
  timestamp: number;
}

/**
 * 协作事件监听器
 */
export type CollaborationEventListener = (event: CollaborationEvent) => void;

/**
 * 协作模式接口
 *
 * 所有协作模式必须实现此接口
 */
export interface ICollaborationMode {
  /** 模式名称 */
  readonly name: string;

  /** 模式类型 */
  readonly type: CollaborationModeType;

  /**
   * 初始化协作模式
   */
  initialize(): Promise<void>;

  /**
   * 分配任务
   * @param task 要分配的任务
   * @returns 分配结果
   */
  assignTask(task: CollaborationTask): Promise<AssignmentResult>;

  /**
   * 处理节点故障
   * @param nodeId 故障节点ID
   */
  handleNodeFailure(nodeId: string): Promise<void>;

  /**
   * 处理节点加入
   * @param nodeInfo 加入的节点信息
   */
  handleNodeJoin(nodeInfo: NodeInfo): Promise<void>;

  /**
   * 处理节点离开
   * @param nodeId 离开的节点ID
   */
  handleNodeLeave(nodeId: string): Promise<void>;

  /**
   * 处理协作消息
   * @param message 协作消息
   */
  handleMessage(message: CollaborationMessage): Promise<void>;

  /**
   * 添加事件监听器
   * @param listener 事件监听器
   */
  addEventListener(listener: CollaborationEventListener): void;

  /**
   * 移除事件监听器
   * @param listener 事件监听器
   */
  removeEventListener(listener: CollaborationEventListener): void;

  /**
   * 获取当前模式状态
   */
  getStatus(): Promise<CollaborationStatus>;

  /**
   * 关闭协作模式
   */
  shutdown(): Promise<void>;
}

/**
 * 协作状态
 */
export interface CollaborationStatus {
  /** 模式类型 */
  mode: CollaborationModeType;
  /** 是否已初始化 */
  initialized: boolean;
  /** 节点数量 */
  nodeCount: number;
  /** 活跃任务数 */
  activeTasks: number;
  /** 状态信息 */
  info: Record<string, unknown>;
}
