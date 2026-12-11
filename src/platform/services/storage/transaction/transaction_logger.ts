/**
 * Transaction Logger
 *
 * 事务日志记录和恢复系统
 *
 * @module platform/services/storage/transaction/transaction_logger
 */

import type { TransactionLog, Operation, TransactionState } from './types.js';
import type { Transaction } from './transaction.js';

/**
 * 事务日志记录器配置
 */
export interface TransactionLoggerConfig {
  /** 是否启用日志 */
  enabled?: boolean;
  /** 日志保留时间（毫秒） */
  retentionTime?: number;
  /** 日志存储路径 */
  storagePath?: string;
}

/**
 * 事务日志记录器类
 * 负责记录事务操作、日志清理和恢复
 */
export class TransactionLogger {
  private logs = new Map<string, TransactionLog>();
  private config: Required<TransactionLoggerConfig>;
  private cleanupInterval?: NodeJS.Timeout;

  constructor(config: TransactionLoggerConfig = {}) {
    this.config = {
      enabled: config.enabled ?? true,
      retentionTime: config.retentionTime ?? 24 * 60 * 60 * 1000, // 24小时
      storagePath: config.storagePath ?? './data/transaction_logs',
    };

    // 启动定期清理任务
    if (this.config.enabled) {
      this.startCleanupTask();
    }
  }

  /**
   * 记录事务开始
   */
  async logStart(tx: Transaction): Promise<void> {
    if (!this.config.enabled) {
      return;
    }

    const log: TransactionLog = {
      transactionId: tx.getId(),
      operations: [],
      status: tx.getState(),
      startTime: tx.getStartTime(),
      options: tx.getOptions(),
    };

    this.logs.set(tx.getId(), log);
  }

  /**
   * 记录事务操作
   */
  async logOperation(tx: Transaction, operation: Operation): Promise<void> {
    if (!this.config.enabled) {
      return;
    }

    const log = this.logs.get(tx.getId());
    if (!log) {
      return;
    }

    log.operations.push(operation);
  }

  /**
   * 记录事务提交
   */
  async logCommit(tx: Transaction): Promise<void> {
    if (!this.config.enabled) {
      return;
    }

    const log = this.logs.get(tx.getId());
    if (!log) {
      return;
    }

    log.status = tx.getState();
    log.endTime = new Date();
  }

  /**
   * 记录事务回滚
   */
  async logRollback(tx: Transaction, error?: Error): Promise<void> {
    if (!this.config.enabled) {
      return;
    }

    const log = this.logs.get(tx.getId());
    if (!log) {
      return;
    }

    log.status = tx.getState();
    log.endTime = new Date();
    log.error = error;
  }

  /**
   * 获取事务日志
   */
  getLog(transactionId: string): TransactionLog | undefined {
    return this.logs.get(transactionId);
  }

  /**
   * 获取所有活动事务日志
   */
  getActiveLogs(): TransactionLog[] {
    return Array.from(this.logs.values()).filter(
      log => log.status === 'active' as TransactionState,
    );
  }

  /**
   * 获取所有已完成事务日志
   */
  getCompletedLogs(): TransactionLog[] {
    return Array.from(this.logs.values()).filter(
      log => log.status !== 'active' as TransactionState,
    );
  }

  /**
   * 检测未完成事务
   */
  detectIncompleteTransactions(): TransactionLog[] {
    const now = Date.now();
    return this.getActiveLogs().filter(log => {
      const duration = now - log.startTime.getTime();
      const timeout = log.options?.timeout || 30000;
      return duration > timeout;
    });
  }

  /**
   * 清理过期日志
   */
  cleanupExpiredLogs(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [id, log] of this.logs.entries()) {
      if (log.endTime) {
        const age = now - log.endTime.getTime();
        if (age > this.config.retentionTime) {
          this.logs.delete(id);
          cleaned++;
        }
      }
    }

    return cleaned;
  }

  /**
   * 清理所有日志
   */
  clearAll(): void {
    this.logs.clear();
  }

  /**
   * 获取日志统计信息
   */
  getStats() {
    const logs = Array.from(this.logs.values());
    const active = logs.filter(l => l.status === 'active').length;
    const committed = logs.filter(l => l.status === 'committed').length;
    const rolledBack = logs.filter(l => l.status === 'rolled_back').length;
    const failed = logs.filter(l => l.status === 'failed').length;

    return {
      total: logs.length,
      active,
      committed,
      rolledBack,
      failed,
    };
  }

  /**
   * 导出日志
   */
  exportLogs(): TransactionLog[] {
    return Array.from(this.logs.values());
  }

  /**
   * 启动定期清理任务
   */
  private startCleanupTask(): void {
    // 每小时清理一次
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredLogs();
    }, 60 * 60 * 1000);
  }

  /**
   * 停止清理任务
   */
  stopCleanupTask(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = undefined;
    }
  }

  /**
   * 销毁日志记录器
   */
  destroy(): void {
    this.stopCleanupTask();
    this.clearAll();
  }
}

/**
 * 事务恢复器
 */
export class TransactionRecovery {
  private logger: TransactionLogger;

  constructor(logger: TransactionLogger) {
    this.logger = logger;
  }

  /**
   * 恢复未完成事务
   */
  async recoverIncompleteTransactions(): Promise<number> {
    const incompleteLogs = this.logger.detectIncompleteTransactions();
    let recovered = 0;

    for (const log of incompleteLogs) {
      try {
        // 标记为失败状态
        log.status = 'failed' as TransactionState;
        log.endTime = new Date();
        log.error = new Error('Transaction timeout');
        recovered++;
      } catch (error) {
        // 忽略恢复错误
      }
    }

    return recovered;
  }

  /**
   * 获取恢复报告
   */
  getRecoveryReport() {
    const incompleteLogs = this.logger.detectIncompleteTransactions();
    return {
      incompleteCount: incompleteLogs.length,
      incompleteTransactions: incompleteLogs.map(log => ({
        id: log.transactionId,
        startTime: log.startTime,
        duration: Date.now() - log.startTime.getTime(),
        operationCount: log.operations.length,
        options: log.options,
      })),
    };
  }
}

/**
 * 事务装饰器工厂
 * 用于自动记录事务日志
 */
export function createTransactionalDecorator(logger: TransactionLogger) {
  return function TransactionalDecorator(options?: any) {
    return function (
      target: any,
      propertyKey: string,
      descriptor: PropertyDescriptor,
    ) {
      const originalMethod = descriptor.value;

      descriptor.value = async function (...args: any[]) {
        const tx = args[args.length - 1] as Transaction;

        if (tx && typeof tx.getId === 'function') {
          // 记录事务开始
          await logger.logStart(tx);

          try {
            // 执行原方法
            const result = await originalMethod.apply(this, args);

            // 记录事务提交
            await logger.logCommit(tx);

            return result;
          } catch (error) {
            // 记录事务回滚
            await logger.logRollback(tx, error instanceof Error ? error : new Error(String(error)));
            throw error;
          }
        } else {
          // 没有事务，直接执行
          return await originalMethod.apply(this, args);
        }
      };

      return descriptor;
    };
  };
}
