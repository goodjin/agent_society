/**
 * Async Local Storage for Transaction Context
 *
 * 使用异步本地存储来管理事务上下文
 *
 * @module platform/services/storage/transaction/async_storage
 */

import { AsyncLocalStorage as ASL } from 'node:async_hooks';

/**
 * 异步本地存储键
 */
interface AsyncStorageKeys {
  /** 事务计数 */
  transactionCount: number;
  /** 事务上下文 */
  transactionContext: any;
}

/**
 * 异步本地存储类
 * 用于在异步调用链中传递事务上下文
 */
export class AsyncStorage {
  private static storage = new ASL<AsyncStorageKeys>();

  /**
   * 获取事务计数
   */
  static getTransactionCount(): number {
    return this.storage.getStore()?.transactionCount || 0;
  }

  /**
   * 增加事务计数
   */
  static incrementTransactionCount(): void {
    const store = this.storage.getStore();
    if (store) {
      store.transactionCount++;
    }
  }

  /**
   * 减少事务计数
   */
  static decrementTransactionCount(): void {
    const store = this.storage.getStore();
    if (store && store.transactionCount > 0) {
      store.transactionCount--;
    }
  }

  /**
   * 在异步上下文中运行
   */
  static run<T>(callback: () => T): T {
    return this.storage.run(
      {
        transactionCount: 0,
        transactionContext: null,
      },
      callback,
    );
  }

  /**
   * 获取当前存储
   */
  static getStore() {
    return this.storage.getStore();
  }
}
