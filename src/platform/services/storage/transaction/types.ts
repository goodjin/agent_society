/**
 * Transaction Types
 *
 * 事务系统相关的类型定义
 *
 * @module platform/services/storage/transaction/types
 */

/**
 * 事务状态枚举
 */
export enum TransactionState {
  /** 活动状态 */
  ACTIVE = 'active',
  /** 已提交 */
  COMMITTED = 'committed',
  /** 已回滚 */
  ROLLED_BACK = 'rolled_back',
  /** 失败 */
  FAILED = 'failed',
}

/**
 * 事务隔离级别
 */
export enum IsolationLevel {
  /** 读未提交 */
  READ_UNCOMMITTED = 'READ UNCOMMITTED',
  /** 可串行化 (SQLite 默认) */
  SERIALIZABLE = 'SERIALIZABLE',
}

/**
 * 事务传播行为
 */
export enum Propagation {
  /** 加入现有事务，如果没有则创建新事务 */
  REQUIRED = 'required',
  /** 创建新事务，挂起当前事务 */
  REQUIRES_NEW = 'new',
  /** 嵌套事务（使用保存点） */
  NESTED = 'nested',
  /** 支持但非必须，在非事务环境中执行 */
  SUPPORTS = 'supports',
  /** 非事务执行，挂起当前事务 */
  NOT_SUPPORTED = 'not_supported',
  /** 拒绝在事务中执行 */
  NEVER = 'never',
  /** 必须在事务中执行 */
  MANDATORY = 'mandatory',
}

/**
 * 事务选项接口
 */
export interface TransactionOptions {
  /** 隔离级别 */
  isolationLevel?: IsolationLevel;
  /** 传播行为 */
  propagation?: Propagation;
  /** 只读事务 */
  readonly?: boolean;
  /** 超时时间（毫秒） */
  timeout?: number;
  /** 事务名称（用于日志） */
  name?: string;
}

/**
 * 事务操作接口
 */
export interface Operation {
  /** 操作类型 */
  type: 'get' | 'set' | 'delete' | 'query';
  /** 集合名称 */
  collection: string;
  /** 文档ID */
  id?: string;
  /** 操作数据 */
  data?: unknown;
  /** 操作时间戳 */
  timestamp: Date;
}

/**
 * 事务日志接口
 */
export interface TransactionLog {
  /** 事务ID */
  transactionId: string;
  /** 操作列表 */
  operations: Operation[];
  /** 事务状态 */
  status: TransactionState;
  /** 开始时间 */
  startTime: Date;
  /** 结束时间 */
  endTime?: Date;
  /** 错误信息 */
  error?: Error;
  /** 事务选项 */
  options?: TransactionOptions;
}

/**
 * 事务错误类型
 */
export enum TransactionErrorType {
  /** 超时 */
  TIMEOUT = 'timeout',
  /** 死锁 */
  DEADLOCK = 'deadlock',
  /** 约束冲突 */
  CONSTRAINT = 'constraint',
  /** 连接丢失 */
  CONNECTION_LOST = 'connection_lost',
  /** 未知错误 */
  UNKNOWN = 'unknown',
}

/**
 * 事务错误类
 */
export class TransactionError extends Error {
  constructor(
    message: string,
    public readonly type: TransactionErrorType,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'TransactionError';
  }
}
