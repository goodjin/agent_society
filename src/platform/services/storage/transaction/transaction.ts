/**
 * Transaction Interface
 *
 * 定义统一的事务接口
 *
 * @module platform/services/storage/transaction/transaction
 */

import type { Query } from '../storage_interface.js';
import type { TransactionState, TransactionOptions } from './types.js';

/**
 * 事务接口
 * 定义所有事务实现必须遵循的基本操作
 */
export interface Transaction {
  /**
   * 获取单个文档
   * @param collection 集合名称
   * @param id 文档ID
   * @returns 文档数据,不存在则返回 null
   */
  get<T>(collection: string, id: string): Promise<T | null>;

  /**
   * 设置单个文档
   * @param collection 集合名称
   * @param id 文档ID
   * @param value 文档数据
   */
  set<T>(collection: string, id: string, value: T): Promise<void>;

  /**
   * 删除单个文档
   * @param collection 集合名称
   * @param id 文档ID
   */
  delete(collection: string, id: string): Promise<void>;

  /**
   * 检查文档是否存在
   * @param collection 集合名称
   * @param id 文档ID
   * @returns 是否存在
   */
  exists(collection: string, id: string): Promise<boolean>;

  /**
   * 查询文档列表
   * @param collection 集合名称
   * @param query 查询条件
   * @returns 文档列表
   */
  find<T>(collection: string, query: Query): Promise<T[]>;

  /**
   * 统计文档数量
   * @param collection 集合名称
   * @param query 查询条件
   * @returns 文档数量
   */
  count(collection: string, query: Query): Promise<number>;

  /**
   * 批量设置文档
   * @param collection 集合名称
   * @param items 文档列表
   */
  batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void>;

  /**
   * 批量删除文档
   * @param collection 集合名称
   * @param ids 文档ID列表
   */
  batchDelete(collection: string, ids: string[]): Promise<void>;

  /**
   * 提交事务
   */
  commit(): Promise<void>;

  /**
   * 回滚事务
   */
  rollback(): Promise<void>;

  /**
   * 创建保存点
   * @param name 保存点名称
   */
  createSavepoint(name: string): Promise<void>;

  /**
   * 回滚到保存点
   * @param name 保存点名称
   */
  rollbackToSavepoint(name: string): Promise<void>;

  /**
   * 释放保存点
   * @param name 保存点名称
   */
  releaseSavepoint(name: string): Promise<void>;

  /**
   * 获取事务状态
   * @returns 事务状态
   */
  getState(): TransactionState;

  /**
   * 获取事务ID
   * @returns 事务ID
   */
  getId(): string;

  /**
   * 检查事务是否已完成
   * @returns 是否已完成
   */
  isCompleted(): boolean;

  /**
   * 获取事务选项
   * @returns 事务选项
   */
  getOptions(): TransactionOptions;

  /**
   * 获取事务开始时间
   * @returns 事务开始时间
   */
  getStartTime(): Date;
}

/**
 * 抽象事务基类
 * 提供事务的通用实现
 */
export abstract class AbstractTransaction implements Transaction {
  protected readonly id: string;
  protected state: TransactionState;
  protected readonly options: TransactionOptions;
  protected readonly startTime: Date;
  protected savepoints: Set<string> = new Set();

  constructor(options: TransactionOptions = {}) {
    this.id = this.generateId();
    this.state = 'active' as TransactionState;
    this.options = options;
    this.startTime = new Date();
  }

  abstract get<T>(collection: string, id: string): Promise<T | null>;
  abstract set<T>(collection: string, id: string, value: T): Promise<void>;
  abstract delete(collection: string, id: string): Promise<void>;
  abstract exists(collection: string, id: string): Promise<boolean>;
  abstract find<T>(collection: string, query: Query): Promise<T[]>;
  abstract count(collection: string, query: Query): Promise<number>;
  abstract batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void>;
  abstract batchDelete(collection: string, ids: string[]): Promise<void>;
  abstract commit(): Promise<void>;
  abstract rollback(): Promise<void>;
  abstract createSavepoint(name: string): Promise<void>;
  abstract rollbackToSavepoint(name: string): Promise<void>;
  abstract releaseSavepoint(name: string): Promise<void>;

  /**
   * 获取事务状态
   */
  getState(): TransactionState {
    return this.state;
  }

  /**
   * 获取事务ID
   */
  getId(): string {
    return this.id;
  }

  /**
   * 检查事务是否已完成
   */
  isCompleted(): boolean {
    return this.state === 'committed' || this.state === 'rolled_back' || this.state === 'failed';
  }

  /**
   * 获取事务选项
   */
  getOptions(): TransactionOptions {
    return { ...this.options };
  }

  /**
   * 获取事务开始时间
   */
  getStartTime(): Date {
    return this.startTime;
  }

  /**
   * 获取事务运行时长（毫秒）
   */
  getDuration(): number {
    return Date.now() - this.startTime.getTime();
  }

  /**
   * 检查事务是否超时
   */
  isTimeout(): boolean {
    if (!this.options.timeout) {
      return false;
    }
    return this.getDuration() > this.options.timeout;
  }

  /**
   * 检查是否是保存点
   */
  isSavepoint(name: string): boolean {
    return this.savepoints.has(name);
  }

  /**
   * 添加保存点
   */
  protected addSavepoint(name: string): void {
    this.savepoints.add(name);
  }

  /**
   * 移除保存点
   */
  protected removeSavepoint(name: string): void {
    this.savepoints.delete(name);
  }

  /**
   * 生成唯一事务ID
   */
  private generateId(): string {
    return `tx_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * 验证事务是否活动
   */
  protected ensureActive(): void {
    if (this.state !== 'active' as TransactionState) {
      throw new Error(`Transaction is not active (current state: ${this.state})`);
    }
  }
}
