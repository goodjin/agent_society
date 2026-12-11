/**
 * 主从协作模式
 *
 * 本模块实现主从协作模式，其中一个主节点负责任务分发和协调，
 * 多个从节点负责执行任务。
 *
 * 【设计初衷】
 * 主从模式适合集中式管理和任务分发的场景：
 * - 主节点负责任务分配和协调
 * - 从节点执行任务并返回结果
 * - 主节点故障时触发选举产生新主节点
 *
 * 【主要功能】
 * 1. 主节点选举和管理
 * 2. 从节点注册和管理
 * 3. 任务分发和结果收集
 * 4. 主节点故障处理
 *
 * 【与其他模块的关系】
 * - 实现 ICollaborationMode 接口
 * - 使用 TaskScheduler 进行任务调度
 * - 使用 FailoverManager 处理故障
 *
 * @module runtime/coordinator/collaboration/master_slave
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
 * 主从模式配置
 */
export interface MasterSlaveConfig {
  /** 选举超时时间（毫秒） */
  electionTimeout?: number;
  /** 心跳间隔（毫秒） */
  heartbeatInterval?: number;
  /** 主节点最大连续失败次数 */
  maxMasterFailures?: number;
  /** 是否启用自动选举 */
  enableAutoElection?: boolean;
  /** 本节点ID（如果当前节点参与协作） */
  localNodeId?: string;
}

/**
 * 主节点信息
 */
interface MasterNodeInfo {
  /** 主节点ID */
  nodeId: string;
  /** 任期编号 */
  term: number;
  /** 选举时间 */
  electedAt: number;
  /** 最后心跳时间 */
  lastHeartbeat: number;
}

/**
 * 从节点状态
 */
interface SlaveNodeState {
  /** 节点信息 */
  nodeInfo: NodeInfo;
  /** 分配的任务数 */
  assignedTasks: number;
  /** 完成的任务数 */
  completedTasks: number;
  /** 最后活跃时间 */
  lastActive: number;
}

/**
 * 任务分配记录
 */
interface TaskAssignment {
  /** 任务ID */
  taskId: string;
  /** 分配的从节点ID */
  slaveNodeId: string;
  /** 分配时间 */
  assignedAt: number;
  /** 任务状态 */
  status: 'pending' | 'running' | 'completed' | 'failed';
}

/**
 * 主从协作模式类
 */
export class MasterSlaveMode implements ICollaborationMode {
  /** 模式名称 */
  readonly name = 'Master-Slave Collaboration Mode';

  /** 模式类型 */
  readonly type = ModeType.MASTER_SLAVE;

  /** 配置 */
  private readonly config: Required<MasterSlaveConfig>;

  /** 主节点信息 */
  private master: MasterNodeInfo | null = null;

  /** 从节点列表 */
  private readonly slaves: Map<string, SlaveNodeState> = new Map();

  /** 事件监听器列表 */
  private readonly listeners: Set<CollaborationEventListener> = new Set();

  /** 任务分配记录 */
  private readonly taskAssignments: Map<string, TaskAssignment> = new Map();

  /** 是否已初始化 */
  private initialized = false;

  /** 心跳定时器 */
  private heartbeatTimer?: NodeJS.Timeout;

  /** 选举定时器 */
  private electionTimer?: NodeJS.Timeout;

  /** 默认配置 */
  private static readonly DEFAULT_CONFIG: Required<MasterSlaveConfig> = {
    electionTimeout: 5000,
    heartbeatInterval: 1000,
    maxMasterFailures: 3,
    enableAutoElection: true,
    localNodeId: ''
  };

  /**
   * 构造函数
   * @param config 主从模式配置
   */
  constructor(config?: MasterSlaveConfig) {
    this.config = {
      ...MasterSlaveMode.DEFAULT_CONFIG,
      ...config,
      electionTimeout: config?.electionTimeout ?? MasterSlaveMode.DEFAULT_CONFIG.electionTimeout,
      heartbeatInterval: config?.heartbeatInterval ?? MasterSlaveMode.DEFAULT_CONFIG.heartbeatInterval,
      maxMasterFailures: config?.maxMasterFailures ?? MasterSlaveMode.DEFAULT_CONFIG.maxMasterFailures,
      enableAutoElection: config?.enableAutoElection ?? MasterSlaveMode.DEFAULT_CONFIG.enableAutoElection,
      localNodeId: config?.localNodeId ?? MasterSlaveMode.DEFAULT_CONFIG.localNodeId
    };
  }

  /**
   * 初始化主从模式
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // 如果启用了自动选举且有本地节点ID，触发选举
    if (this.config.enableAutoElection && this.config.localNodeId) {
      await this.startElection();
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

    // 如果没有主节点，触发选举
    if (!this.master) {
      await this.startElection();
    }

    if (!this.master) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No master node available'
      };
    }

    // 选择负载最低的从节点
    const slaveNode = this.selectBestSlave();
    if (!slaveNode) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No available slave nodes'
      };
    }

    // 记录任务分配
    this.taskAssignments.set(task.id, {
      taskId: task.id,
      slaveNodeId: slaveNode.nodeInfo.id,
      assignedAt: Date.now(),
      status: 'pending'
    });

    // 更新从节点状态
    const slaveState = this.slaves.get(slaveNode.nodeInfo.id);
    if (slaveState) {
      slaveState.assignedTasks++;
      slaveState.lastActive = Date.now();
    }

    this.emitEvent({
      type: 'task_assigned',
      data: {
        taskId: task.id,
        slaveNodeId: slaveNode.nodeInfo.id,
        masterNodeId: this.master.nodeId
      },
      timestamp: Date.now()
    });

    return {
      success: true,
      assignedNodes: [slaveNode.nodeInfo.id],
      masterNodeId: this.master.nodeId
    };
  }

  /**
   * 处理节点故障
   * @param nodeId 故障节点ID
   */
  async handleNodeFailure(nodeId: string): Promise<void> {
    // 检查是否是主节点故障
    if (this.master?.nodeId === nodeId) {
      this.emitEvent({
        type: 'master_failure',
        data: { nodeId },
        timestamp: Date.now()
      });

      // 清除主节点
      this.master = null;

      // 触发重新选举
      if (this.config.enableAutoElection) {
        await this.startElection();
      }
      return;
    }

    // 从节点故障
    const slaveState = this.slaves.get(nodeId);
    if (slaveState) {
      this.emitEvent({
        type: 'slave_failure',
        data: { nodeId },
        timestamp: Date.now()
      });

      // 重新分配该节点的任务
      await this.reassignSlaveTasks(nodeId);

      // 移除故障节点
      this.slaves.delete(nodeId);
    }
  }

  /**
   * 处理节点加入
   * @param nodeInfo 加入的节点信息
   */
  async handleNodeJoin(nodeInfo: NodeInfo): Promise<void> {
    // 如果是主节点加入
    if (this.master?.nodeId === nodeInfo.id) {
      this.master.lastHeartbeat = Date.now();
      return;
    }

    // 从节点加入
    if (!this.slaves.has(nodeInfo.id)) {
      this.slaves.set(nodeInfo.id, {
        nodeInfo,
        assignedTasks: 0,
        completedTasks: 0,
        lastActive: Date.now()
      });

      this.emitEvent({
        type: 'slave_joined',
        data: { nodeId: nodeInfo.id },
        timestamp: Date.now()
      });
    }
  }

  /**
   * 处理节点离开
   * @param nodeId 离开的节点ID
   */
  async handleNodeLeave(nodeId: string): Promise<void> {
    // 主节点离开
    if (this.master?.nodeId === nodeId) {
      this.master = null;
      if (this.config.enableAutoElection) {
        await this.startElection();
      }
      return;
    }

    // 从节点离开
    const slaveState = this.slaves.get(nodeId);
    if (slaveState) {
      await this.reassignSlaveTasks(nodeId);
      this.slaves.delete(nodeId);
    }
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
      case 'election_request':
        await this.handleElectionRequest(message);
        break;
      case 'election_response':
        await this.handleElectionResponse(message);
        break;
      case 'task_complete':
        await this.handleTaskComplete(message);
        break;
      case 'task_fail':
        await this.handleTaskFail(message);
        break;
      default:
        // 忽略未知消息类型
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
      nodeCount: this.slaves.size + (this.master ? 1 : 0),
      activeTasks: this.taskAssignments.size,
      info: {
        masterNodeId: this.master?.nodeId,
        masterTerm: this.master?.term,
        slaveCount: this.slaves.size,
        totalAssignedTasks: Array.from(this.slaves.values()).reduce(
          (sum, s) => sum + s.assignedTasks,
          0
        ),
        totalCompletedTasks: Array.from(this.slaves.values()).reduce(
          (sum, s) => sum + s.completedTasks,
          0
        )
      }
    };
  }

  /**
   * 关闭主从模式
   */
  async shutdown(): Promise<void> {
    // 清除定时器
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    if (this.electionTimer) {
      clearTimeout(this.electionTimer);
      this.electionTimer = undefined;
    }

    // 清理状态
    this.master = null;
    this.slaves.clear();
    this.taskAssignments.clear();
    this.initialized = false;

    this.emitEvent({
      type: 'mode_shutdown',
      data: { mode: this.type },
      timestamp: Date.now()
    });
  }

  /**
   * 选择最佳从节点
   * @returns 最佳从节点状态
   */
  private selectBestSlave(): SlaveNodeState | null {
    if (this.slaves.size === 0) {
      return null;
    }

    // 选择分配任务数最少的从节点
    let bestSlave: SlaveNodeState | null = null;
    let minTasks = Infinity;

    for (const slave of this.slaves.values()) {
      if (
        slave.nodeInfo.status === NodeStatus.ONLINE &&
        slave.assignedTasks < minTasks
      ) {
        minTasks = slave.assignedTasks;
        bestSlave = slave;
      }
    }

    return bestSlave;
  }

  /**
   * 重新分配从节点任务
   * @param slaveNodeId 故障从节点ID
   */
  private async reassignSlaveTasks(slaveNodeId: string): Promise<void> {
    // 找到该节点的所有任务
    const tasksToReassign: string[] = [];
    for (const [taskId, assignment] of this.taskAssignments) {
      if (assignment.slaveNodeId === slaveNodeId) {
        tasksToReassign.push(taskId);
      }
    }

    // 重新分配任务
    for (const taskId of tasksToReassign) {
      const newSlave = this.selectBestSlave();
      if (newSlave) {
        const assignment = this.taskAssignments.get(taskId);
        if (assignment) {
          assignment.slaveNodeId = newSlave.nodeInfo.id;
          assignment.assignedAt = Date.now();

          const oldSlave = this.slaves.get(slaveNodeId);
          if (oldSlave) {
            oldSlave.assignedTasks--;
          }

          const newSlaveState = this.slaves.get(newSlave.nodeInfo.id);
          if (newSlaveState) {
            newSlaveState.assignedTasks++;
          }

          this.emitEvent({
            type: 'task_reassigned',
            data: {
              taskId,
              fromNodeId: slaveNodeId,
              toNodeId: newSlave.nodeInfo.id
            },
            timestamp: Date.now()
          });
        }
      }
    }
  }

  /**
   * 开始选举
   */
  private async startElection(): Promise<void> {
    if (!this.config.localNodeId) {
      return;
    }

    // 如果已经有主节点且心跳正常，不进行选举
    if (this.master && Date.now() - this.master.lastHeartbeat < this.config.electionTimeout) {
      return;
    }

    // 创建新的选举定时器
    if (this.electionTimer) {
      clearTimeout(this.electionTimer);
    }

    this.electionTimer = setTimeout(async () => {
      // 自己成为主节点
      this.master = {
        nodeId: this.config.localNodeId,
        term: (this.master?.term ?? 0) + 1,
        electedAt: Date.now(),
        lastHeartbeat: Date.now()
      };

      this.emitEvent({
        type: 'master_elected',
        data: {
          masterNodeId: this.master.nodeId,
          term: this.master.term
        },
        timestamp: Date.now()
      });
    }, Math.random() * this.config.electionTimeout);
  }

  /**
   * 处理心跳消息
   * @param message 心跳消息
   */
  private async handleHeartbeat(message: CollaborationMessage): Promise<void> {
    if (this.master?.nodeId === message.fromNodeId) {
      this.master.lastHeartbeat = Date.now();
    }
  }

  /**
   * 处理选举请求
   * @param message 选举请求消息
   */
  private async handleElectionRequest(message: CollaborationMessage): Promise<void> {
    // 如果自己是主节点，拒绝请求
    if (this.master?.nodeId === this.config.localNodeId) {
      this.emitEvent({
        type: 'election_response',
        data: {
          accepted: false,
          currentMaster: this.master.nodeId
        },
        timestamp: Date.now()
      });
    }
  }

  /**
   * 处理选举响应
   * @param message 选举响应消息
   */
  private async handleElectionResponse(message: CollaborationMessage): Promise<void> {
    // 处理选举响应逻辑
    const data = message.data as { accepted: boolean; currentMaster?: string };
    if (data.accepted && data.currentMaster) {
      this.master = {
        nodeId: data.currentMaster,
        term: this.master?.term ?? 0,
        electedAt: Date.now(),
        lastHeartbeat: Date.now()
      };
    }
  }

  /**
   * 处理任务完成
   * @param message 任务完成消息
   */
  private async handleTaskComplete(message: CollaborationMessage): Promise<void> {
    const data = message.data as { taskId: string };
    const assignment = this.taskAssignments.get(data.taskId);

    if (assignment) {
      assignment.status = 'completed';

      const slaveState = this.slaves.get(assignment.slaveNodeId);
      if (slaveState) {
        slaveState.assignedTasks--;
        slaveState.completedTasks++;
      }

      this.emitEvent({
        type: 'task_completed',
        data: { taskId: data.taskId },
        timestamp: Date.now()
      });
    }
  }

  /**
   * 处理任务失败
   * @param message 任务失败消息
   */
  private async handleTaskFail(message: CollaborationMessage): Promise<void> {
    const data = message.data as { taskId: string; error?: string };
    const assignment = this.taskAssignments.get(data.taskId);

    if (assignment) {
      const slaveState = this.slaves.get(assignment.slaveNodeId);
      if (slaveState) {
        slaveState.assignedTasks--;
      }

      // 重新分配任务
      const newSlave = this.selectBestSlave();
      if (newSlave) {
        assignment.slaveNodeId = newSlave.nodeInfo.id;
        assignment.assignedAt = Date.now();
        assignment.status = 'pending';

        const newSlaveState = this.slaves.get(newSlave.nodeInfo.id);
        if (newSlaveState) {
          newSlaveState.assignedTasks++;
        }
      }

      this.emitEvent({
        type: 'task_failed',
        data: { taskId: data.taskId, error: data.error },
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
      // 检查主节点心跳
      if (
        this.master &&
        Date.now() - this.master.lastHeartbeat > this.config.electionTimeout
      ) {
        this.emitEvent({
          type: 'master_timeout',
          data: { masterNodeId: this.master.nodeId },
          timestamp: Date.now()
        });

        this.master = null;

        if (this.config.enableAutoElection) {
          await this.startElection();
        }
      }

      // 检查从节点心跳
      const now = Date.now();
      for (const [nodeId, slaveState] of this.slaves) {
        if (now - slaveState.lastActive > this.config.electionTimeout) {
          await this.handleNodeFailure(nodeId);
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
        // 忽略监听器错误
        console.error('Error in collaboration event listener:', error);
      }
    }
  }

  /**
   * 获取主节点ID
   * @returns 主节点ID，如果没有则返回 null
   */
  getMasterNodeId(): string | null {
    return this.master?.nodeId ?? null;
  }

  /**
   * 获取所有从节点ID
   * @returns 从节点ID数组
   */
  getSlaveNodeIds(): string[] {
    return Array.from(this.slaves.keys());
  }

  /**
   * 检查是否是主节点
   * @returns 是否是主节点
   */
  isMaster(): boolean {
    return this.master?.nodeId === this.config.localNodeId;
  }
}
