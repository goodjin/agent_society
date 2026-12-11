// @ts-nocheck
/**
 * 状态转换日志记录器模块
 *
 * 本模块负责记录和管理智能体的状态转换历史。
 *
 * 【主要功能】
 * 1. 记录所有状态转换
 * 2. 添加时间戳和转换原因
 * 3. 支持状态历史查询
 * 4. 提供时间范围过滤
 * 5. 支持持久化和恢复
 *
 * @module runtime/state_logger
 */

import { AgentStatus } from "../../types/global.js";
import { StateTransitionLog } from "./state_machine.js";

/**
 * 日志查询选项
 */
export interface LogQueryOptions {
  /** 开始时间 */
  startTime?: Date;
  /** 结束时间 */
  endTime?: Date;
  /** 转换原因过滤 */
  reason?: string;
  /** 源状态过滤 */
  fromState?: AgentStatus;
  /** 目标状态过滤 */
  toState?: AgentStatus;
  /** 最大返回数量 */
  limit?: number;
}

/**
 * 状态日志记录器类
 *
 * 负责记录和查询智能体的状态转换历史
 */
export class StateLogger {
  /** 智能体状态转换日志映射 */
  private _logs: Map<string, StateTransitionLog[]>;
  /** 日志记录器 */
  private _logger: any;
  /** 持久化存储路径 */
  private _storagePath: string | null;

  /**
   * 创建状态日志记录器实例
   *
   * @param {object} options - 配置选项
   * @param {object} options.logger - 日志记录器
   * @param {string} [options.storagePath] - 持久化存储路径
   */
  constructor(options: { logger?: any; storagePath?: string } = {}) {
    this._logs = new Map();
    this._logger = options.logger || null;
    this._storagePath = options.storagePath || null;
  }

  /**
   * 记录状态转换
   *
   * @param {StateTransitionLog} transition - 状态转换信息
   */
  logTransition(transition: StateTransitionLog): void {
    const { agentId } = transition;

    // 获取或创建该智能体的日志数组
    if (!this._logs.has(agentId)) {
      this._logs.set(agentId, []);
    }

    const logs = this._logs.get(agentId);
    logs.push(transition);

    // 限制日志大小（每个智能体最多保留2000条）
    if (logs.length > 2000) {
      logs.splice(0, logs.length - 2000);
    }

    // 记录日志
    void this._logger?.debug?.('State transition logged', {
      agentId,
      fromState: transition.fromState,
      toState: transition.toState,
      reason: transition.reason
    });

    // 异步持久化
    if (this._storagePath) {
      this._persistAsync().catch(err => {
        void this._logger?.error?.('Failed to persist state logs', {
          error: err.message
        });
      });
    }
  }

  /**
   * 获取智能体的状态转换历史
   *
   * @param {string} agentId - 智能体ID
   * @param {LogQueryOptions} [options] - 查询选项
   * @returns {StateTransitionLog[]} 状态转换历史
   */
  getHistory(agentId: string, options?: LogQueryOptions): StateTransitionLog[] {
    let logs = this._logs.get(agentId) || [];

    // 应用过滤条件
    if (options) {
      if (options.startTime) {
        logs = logs.filter(log => log.timestamp >= options.startTime);
      }
      if (options.endTime) {
        logs = logs.filter(log => log.timestamp <= options.endTime);
      }
      if (options.reason) {
        logs = logs.filter(log => log.reason === options.reason);
      }
      if (options.fromState) {
        logs = logs.filter(log => log.fromState === options.fromState);
      }
      if (options.toState) {
        logs = logs.filter(log => log.toState === options.toState);
      }
      if (options.limit) {
        logs = logs.slice(-options.limit);
      }
    }

    return [...logs];
  }

  /**
   * 获取最后一次状态转换
   *
   * @param {string} agentId - 智能体ID
   * @returns {StateTransitionLog|null} 最后一次转换，如果没有则返回null
   */
  getLastTransition(agentId: string): StateTransitionLog | null {
    const logs = this._logs.get(agentId);
    if (!logs || logs.length === 0) {
      return null;
    }
    return logs[logs.length - 1];
  }

  /**
   * 获取第一次状态转换
   *
   * @param {string} agentId - 智能体ID
   * @returns {StateTransitionLog|null} 第一次转换，如果没有则返回null
   */
  getFirstTransition(agentId: string): StateTransitionLog | null {
    const logs = this._logs.get(agentId);
    if (!logs || logs.length === 0) {
      return null;
    }
    return logs[0];
  }

  /**
   * 获取状态转换次数
   *
   * @param {string} agentId - 智能体ID
   * @param {LogQueryOptions} [options] - 查询选项
   * @returns {number} 转换次数
   */
  getTransitionCount(agentId: string, options?: LogQueryOptions): number {
    return this.getHistory(agentId, options).length;
  }

  /**
   * 检查智能体是否经历过某个状态
   *
   * @param {string} agentId - 智能体ID
   * @param {AgentStatus} state - 要检查的状态
   * @returns {boolean} 是否经历过该状态
   */
  hasState(agentId: string, state: AgentStatus): boolean {
    const logs = this._logs.get(agentId);
    if (!logs) {
      return false;
    }

    return logs.some(log => log.toState === state);
  }

  /**
   * 获取智能体在某个状态的持续时间
   *
   * @param {string} agentId - 智能体ID
   * @param {AgentStatus} state - 状态
   * @returns {number|null} 持续时间（毫秒），如果无法计算则返回null
   */
  getStateDuration(agentId: string, state: AgentStatus): number | null {
    const logs = this._logs.get(agentId);
    if (!logs || logs.length === 0) {
      return null;
    }

    let totalDuration = 0;
    let stateStartTime: Date | null = null;

    for (const log of logs) {
      // 进入目标状态
      if (log.toState === state) {
        stateStartTime = log.timestamp;
      }
      // 离开目标状态
      else if (log.fromState === state && stateStartTime) {
        totalDuration += log.timestamp.getTime() - stateStartTime.getTime();
        stateStartTime = null;
      }
    }

    // 如果当前仍在该状态，计算到现在的持续时间
    if (stateStartTime) {
      totalDuration += Date.now() - stateStartTime.getTime();
    }

    return totalDuration;
  }

  /**
   * 清除智能体的状态转换历史
   *
   * @param {string} agentId - 智能体ID
   * @param {LogQueryOptions} [options] - 清除选项（只清除符合条件的日志）
   */
  clearHistory(agentId: string, options?: LogQueryOptions): void {
    if (!options) {
      this._logs.delete(agentId);
      return;
    }

    // 获取要保留的日志
    const logsToKeep = this.getHistory(agentId).filter(log => {
      if (options.startTime && log.timestamp < options.startTime) {
        return true;
      }
      if (options.endTime && log.timestamp > options.endTime) {
        return true;
      }
      return false;
    });

    this._logs.set(agentId, logsToKeep);
  }

  /**
   * 获取所有智能体的日志摘要
   *
   * @returns {Array<{agentId: string, count: number, lastTransition: StateTransitionLog|null}>} 日志摘要
   */
  getSummary(): Array<{
    agentId: string;
    count: number;
    lastTransition: StateTransitionLog | null;
  }> {
    const summary = [];

    for (const [agentId, logs] of this._logs) {
      summary.push({
        agentId,
        count: logs.length,
        lastTransition: logs.length > 0 ? logs[logs.length - 1] : null
      });
    }

    return summary;
  }

  /**
   * 导出所有日志数据
   *
   * @returns {Record<string, StateTransitionLog[]>} 所有日志数据
   */
  exportAll(): Record<string, StateTransitionLog[]> {
    const exportData: Record<string, StateTransitionLog[]> = {};

    for (const [agentId, logs] of this._logs) {
      exportData[agentId] = [...logs];
    }

    return exportData;
  }

  /**
   * 导入日志数据
   *
   * @param {Record<string, StateTransitionLog[]>} data - 日志数据
   */
  importAll(data: Record<string, StateTransitionLog[]>): void {
    for (const [agentId, logs] of Object.entries(data)) {
      this._logs.set(agentId, [...logs]);
    }

    void this._logger?.info?.('State logs imported', {
      agentCount: Object.keys(data).length,
      totalLogs: Object.values(data).reduce((sum, logs) => sum + logs.length, 0)
    });
  }

  /**
   * 持久化日志到存储
   *
   * @returns {Promise<void>}
   */
  async persist(): Promise<void> {
    if (!this._storagePath) {
      return;
    }

    try {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');

      const data = JSON.stringify(this.exportAll(), null, 2);
      const filePath = path.join(this._storagePath, 'state_logs.json');

      // 确保目录存在
      await fs.mkdir(path.dirname(filePath), { recursive: true });

      // 写入文件
      await fs.writeFile(filePath, data, 'utf8');

      void this._logger?.debug?.('State logs persisted', {
        filePath,
        agentCount: this._logs.size
      });
    } catch (error) {
      void this._logger?.error?.('Failed to persist state logs', {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * 从存储恢复日志
   *
   * @returns {Promise<void>}
   */
  async restore(): Promise<void> {
    if (!this._storagePath) {
      return;
    }

    try {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');

      const filePath = path.join(this._storagePath, 'state_logs.json');

      // 检查文件是否存在
      try {
        await fs.access(filePath);
      } catch {
        void this._logger?.info?.('State logs file not found, starting fresh');
        return;
      }

      // 读取文件
      const data = await fs.readFile(filePath, 'utf8');
      const parsedData = JSON.parse(data);

      // 转换日期字符串为Date对象
      const restoredData: Record<string, StateTransitionLog[]> = {};
      for (const [agentId, logs] of Object.entries(parsedData)) {
        restoredData[agentId] = (logs as any[]).map(log => ({
          ...log,
          timestamp: new Date(log.timestamp)
        }));
      }

      this.importAll(restoredData);

      void this._logger?.info?.('State logs restored', {
        filePath,
        agentCount: this._logs.size
      });
    } catch (error) {
      void this._logger?.error?.('Failed to restore state logs', {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * 异步持久化日志
   *
   * @private
   * @returns {Promise<void>}
   */
  private async _persistAsync(): Promise<void> {
    // 使用防抖机制，避免频繁持久化
    if (this._persistPending) {
      return;
    }

    this._persistPending = true;

    // 等待一段时间后再持久化
    await new Promise(resolve => setTimeout(resolve, 1000));

    try {
      await this.persist();
    } finally {
      this._persistPending = false;
    }
  }

  /** 持久化操作是否正在进行 */
  private _persistPending: boolean = false;

  /**
   * 清除所有日志
   */
  clearAll(): void {
    this._logs.clear();
  }

  /**
   * 获取日志统计信息
   *
   * @returns {{totalAgents: number, totalTransitions: number, agentsByState: Record<string, number>}}
   */
  getStats(): {
    totalAgents: number;
    totalTransitions: number;
    agentsByState: Record<string, number>;
  } {
    let totalTransitions = 0;
    const agentsByState: Record<string, number> = {
      active: 0,
      paused: 0,
      stopped: 0,
      terminated: 0
    };

    for (const [agentId, logs] of this._logs) {
      totalTransitions += logs.length;
      const lastLog = logs[logs.length - 1];
      if (lastLog) {
        const state = lastLog.toState;
        if (state in agentsByState) {
          agentsByState[state]++;
        }
      }
    }

    return {
      totalAgents: this._logs.size,
      totalTransitions,
      agentsByState
    };
  }
}
