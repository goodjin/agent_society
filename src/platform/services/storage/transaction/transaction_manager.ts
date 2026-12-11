/**
 * Transaction Manager
 *
 * 事务管理器，负责管理事务生命周期和事务传播
 *
 * @module platform/services/storage/transaction/transaction_manager
 */

import type { Storage, Query } from '../storage_interface.js';
import type { TransactionOptions } from './types.js';
import type { Transaction as ITransaction } from './transaction.js';
import { TransactionError, TransactionErrorType, Propagation, IsolationLevel } from './types.js';
import { AsyncStorage } from './async_storage.js';

/**
 * 事务上下文接口
 */
interface TransactionContext {
  /** 事务实例 */
  transaction: ITransaction;
  /** 事务深度（用于嵌套事务） */
  depth: number;
  /** 保存点计数器 */
  savepointCounter: number;
}

/**
 * 事务管理器类
 * 管理事务生命周期、事务传播和事务上下文
 */
export class TransactionManager {
  private storage: Storage;
  private currentContext: TransactionContext | null = null;
  private readonly defaultOptions: TransactionOptions;

  constructor(
    storage: Storage,
    defaultOptions: TransactionOptions = {},
  ) {
    this.storage = storage;
    this.defaultOptions = {
      isolationLevel: defaultOptions.isolationLevel || IsolationLevel.SERIALIZABLE,
      propagation: defaultOptions.propagation || Propagation.REQUIRED,
      timeout: defaultOptions.timeout || 30000, // 默认 30 秒
      readonly: defaultOptions.readonly || false,
    };
  }

  /**
   * 开始一个新事务
   * @param options 事务选项
   * @returns 事务实例
   */
  async beginTransaction(options?: TransactionOptions): Promise<ITransaction> {
    const mergedOptions = { ...this.defaultOptions, ...options };
    const transaction = await this.storage.transaction(async (tx) => {
      return tx;
    });

    return transaction as ITransaction;
  }

  /**
   * 执行事务回调
   * @param callback 事务回调函数
   * @param options 事务选项
   * @returns 事务执行结果
   */
  async transaction<T>(
    callback: (tx: ITransaction) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T> {
    const mergedOptions = { ...this.defaultOptions, ...options };
    const propagation = mergedOptions.propagation || Propagation.REQUIRED;

    // 根据传播行为决定如何执行
    switch (propagation) {
      case Propagation.REQUIRED:
        return await this.executeInExistingOrNew(callback, mergedOptions);
      case Propagation.REQUIRES_NEW:
        return await this.executeInNew(callback, mergedOptions);
      case Propagation.NESTED:
        return await this.executeInNested(callback, mergedOptions);
      case Propagation.SUPPORTS:
        return await this.executeInSupported(callback, mergedOptions);
      case Propagation.NOT_SUPPORTED:
        return await this.executeWithoutTransaction(callback, mergedOptions);
      case Propagation.NEVER:
        return await this.executeNever(callback, mergedOptions);
      case Propagation.MANDATORY:
        return await this.executeMandatory(callback, mergedOptions);
      default:
        throw new Error(`Unknown propagation type: ${propagation}`);
    }
  }

  /**
   * 获取当前事务
   * @returns 当前事务实例，如果没有则返回 null
   */
  getCurrentTransaction(): ITransaction | null {
    return this.currentContext?.transaction || null;
  }

  /**
   * 获取当前事务深度
   * @returns 事务深度
   */
  getCurrentDepth(): number {
    return this.currentContext?.depth || 0;
  }

  /**
   * 检查是否在事务中
   * @returns 是否在事务中
   */
  isInTransaction(): boolean {
    return this.currentContext !== null;
  }

  /**
   * 获取事务统计信息
   * @returns 统计信息
   */
  getStats() {
    return {
      hasActiveTransaction: this.currentContext !== null,
      currentDepth: this.getCurrentDepth(),
      transactionCount: AsyncStorage.getTransactionCount(),
    };
  }

  /**
   * 在现有事务或新事务中执行（REQUIRED）
   */
  private async executeInExistingOrNew<T>(
    callback: (tx: ITransaction) => Promise<T>,
    options: TransactionOptions,
  ): Promise<T> {
    if (this.currentContext) {
      // 加入现有事务
      return await callback(this.currentContext.transaction);
    } else {
      // 创建新事务
      return await this.executeInNew(callback, options);
    }
  }

  /**
   * 在新事务中执行（REQUIRES_NEW）
   */
  private async executeInNew<T>(
    callback: (tx: ITransaction) => Promise<T>,
    options: TransactionOptions,
  ): Promise<T> {
    // 保存当前上下文
    const savedContext = this.currentContext;

    try {
      // 创建新事务
      const tx = await this.createTransaction(options);
      this.currentContext = {
        transaction: tx,
        depth: 0,
        savepointCounter: 0,
      };

      // 执行回调
      const result = await this.executeWithTimeout(callback, tx, options);

      // 提交事务
      await tx.commit();

      return result;
    } catch (error) {
      // 回滚事务
      if (this.currentContext) {
        const tx = this.currentContext.transaction;
        if (!tx.isCompleted()) {
          await tx.rollback();
        }
      }
      throw error;
    } finally {
      // 恢复上下文
      this.currentContext = savedContext;
    }
  }

  /**
   * 在嵌套事务中执行（NESTED）
   */
  private async executeInNested<T>(
    callback: (tx: ITransaction) => Promise<T>,
    options: TransactionOptions,
  ): Promise<T> {
    if (!this.currentContext) {
      // 如果没有现有事务，创建新事务
      return await this.executeInNew(callback, options);
    }

    // 创建保存点实现嵌套事务
    const tx = this.currentContext.transaction;
    const savepointName = `sp_${this.currentContext.savepointCounter++}`;

    try {
      // 创建保存点
      await tx.createSavepoint(savepointName);

      // 执行回调
      const result = await callback(tx);

      // 释放保存点
      await tx.releaseSavepoint(savepointName);

      return result;
    } catch (error) {
      // 回滚到保存点
      try {
        await tx.rollbackToSavepoint(savepointName);
      } catch {
        // 忽略回滚错误
      }
      throw error;
    }
  }

  /**
   * 支持事务执行（SUPPORTS）
   */
  private async executeInSupported<T>(
    callback: (tx: ITransaction) => Promise<T>,
    options: TransactionOptions,
  ): Promise<T> {
    if (this.currentContext) {
      // 如果有事务，在事务中执行
      return await callback(this.currentContext.transaction);
    } else {
      // 如果没有事务，非事务执行
      return await this.executeWithoutTransaction(callback, options);
    }
  }

  /**
   * 非事务执行（NOT_SUPPORTED）
   */
  private async executeWithoutTransaction<T>(
    callback: (tx: ITransaction) => Promise<T>,
    _options: TransactionOptions,
  ): Promise<T> {
    // 挂起当前事务
    const savedContext = this.currentContext;
    this.currentContext = null;

    try {
      // 创建一个虚拟事务用于回调
      const dummyTx = await this.createDummyTransaction();
      return await callback(dummyTx);
    } finally {
      // 恢复上下文
      this.currentContext = savedContext;
    }
  }

  /**
   * 拒绝在事务中执行（NEVER）
   */
  private async executeNever<T>(
    callback: (tx: ITransaction) => Promise<T>,
    _options: TransactionOptions,
  ): Promise<T> {
    if (this.currentContext) {
      throw new TransactionError(
        'Existing transaction found for NEVER propagation',
        TransactionErrorType.UNKNOWN,
      );
    }

    // 非事务执行
    const dummyTx = await this.createDummyTransaction();
    return await callback(dummyTx);
  }

  /**
   * 必须在事务中执行（MANDATORY）
   */
  private async executeMandatory<T>(
    callback: (tx: ITransaction) => Promise<T>,
    _options: TransactionOptions,
  ): Promise<T> {
    if (!this.currentContext) {
      throw new TransactionError(
        'No existing transaction found for MANDATORY propagation',
        TransactionErrorType.UNKNOWN,
      );
    }

    return await callback(this.currentContext.transaction);
  }

  /**
   * 创建事务实例
   */
  private async createTransaction(options: TransactionOptions): Promise<ITransaction> {
    return await this.storage.transaction(async (tx) => {
      return tx as ITransaction;
    });
  }

  /**
   * 创建虚拟事务（用于非事务执行）
   */
  private async createDummyTransaction(): Promise<ITransaction> {
    // 创建一个直接使用 storage 的虚拟事务
    const storage = this.storage;
    const dummyTx: ITransaction = {
      async get<T>(collection: string, id: string): Promise<T | null> {
        return await storage.get<T>(collection, id);
      },
      async set<T>(collection: string, id: string, value: T): Promise<void> {
        await storage.set(collection, id, value);
      },
      async delete(collection: string, id: string): Promise<void> {
        await storage.delete(collection, id);
      },
      async exists(collection: string, id: string): Promise<boolean> {
        return await storage.exists(collection, id);
      },
      async find<T>(collection: string, query: Query): Promise<T[]> {
        return await storage.find<T>(collection, query);
      },
      async count(collection: string, query: Query): Promise<number> {
        return await storage.count(collection, query);
      },
      async batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void> {
        await storage.batchSet(collection, items);
      },
      async batchDelete(collection: string, ids: string[]): Promise<void> {
        await storage.batchDelete(collection, ids);
      },
      async commit(): Promise<void> {
        // 虚拟事务不需要提交
      },
      async rollback(): Promise<void> {
        // 虚拟事务不需要回滚
      },
      async createSavepoint(_name: string): Promise<void> {
        // 虚拟事务不支持保存点
      },
      async rollbackToSavepoint(_name: string): Promise<void> {
        // 虚拟事务不支持保存点
      },
      async releaseSavepoint(_name: string): Promise<void> {
        // 虚拟事务不支持保存点
      },
      getState(): any {
        return 'active';
      },
      getId(): string {
        return 'dummy';
      },
      isCompleted(): boolean {
        return false;
      },
      getOptions(): any {
        return {};
      },
      getStartTime(): Date {
        return new Date();
      },
    } as any;

    return dummyTx;
  }

  /**
   * 执行带超时的事务
   */
  private async executeWithTimeout<T>(
    callback: (tx: ITransaction) => Promise<T>,
    tx: ITransaction,
    options: TransactionOptions,
  ): Promise<T> {
    if (!options.timeout) {
      return await callback(tx);
    }

    return await Promise.race([
      callback(tx),
      new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new TransactionError(
            `Transaction timeout after ${options.timeout}ms`,
            TransactionErrorType.TIMEOUT,
          ));
        }, options.timeout);
      }),
    ]);
  }
}
