/**
 * 协作管理器
 *
 * 本模块提供统一的协作管理接口，协调所有协作模式的工作。
 *
 * 【设计初衷】
 * 协作管理器是智能体协作系统的统一入口：
 * - 管理所有协作模式的注册和切换
 * - 提供统一的任务分配接口
 * - 处理节点加入、离开和故障
 * - 协调协议消息的传递
 *
 * 【主要功能】
 * 1. 协作模式管理
 * 2. 节点管理
 * 3. 任务分配
 * 4. 消息路由
 * 5. 事件通知
 *
 * 【与其他模块的关系】
 * - 对外提供统一的协作管理接口
 * - 内部使用各种协作模式
 * - 使用协议模块处理消息
 *
 * @module runtime/coordinator/collaboration/manager
 */

import type {
  ICollaborationMode,
  CollaborationTask,
  AssignmentResult,
  NodeInfo,
  CollaborationMessage,
  CollaborationEvent,
  CollaborationEventListener,
  CollaborationConfig
} from './types.js';
import { CollaborationModeType, CollaborationMessageType } from './types.js';
import { CollaborationModeRegistry } from './mode_registry.js';
import { CollaborationModeSelector, ModeSelectionStrategy } from './mode_selector.js';
import { CollaborationProtocol, MessagePriority } from './protocol.js';
import { MasterSlaveMode } from './master_slave.js';
import { PeerToPeerMode } from './peer_to_peer.js';
import { HierarchicalMode } from './hierarchical.js';

/**
 * 协作管理器配置
 */
export interface CollaborationManagerConfig {
  /** 初始协作模式 */
  initialMode?: CollaborationModeType;
  /** 本节点ID */
  localNodeId?: string;
  /** 是否启用自动模式选择 */
  enableAutoModeSelection?: boolean;
  /** 协作模式配置映射 */
  modeConfigs?: Map<CollaborationModeType, Record<string, unknown>>;
}

/**
 * 协作管理器类
 */
export class CollaborationManager {
  /** 协作模式注册表 */
  private readonly registry: CollaborationModeRegistry;

  /** 协作模式选择器 */
  private readonly selector: CollaborationModeSelector;

  /** 协作协议 */
  private readonly protocol: CollaborationProtocol;

  /** 配置 */
  private readonly config: Required<CollaborationManagerConfig>;

  /** 事件监听器列表 */
  private readonly listeners: Set<CollaborationEventListener> = new Set();

  /** 是否已初始化 */
  private initialized = false;

  /** 所有节点信息 */
  private readonly nodes: Map<string, NodeInfo> = new Map();

  /**
   * 构造函数
   * @param config 协作管理器配置
   */
  constructor(config?: CollaborationManagerConfig) {
    this.config = {
      initialMode: CollaborationModeType.MASTER_SLAVE,
      localNodeId: '',
      enableAutoModeSelection: true,
      modeConfigs: new Map(),
      ...config
    };

    this.registry = new CollaborationModeRegistry();
    this.selector = new CollaborationModeSelector({
      strategy: this.config.enableAutoModeSelection
        ? ModeSelectionStrategy.AUTOMATIC
        : ModeSelectionStrategy.MANUAL
    });
    this.protocol = new CollaborationProtocol({
      messageTimeout: 30000
    });

    this.registerDefaultModes();
  }

  /**
   * 初始化协作管理器
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // 设置初始协作模式
    if (this.config.initialMode) {
      const mode = this.registry.getMode(this.config.initialMode);
      if (mode) {
        await this.registry.setCurrentMode(this.config.initialMode);
      }
    }

    // 添加协作模式事件监听器
    const currentMode = this.registry.getCurrentMode();
    if (currentMode) {
      currentMode.addEventListener(this.handleModeEvent.bind(this));
    }

    this.initialized = true;
    this.emitEvent({
      type: 'manager_initialized',
      data: { initialMode: this.config.initialMode },
      timestamp: Date.now()
    });
  }

  /**
   * 分配任务
   * @param task 要分配的任务
   * @param mode 指定协作模式（可选）
   * @returns 分配结果
   */
  async assignTask(
    task: CollaborationTask,
    mode?: CollaborationModeType
  ): Promise<AssignmentResult> {
    if (!this.initialized) {
      return {
        success: false,
        assignedNodes: [],
        error: 'CollaborationManager not initialized'
      };
    }

    let targetMode = mode;

    // 如果没有指定模式，使用自动选择
    if (!targetMode && this.config.enableAutoModeSelection) {
      const currentMode = this.registry.getCurrentMode();
      if (currentMode) {
        targetMode = await this.selector.selectMode(
          task,
          Array.from(this.nodes.values()),
          currentMode.type
        );
      }
    }

    // 如果还是没有模式，使用当前模式
    if (!targetMode) {
      const currentMode = this.registry.getCurrentMode();
      targetMode = currentMode?.type;
    }

    if (!targetMode) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No collaboration mode available'
      };
    }

    // 切换到目标模式（如果需要）
    const currentMode = this.registry.getCurrentMode();
    if (currentMode?.type !== targetMode) {
      await this.switchMode(targetMode);
    }

    // 分配任务
    const activeMode = this.registry.getCurrentMode();
    if (!activeMode) {
      return {
        success: false,
        assignedNodes: [],
        error: 'No active collaboration mode'
      };
    }

    const result = await activeMode.assignTask(task);

    // 发送任务分配消息
    if (result.success) {
      const message = this.protocol.createMessage(
        CollaborationMessageType.TASK_ASSIGN,
        this.config.localNodeId || 'manager',
        undefined,
        { taskId: task.id, task, assignedNodes: result.assignedNodes },
        MessagePriority.NORMAL
      );
      this.protocol.sendMessage(message);
    }

    return result;
  }

  /**
   * 处理节点故障
   * @param nodeId 故障节点ID
   */
  async handleNodeFailure(nodeId: string): Promise<void> {
    const activeMode = this.registry.getCurrentMode();
    if (activeMode) {
      await activeMode.handleNodeFailure(nodeId);
    }

    // 从节点列表中移除
    this.nodes.delete(nodeId);

    // 发送节点离开消息
    const message = this.protocol.createMessage(
      CollaborationMessageType.NODE_LEAVE,
      nodeId,
      undefined,
      { nodeId, reason: 'failure' },
      MessagePriority.HIGH
    );
    this.protocol.sendMessage(message);

    this.emitEvent({
      type: 'node_failure',
      data: { nodeId },
      timestamp: Date.now()
    });
  }

  /**
   * 处理节点加入
   * @param nodeInfo 加入的节点信息
   */
  async handleNodeJoin(nodeInfo: NodeInfo): Promise<void> {
    // 添加到节点列表
    this.nodes.set(nodeInfo.id, nodeInfo);

    // 通知当前协作模式
    const activeMode = this.registry.getCurrentMode();
    if (activeMode) {
      await activeMode.handleNodeJoin(nodeInfo);
    }

    // 发送节点加入消息
    const message = this.protocol.createMessage(
      CollaborationMessageType.NODE_JOIN,
      nodeInfo.id,
      undefined,
      { nodeInfo },
      MessagePriority.NORMAL
    );
    this.protocol.sendMessage(message);

    this.emitEvent({
      type: 'node_joined',
      data: { nodeId: nodeInfo.id },
      timestamp: Date.now()
    });
  }

  /**
   * 处理节点离开
   * @param nodeId 离开的节点ID
   */
  async handleNodeLeave(nodeId: string): Promise<void> {
    // 通知当前协作模式
    const activeMode = this.registry.getCurrentMode();
    if (activeMode) {
      await activeMode.handleNodeLeave(nodeId);
    }

    // 从节点列表中移除
    this.nodes.delete(nodeId);

    // 发送节点离开消息
    const message = this.protocol.createMessage(
      CollaborationMessageType.NODE_LEAVE,
      nodeId,
      undefined,
      { nodeId, reason: 'leave' },
      MessagePriority.NORMAL
    );
    this.protocol.sendMessage(message);

    this.emitEvent({
      type: 'node_left',
      data: { nodeId },
      timestamp: Date.now()
    });
  }

  /**
   * 处理协作消息
   * @param message 协作消息
   */
  async handleMessage(message: CollaborationMessage): Promise<void> {
    // 验证消息
    try {
      this.protocol.validateMessage(message);
    } catch (error) {
      this.emitEvent({
        type: 'message_validation_failed',
        data: { messageId: message.id, error },
        timestamp: Date.now()
      });
      return;
    }

    // 路由消息到当前协作模式
    const activeMode = this.registry.getCurrentMode();
    if (activeMode) {
      await activeMode.handleMessage(message);
    }

    // 更新消息状态
    this.protocol.markMessageDelivered(message.id);
    this.protocol.markMessageProcessed(message.id);

    this.emitEvent({
      type: 'message_processed',
      data: { messageId: message.id },
      timestamp: Date.now()
    });
  }

  /**
   * 切换协作模式
   * @param targetMode 目标模式
   * @returns 是否成功切换
   */
  async switchMode(targetMode: CollaborationModeType): Promise<boolean> {
    const currentMode = this.registry.getCurrentMode();

    try {
      if (currentMode) {
        await this.registry.switchMode(currentMode.type, targetMode);
      } else {
        await this.registry.setCurrentMode(targetMode);
      }

      const newMode = this.registry.getCurrentMode();
      if (newMode) {
        newMode.addEventListener(this.handleModeEvent.bind(this));
      }

      this.emitEvent({
        type: 'mode_switched',
        data: {
          from: currentMode?.type,
          to: targetMode
        },
        timestamp: Date.now()
      });

      return true;
    } catch (error) {
      this.emitEvent({
        type: 'mode_switch_failed',
        data: { targetMode, error },
        timestamp: Date.now()
      });
      return false;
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
   * 获取当前协作模式
   * @returns 当前协作模式类型
   */
  getCurrentMode(): CollaborationModeType | null {
    return this.registry.getCurrentMode()?.type ?? null;
  }

  /**
   * 获取所有节点信息
   * @returns 节点信息映射
   */
  getNodes(): Map<string, NodeInfo> {
    return new Map(this.nodes);
  }

  /**
   * 获取节点信息
   * @param nodeId 节点ID
   * @returns 节点信息，如果不存在则返回 undefined
   */
  getNode(nodeId: string): NodeInfo | undefined {
    return this.nodes.get(nodeId);
  }

  /**
   * 获取协作统计信息
   * @returns 统计信息
   */
  async getStats(): Promise<{
    currentMode: CollaborationModeType | null;
    nodeCount: number;
    protocolStats: ReturnType<CollaborationProtocol['getStats']>;
    modeStatus?: Awaited<ReturnType<ICollaborationMode['getStatus']>>;
  }> {
    const currentMode = this.registry.getCurrentMode();
    return {
      currentMode: currentMode?.type ?? null,
      nodeCount: this.nodes.size,
      protocolStats: this.protocol.getStats(),
      modeStatus: currentMode ? await currentMode.getStatus() : undefined
    };
  }

  /**
   * 关闭协作管理器
   */
  async shutdown(): Promise<void> {
    // 关闭当前协作模式
    const currentMode = this.registry.getCurrentMode();
    if (currentMode) {
      await currentMode.shutdown();
    }

    // 清空注册表
    await this.registry.clear();

    // 清理状态
    this.nodes.clear();
    this.initialized = false;

    this.emitEvent({
      type: 'manager_shutdown',
      data: {},
      timestamp: Date.now()
    });
  }

  /**
   * 注册默认协作模式
   */
  private registerDefaultModes(): void {
    // 主从模式
    const masterSlaveConfig = this.config.modeConfigs?.get(CollaborationModeType.MASTER_SLAVE);
    this.registry.registerMode(
      new MasterSlaveMode({
        localNodeId: this.config.localNodeId,
        ...(masterSlaveConfig as Record<string, unknown>)
      })
    );

    // 对等模式
    const peerToPeerConfig = this.config.modeConfigs?.get(CollaborationModeType.PEER_TO_PEER);
    this.registry.registerMode(
      new PeerToPeerMode({
        localNodeId: this.config.localNodeId,
        ...(peerToPeerConfig as Record<string, unknown>)
      })
    );

    // 层次模式
    const hierarchicalConfig = this.config.modeConfigs?.get(CollaborationModeType.HIERARCHICAL);
    this.registry.registerMode(
      new HierarchicalMode({
        localNodeId: this.config.localNodeId,
        ...(hierarchicalConfig as Record<string, unknown>)
      })
    );
  }

  /**
   * 处理协作模式事件
   * @param event 协作事件
   */
  private handleModeEvent(event: CollaborationEvent): void {
    // 转发协作模式事件
    this.emitEvent(event);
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
}
