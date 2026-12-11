/**
 * 协作协议模块
 *
 * 本模块实现协作协议，定义消息格式、路由、验证和冲突处理机制。
 *
 * 【设计初衷】
 * 协作协议是智能体之间通信的基础：
 * - 统一的消息格式确保互操作性
 * - 消息路由确保消息到达正确的接收者
 * - 协议验证确保消息的合法性
 * - 冲突处理解决协作中的竞争条件
 *
 * 【主要功能】
 * 1. 消息格式定义和序列化
 * 2. 消息路由和转发
 * 3. 协议验证和错误处理
 * 4. 冲突检测和解决
 *
 * 【与其他模块的关系】
 * - 被所有协作模式使用
 * - 提供统一的通信接口
 * - 处理协议层的问题
 *
 * @module runtime/coordinator/collaboration/protocol
 */

import type {
  CollaborationMessage
} from './types.js';
import { CollaborationMessageType } from './types.js';

/**
 * 消息优先级
 */
export enum MessagePriority {
  /** 低优先级 */
  LOW = 1,
  /** 正常优先级 */
  NORMAL = 5,
  /** 高优先级 */
  HIGH = 10,
  /** 紧急优先级 */
  URGENT = 20
}

/**
 * 消息状态
 */
export enum MessageStatus {
  /** 待发送 */
  PENDING = 'pending',
  /** 已发送 */
  SENT = 'sent',
  /** 已送达 */
  DELIVERED = 'delivered',
  /** 已处理 */
  PROCESSED = 'processed',
  /** 失败 */
  FAILED = 'failed',
  /** 超时 */
  TIMEOUT = 'timeout'
}

/**
 * 协议版本
 */
export const PROTOCOL_VERSION = '1.0.0';

/**
 * 协议错误类型
 */
export enum ProtocolErrorType {
  /** 无效消息格式 */
  INVALID_FORMAT = 'invalid_format',
  /** 未知消息类型 */
  UNKNOWN_TYPE = 'unknown_type',
  /** 缺少必需字段 */
  MISSING_FIELD = 'missing_field',
  /** 版本不匹配 */
  VERSION_MISMATCH = 'version_mismatch',
  /** 验证失败 */
  VALIDATION_FAILED = 'validation_failed',
  /** 冲突 */
  CONFLICT = 'conflict',
  /** 路由失败 */
  ROUTING_FAILED = 'routing_failed'
}

/**
 * 协议错误
 */
export class ProtocolError extends Error {
  /** 错误类型 */
  readonly type: ProtocolErrorType;

  /** 消息ID */
  readonly messageId?: string;

  constructor(
    type: ProtocolErrorType,
    message: string,
    messageId?: string
  ) {
    super(message);
    this.name = 'ProtocolError';
    this.type = type;
    this.messageId = messageId;
  }
}

/**
 * 消息路由信息
 */
export interface MessageRoute {
  /** 源节点ID */
  fromNodeId: string;
  /** 目标节点ID */
  toNodeId: string;
  /** 中间节点列表 */
  intermediateNodes: string[];
  /** 跳数 */
  hops: number;
}

/**
 * 消息验证规则
 */
export interface ValidationRule {
  /** 字段名 */
  field: string;
  /** 是否必需 */
  required?: boolean;
  /** 类型检查 */
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  /** 验证函数 */
  validate?: (value: unknown) => boolean;
  /** 错误消息 */
  errorMessage?: string;
}

/**
 * 冲突解决策略
 */
export enum ConflictResolutionStrategy {
  /** 先到先得 */
  FIRST_COME_FIRST_SERVED = 'first_come_first_served',
  /** 后到先得 */
  LAST_COME_FIRST_SERVED = 'last_come_first_served',
  /** 基于优先级 */
  PRIORITY_BASED = 'priority_based',
  /** 基于时间戳 */
  TIMESTAMP_BASED = 'timestamp_based',
  /** 自定义策略 */
  CUSTOM = 'custom'
}

/**
 * 协作协议管理器类
 */
export class CollaborationProtocol {
  /** 协议版本 */
  readonly version = PROTOCOL_VERSION;

  /** 消息ID计数器 */
  private messageIdCounter = 0;

  /** 待发送消息队列 */
  private readonly pendingMessages: Map<string, CollaborationMessage> =
    new Map();

  /** 已发送消息记录 */
  private readonly sentMessages: Map<
    string,
    { message: CollaborationMessage; status: MessageStatus; sentAt: number }
  > = new Map();

  /** 消息路由表 */
  private readonly routingTable: Map<string, string[]> = new Map();

  /** 冲突解决策略 */
  private readonly conflictStrategy: ConflictResolutionStrategy;

  /** 自定义冲突解决函数 */
  private readonly customConflictResolver?: (
    messages: CollaborationMessage[]
  ) => CollaborationMessage | null;

  /** 消息超时时间（毫秒） */
  private readonly messageTimeout: number;

  /** 验证规则映射 */
  private readonly validationRules: Map<CollaborationMessageType, ValidationRule[]> =
    new Map();

  /**
   * 构造函数
   * @param options 协议选项
   */
  constructor(options?: {
    conflictStrategy?: ConflictResolutionStrategy;
    customConflictResolver?: (
      messages: CollaborationMessage[]
    ) => CollaborationMessage | null;
    messageTimeout?: number;
  }) {
    this.conflictStrategy =
      options?.conflictStrategy ?? ConflictResolutionStrategy.PRIORITY_BASED;
    this.customConflictResolver = options?.customConflictResolver;
    this.messageTimeout = options?.messageTimeout ?? 30000;

    this.initializeValidationRules();
  }

  /**
   * 创建协作消息
   * @param type 消息类型
   * @param fromNodeId 发送节点ID
   * @param toNodeId 接收节点ID（可选）
   * @param data 消息数据
   * @param priority 消息优先级（可选）
   * @returns 协作消息
   */
  createMessage(
    type: CollaborationMessageType,
    fromNodeId: string,
    toNodeId: string | undefined,
    data: unknown,
    priority: number = MessagePriority.NORMAL
  ): CollaborationMessage {
    return {
      id: this.generateMessageId(),
      type,
      fromNodeId,
      toNodeId,
      data,
      timestamp: Date.now(),
      priority
    };
  }

  /**
   * 验证消息
   * @param message 协作消息
   * @throws ProtocolError 如果消息无效
   */
  validateMessage(message: CollaborationMessage): void {
    // 检查必需字段
    if (!message.id) {
      throw new ProtocolError(
        ProtocolErrorType.MISSING_FIELD,
        'Message ID is required',
        message.id
      );
    }

    if (!message.type) {
      throw new ProtocolError(
        ProtocolErrorType.MISSING_FIELD,
        'Message type is required',
        message.id
      );
    }

    if (!message.fromNodeId) {
      throw new ProtocolError(
        ProtocolErrorType.MISSING_FIELD,
        'From node ID is required',
        message.id
      );
    }

    if (!message.timestamp) {
      throw new ProtocolError(
        ProtocolErrorType.MISSING_FIELD,
        'Timestamp is required',
        message.id
      );
    }

    // 检查消息类型是否有效
    const validTypes: CollaborationMessageType[] = [
      CollaborationMessageType.TASK_ASSIGN,
      CollaborationMessageType.TASK_COMPLETE,
      CollaborationMessageType.TASK_FAIL,
      CollaborationMessageType.HEARTBEAT,
      CollaborationMessageType.NODE_JOIN,
      CollaborationMessageType.NODE_LEAVE,
      CollaborationMessageType.ELECTION_REQUEST,
      CollaborationMessageType.ELECTION_RESPONSE,
      CollaborationMessageType.COORDINATION_REQUEST,
      CollaborationMessageType.COORDINATION_RESPONSE
    ];

    if (!validTypes.includes(message.type)) {
      throw new ProtocolError(
        ProtocolErrorType.UNKNOWN_TYPE,
        `Unknown message type: ${message.type}`,
        message.id
      );
    }

    // 应用特定消息类型的验证规则
    const rules = this.validationRules.get(message.type);
    if (rules) {
      for (const rule of rules) {
        this.applyValidationRule(message, rule);
      }
    }
  }

  /**
   * 序列化消息
   * @param message 协作消息
   * @returns 序列化后的消息字符串
   */
  serializeMessage(message: CollaborationMessage): string {
    try {
      return JSON.stringify(message);
    } catch (error) {
      throw new ProtocolError(
        ProtocolErrorType.INVALID_FORMAT,
        `Failed to serialize message: ${error}`,
        message.id
      );
    }
  }

  /**
   * 反序列化消息
   * @param serialized 序列化的消息字符串
   * @returns 协作消息
   * @throws ProtocolError 如果反序列化失败
   */
  deserializeMessage(serialized: string): CollaborationMessage {
    try {
      const message = JSON.parse(serialized) as CollaborationMessage;
      this.validateMessage(message);
      return message;
    } catch (error) {
      if (error instanceof ProtocolError) {
        throw error;
      }
      throw new ProtocolError(
        ProtocolErrorType.INVALID_FORMAT,
        `Failed to deserialize message: ${error}`
      );
    }
  }

  /**
   * 计算消息路由
   * @param message 协作消息
   * @returns 消息路由信息
   */
  calculateRoute(message: CollaborationMessage): MessageRoute {
    if (!message.toNodeId) {
      throw new ProtocolError(
        ProtocolErrorType.ROUTING_FAILED,
        'Cannot calculate route for broadcast message',
        message.id
      );
    }

    const intermediateNodes: string[] = [];

    // 简化的路由算法：直接查找路由表
    const route = this.routingTable.get(message.toNodeId);
    if (route) {
      intermediateNodes.push(...route);
    }

    return {
      fromNodeId: message.fromNodeId,
      toNodeId: message.toNodeId,
      intermediateNodes,
      hops: intermediateNodes.length + 1
    };
  }

  /**
   * 更新路由表
   * @param nodeId 节点ID
   * @param path 路径
   */
  updateRoutingTable(nodeId: string, path: string[]): void {
    this.routingTable.set(nodeId, path);
  }

  /**
   * 处理消息冲突
   * @param messages 冲突的消息列表
   * @returns 解决冲突后的消息，如果没有冲突则返回 null
   */
  resolveConflict(messages: CollaborationMessage[]): CollaborationMessage | null {
    if (messages.length === 0) {
      return null;
    }

    if (messages.length === 1) {
      return messages[0];
    }

    // 使用自定义冲突解决器
    if (this.customConflictResolver) {
      return this.customConflictResolver(messages);
    }

    // 使用预设策略
    switch (this.conflictStrategy) {
      case ConflictResolutionStrategy.FIRST_COME_FIRST_SERVED:
        return messages.reduce((oldest, current) =>
          current.timestamp < oldest.timestamp ? current : oldest
        );

      case ConflictResolutionStrategy.LAST_COME_FIRST_SERVED:
        return messages.reduce((newest, current) =>
          current.timestamp > newest.timestamp ? current : newest
        );

      case ConflictResolutionStrategy.PRIORITY_BASED:
        return messages.reduce((highest, current) =>
          current.priority > highest.priority ? current : highest
        );

      case ConflictResolutionStrategy.TIMESTAMP_BASED:
        return messages.reduce((latest, current) =>
          current.timestamp > latest.timestamp ? current : latest
        );

      default:
        return messages[0];
    }
  }

  /**
   * 检测消息冲突
   * @param message 新消息
   * @param existingMessages 现有消息列表
   * @returns 是否存在冲突
   */
  detectConflict(
    message: CollaborationMessage,
    existingMessages: CollaborationMessage[]
  ): boolean {
    // 检查是否有相同ID的消息
    const sameId = existingMessages.find((m) => m.id === message.id);
    if (sameId) {
      return true;
    }

    // 检查是否有冲突的操作（例如同时修改同一个任务）
    if (message.type === CollaborationMessageType.TASK_ASSIGN) {
      const conflictingTask = existingMessages.find(
        (m) =>
          m.type === CollaborationMessageType.TASK_ASSIGN &&
          (m.data as { taskId: string }).taskId ===
            (message.data as { taskId: string }).taskId &&
          m.fromNodeId !== message.fromNodeId
      );
      if (conflictingTask) {
        return true;
      }
    }

    return false;
  }

  /**
   * 发送消息
   * @param message 协作消息
   * @returns 是否成功加入发送队列
   */
  sendMessage(message: CollaborationMessage): boolean {
    try {
      // 验证消息
      this.validateMessage(message);

      // 加入待发送队列
      this.pendingMessages.set(message.id, message);

      // 记录已发送消息
      this.sentMessages.set(message.id, {
        message,
        status: MessageStatus.PENDING,
        sentAt: Date.now()
      });

      return true;
    } catch (error) {
      if (error instanceof ProtocolError) {
        console.error(`Protocol error sending message: ${error.message}`);
      }
      return false;
    }
  }

  /**
   * 获取待发送消息
   * @returns 待发送消息列表
   */
  getPendingMessages(): CollaborationMessage[] {
    return Array.from(this.pendingMessages.values());
  }

  /**
   * 标记消息为已发送
   * @param messageId 消息ID
   */
  markMessageSent(messageId: string): void {
    const record = this.sentMessages.get(messageId);
    if (record) {
      record.status = MessageStatus.SENT;
      this.pendingMessages.delete(messageId);
    }
  }

  /**
   * 标记消息为已送达
   * @param messageId 消息ID
   */
  markMessageDelivered(messageId: string): void {
    const record = this.sentMessages.get(messageId);
    if (record) {
      record.status = MessageStatus.DELIVERED;
    }
  }

  /**
   * 标记消息为已处理
   * @param messageId 消息ID
   */
  markMessageProcessed(messageId: string): void {
    const record = this.sentMessages.get(messageId);
    if (record) {
      record.status = MessageStatus.PROCESSED;
    }
  }

  /**
   * 标记消息为失败
   * @param messageId 消息ID
   */
  markMessageFailed(messageId: string): void {
    const record = this.sentMessages.get(messageId);
    if (record) {
      record.status = MessageStatus.FAILED;
      this.pendingMessages.delete(messageId);
    }
  }

  /**
   * 清理超时消息
   * @returns 清理的消息数量
   */
  cleanupTimeoutMessages(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [messageId, record] of this.sentMessages) {
      if (
        record.status !== MessageStatus.PROCESSED &&
        now - record.sentAt > this.messageTimeout
      ) {
        record.status = MessageStatus.TIMEOUT;
        this.pendingMessages.delete(messageId);
        cleaned++;
      }
    }

    return cleaned;
  }

  /**
   * 获取消息状态
   * @param messageId 消息ID
   * @returns 消息状态，如果消息不存在则返回 undefined
   */
  getMessageStatus(messageId: string): MessageStatus | undefined {
    const record = this.sentMessages.get(messageId);
    return record?.status;
  }

  /**
   * 获取协议统计信息
   * @returns 统计信息
   */
  getStats(): {
    pendingCount: number;
    sentCount: number;
    deliveredCount: number;
    processedCount: number;
    failedCount: number;
    timeoutCount: number;
    routingTableSize: number;
  } {
    let sentCount = 0;
    let deliveredCount = 0;
    let processedCount = 0;
    let failedCount = 0;
    let timeoutCount = 0;

    for (const record of this.sentMessages.values()) {
      switch (record.status) {
        case MessageStatus.SENT:
          sentCount++;
          break;
        case MessageStatus.DELIVERED:
          deliveredCount++;
          break;
        case MessageStatus.PROCESSED:
          processedCount++;
          break;
        case MessageStatus.FAILED:
          failedCount++;
          break;
        case MessageStatus.TIMEOUT:
          timeoutCount++;
          break;
      }
    }

    return {
      pendingCount: this.pendingMessages.size,
      sentCount,
      deliveredCount,
      processedCount,
      failedCount,
      timeoutCount,
      routingTableSize: this.routingTable.size
    };
  }

  /**
   * 生成消息ID
   * @returns 消息ID
   */
  private generateMessageId(): string {
    return `msg-${Date.now()}-${++this.messageIdCounter}`;
  }

  /**
   * 应用验证规则
   * @param message 协作消息
   * @param rule 验证规则
   * @throws ProtocolError 如果验证失败
   */
  private applyValidationRule(
    message: CollaborationMessage,
    rule: ValidationRule
  ): void {
    const value = (message.data as Record<string, unknown>)[rule.field];

    // 检查必需字段
    if (rule.required && (value === undefined || value === null)) {
      throw new ProtocolError(
        ProtocolErrorType.VALIDATION_FAILED,
        rule.errorMessage ?? `Required field '${rule.field}' is missing`,
        message.id
      );
    }

    // 如果字段不存在且不是必需的，跳过其他验证
    if (value === undefined || value === null) {
      return;
    }

    // 类型检查
    if (rule.type) {
      let typeMatch = false;
      switch (rule.type) {
        case 'string':
          typeMatch = typeof value === 'string';
          break;
        case 'number':
          typeMatch = typeof value === 'number';
          break;
        case 'boolean':
          typeMatch = typeof value === 'boolean';
          break;
        case 'object':
          typeMatch = typeof value === 'object' && !Array.isArray(value);
          break;
        case 'array':
          typeMatch = Array.isArray(value);
          break;
      }

      if (!typeMatch) {
        throw new ProtocolError(
          ProtocolErrorType.VALIDATION_FAILED,
          rule.errorMessage ?? `Field '${rule.field}' must be of type ${rule.type}`,
          message.id
        );
      }
    }

    // 自定义验证
    if (rule.validate && !rule.validate(value)) {
      throw new ProtocolError(
        ProtocolErrorType.VALIDATION_FAILED,
        rule.errorMessage ?? `Field '${rule.field}' validation failed`,
        message.id
      );
    }
  }

  /**
   * 初始化验证规则
   */
  private initializeValidationRules(): void {
    // 任务分配消息验证规则
    this.validationRules.set(CollaborationMessageType.TASK_ASSIGN, [
      {
        field: 'taskId',
        required: false,
        type: 'string',
        errorMessage: 'Task ID must be a string'
      },
      {
        field: 'task',
        required: false,
        type: 'object',
        errorMessage: 'Task data must be an object'
      }
    ]);

    // 任务完成消息验证规则
    this.validationRules.set(CollaborationMessageType.TASK_COMPLETE, [
      {
        field: 'taskId',
        required: false,
        type: 'string',
        errorMessage: 'Task ID must be a string'
      }
    ]);

    // 选举请求消息验证规则
    this.validationRules.set(CollaborationMessageType.ELECTION_REQUEST, [
      {
        field: 'term',
        required: false,
        type: 'number',
        errorMessage: 'Election term must be a number'
      }
    ]);
  }
}
