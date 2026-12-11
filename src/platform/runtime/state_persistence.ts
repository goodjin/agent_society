// @ts-nocheck
/**
 * 状态持久化模块
 *
 * 本模块负责智能体状态的持久化和恢复。
 *
 * 【主要功能】
 * 1. 保存智能体当前状态
 * 2. 保存状态转换历史
 * 3. 持久化智能体上下文
 * 4. 处理持久化失败
 * 5. 恢复持久化的状态
 *
 * @module runtime/state_persistence
 */

import { AgentStatus } from "../../types/global.js";
import { StateTransitionLog } from "./state_machine.js";

/**
 * 智能体快照
 */
export interface AgentSnapshot {
  /** 智能体ID */
  agentId: string;
  /** 当前状态 */
  status: AgentStatus;
  /** 角色ID */
  roleId: string;
  /** 角色名称 */
  roleName: string;
  /** 父智能体ID */
  parentAgentId: string | null;
  /** 智能体名称 */
  agentName?: string;
  /** 任务ID */
  taskId?: string | null;
  /** 状态转换历史 */
  transitionHistory: StateTransitionLog[];
  /** 快照时间戳 */
  timestamp: Date;
  /** 快照版本 */
  version: number;
}

/**
 * 持久化存储数据
 */
interface PersistenceData {
  /** 智能体快照 */
  snapshots: Record<string, AgentSnapshot>;
  /** 版本号 */
  version: number;
  /** 最后更新时间 */
  lastUpdated: string;
}

/**
 * 状态持久化管理器类
 *
 * 负责智能体状态的持久化和恢复
 */
export class StatePersistenceManager {
  /** 存储路径 */
  private readonly _storagePath: string;
  /** 日志记录器 */
  private readonly _logger: any;
  /** 当前数据版本 */
  private _version: number;
  /** 持久化防抖定时器 */
  private _persistTimer: NodeJS.Timeout | null;

  /**
   * 数据格式版本号
   * 当数据结构发生变化时，需要增加此版本号
   */
  private static readonly DATA_FORMAT_VERSION = 1;

  /**
   * 创建状态持久化管理器实例
   *
   * @param {object} options - 配置选项
   * @param {string} options.storagePath - 存储路径
   * @param {object} options.logger - 日志记录器
   */
  constructor(options: { storagePath: string; logger?: any }) {
    this._storagePath = options.storagePath;
    this._logger = options.logger || null;
    this._version = StatePersistenceManager.DATA_FORMAT_VERSION;
    this._persistTimer = null;
  }

  /**
   * 保存智能体状态快照
   *
   * @param {AgentSnapshot} snapshot - 智能体快照
   * @returns {Promise<{success: boolean, error?: string}>} 保存结果
   */
  async saveSnapshot(snapshot: AgentSnapshot): Promise<{ success: boolean; error?: string }> {
    try {
      // 读取现有数据
      const data = await this._readStorageData();

      // 更新快照
      data.snapshots[snapshot.agentId] = snapshot;
      data.version = this._version;
      data.lastUpdated = new Date().toISOString();

      // 写入存储
      await this._writeStorageData(data);

      void this._logger?.info?.('Agent snapshot saved', {
        agentId: snapshot.agentId,
        status: snapshot.status,
        transitionCount: snapshot.transitionHistory.length
      });

      return { success: true };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._logger?.error?.('Failed to save agent snapshot', {
        agentId: snapshot.agentId,
        error: errorMessage
      });

      return { success: false, error: errorMessage };
    }
  }

  /**
   * 批量保存智能体状态快照
   *
   * @param {AgentSnapshot[]} snapshots - 智能体快照数组
   * @returns {Promise<{success: boolean, saved: number, failed: number, error?: string}>} 保存结果
   */
  async saveSnapshots(snapshots: AgentSnapshot[]): Promise<{
    success: boolean;
    saved: number;
    failed: number;
    error?: string;
  }> {
    try {
      // 读取现有数据
      const data = await this._readStorageData();

      let saved = 0;
      let failed = 0;

      for (const snapshot of snapshots) {
        try {
          data.snapshots[snapshot.agentId] = snapshot;
          saved++;
        } catch (error) {
          failed++;
          void this._logger?.warn?.('Failed to save snapshot', {
            agentId: snapshot.agentId,
            error: error?.message
          });
        }
      }

      data.version = this._version;
      data.lastUpdated = new Date().toISOString();

      // 写入存储
      await this._writeStorageData(data);

      void this._logger?.info?.('Agent snapshots batch saved', {
        total: snapshots.length,
        saved,
        failed
      });

      return { success: true, saved, failed };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._logger?.error?.('Failed to save snapshots batch', {
        error: errorMessage
      });

      return { success: false, saved: 0, failed: snapshots.length, error: errorMessage };
    }
  }

  /**
   * 加载智能体状态快照
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{success: boolean, snapshot?: AgentSnapshot, error?: string}>} 加载结果
   */
  async loadSnapshot(agentId: string): Promise<{
    success: boolean;
    snapshot?: AgentSnapshot;
    error?: string;
  }> {
    try {
      const data = await this._readStorageData();
      const snapshot = data.snapshots[agentId];

      if (!snapshot) {
        return {
          success: false,
          error: `Snapshot not found for agent ${agentId}`
        };
      }

      // 验证快照数据
      const validation = this._validateSnapshot(snapshot);
      if (!validation.valid) {
        return {
          success: false,
          error: `Invalid snapshot: ${validation.errors.join(', ')}`
        };
      }

      void this._logger?.info?.('Agent snapshot loaded', {
        agentId,
        status: snapshot.status,
        transitionCount: snapshot.transitionHistory.length
      });

      return { success: true, snapshot };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._logger?.error?.('Failed to load agent snapshot', {
        agentId,
        error: errorMessage
      });

      return { success: false, error: errorMessage };
    }
  }

  /**
   * 加载所有智能体状态快照
   *
   * @returns {Promise<{success: boolean, snapshots?: AgentSnapshot[], error?: string}>} 加载结果
   */
  async loadAllSnapshots(): Promise<{
    success: boolean;
    snapshots?: AgentSnapshot[];
    error?: string;
  }> {
    try {
      const data = await this._readStorageData();
      const snapshots = Object.values(data.snapshots);

      // 验证所有快照
      const validSnapshots: AgentSnapshot[] = [];
      const invalidSnapshots: string[] = [];

      for (const snapshot of snapshots) {
        const validation = this._validateSnapshot(snapshot);
        if (validation.valid) {
          validSnapshots.push(snapshot);
        } else {
          invalidSnapshots.push(snapshot.agentId);
          void this._logger?.warn?.('Invalid snapshot found', {
            agentId: snapshot.agentId,
            errors: validation.errors
          });
        }
      }

      if (invalidSnapshots.length > 0) {
        void this._logger?.warn?.('Some snapshots are invalid', {
          invalidCount: invalidSnapshots.length,
          invalidAgents: invalidSnapshots
        });
      }

      void this._logger?.info?.('Agent snapshots loaded', {
        total: snapshots.length,
        valid: validSnapshots.length,
        invalid: invalidSnapshots.length
      });

      return { success: true, snapshots: validSnapshots };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._logger?.error?.('Failed to load snapshots', {
        error: errorMessage
      });

      return { success: false, error: errorMessage };
    }
  }

  /**
   * 删除智能体状态快照
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{success: boolean, error?: string}>} 删除结果
   */
  async deleteSnapshot(agentId: string): Promise<{ success: boolean; error?: string }> {
    try {
      const data = await this._readStorageData();

      if (!(agentId in data.snapshots)) {
        return { success: false, error: `Snapshot not found for agent ${agentId}` };
      }

      delete data.snapshots[agentId];
      data.lastUpdated = new Date().toISOString();

      await this._writeStorageData(data);

      void this._logger?.info?.('Agent snapshot deleted', { agentId });

      return { success: true };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._logger?.error?.('Failed to delete snapshot', {
        agentId,
        error: errorMessage
      });

      return { success: false, error: errorMessage };
    }
  }

  /**
   * 清除所有快照
   *
   * @returns {Promise<{success: boolean, error?: string}>} 清除结果
   */
  async clearAllSnapshots(): Promise<{ success: boolean; error?: string }> {
    try {
      const data: PersistenceData = {
        snapshots: {},
        version: this._version,
        lastUpdated: new Date().toISOString()
      };

      await this._writeStorageData(data);

      void this._logger?.info?.('All snapshots cleared');

      return { success: true };
    } catch (error) {
      const errorMessage = error?.message || String(error);
      void this._logger?.error?.('Failed to clear snapshots', {
        error: errorMessage
      });

      return { success: false, error: errorMessage };
    }
  }

  /**
   * 验证快照数据
   *
   * @param {AgentSnapshot} snapshot - 快照数据
   * @returns {{valid: boolean, errors: string[]}} 验证结果
   * @private
   */
  _validateSnapshot(snapshot: AgentSnapshot): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    // 验证必需字段
    if (!snapshot.agentId || typeof snapshot.agentId !== 'string') {
      errors.push('Invalid or missing agentId');
    }

    if (!snapshot.status || !['active', 'paused', 'stopped', 'terminated'].includes(snapshot.status)) {
      errors.push('Invalid or missing status');
    }

    if (!snapshot.roleId || typeof snapshot.roleId !== 'string') {
      errors.push('Invalid or missing roleId');
    }

    if (!snapshot.roleName || typeof snapshot.roleName !== 'string') {
      errors.push('Invalid or missing roleName');
    }

    // 验证时间戳
    if (!(snapshot.timestamp instanceof Date) || isNaN(snapshot.timestamp.getTime())) {
      errors.push('Invalid timestamp');
    }

    // 验证转换历史
    if (!Array.isArray(snapshot.transitionHistory)) {
      errors.push('Invalid transition history');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * 读取存储数据
   *
   * @returns {Promise<PersistenceData>} 存储数据
   * @private
   */
  async _readStorageData(): Promise<PersistenceData> {
    try {
      const fs = await import('node:fs/promises');

      // 检查文件是否存在
      try {
        await fs.access(this._storagePath);
      } catch {
        // 文件不存在，返回空数据
        return {
          snapshots: {},
          version: this._version,
          lastUpdated: new Date().toISOString()
        };
      }

      // 读取文件
      const data = await fs.readFile(this._storagePath, 'utf8');
      const parsed = JSON.parse(data);

      // 转换日期字符串为Date对象
      for (const snapshot of Object.values(parsed.snapshots)) {
        snapshot.timestamp = new Date(snapshot.timestamp);
        if (Array.isArray(snapshot.transitionHistory)) {
          for (const log of snapshot.transitionHistory) {
            log.timestamp = new Date(log.timestamp);
          }
        }
      }

      return parsed;
    } catch (error) {
      void this._logger?.error?.('Failed to read storage data', {
        error: error?.message
      });

      // 返回空数据
      return {
        snapshots: {},
        version: this._version,
        lastUpdated: new Date().toISOString()
      };
    }
  }

  /**
   * 写入存储数据
   *
   * @param {PersistenceData} data - 存储数据
   * @returns {Promise<void>}
   * @private
   */
  async _writeStorageData(data: PersistenceData): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');

      // 确保目录存在
      await fs.mkdir(path.dirname(this._storagePath), { recursive: true });

      // 写入文件（使用原子写入，先写临时文件再重命名）
      const tempPath = `${this._storagePath}.tmp`;
      await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8');
      await fs.rename(tempPath, this._storagePath);

      void this._logger?.debug?.('Storage data written', {
        snapshotCount: Object.keys(data.snapshots).length,
        version: data.version
      });
    } catch (error) {
      void this._logger?.error?.('Failed to write storage data', {
        error: error?.message
      });
      throw error;
    }
  }

  /**
   * 获取存储统计信息
   *
   * @returns {Promise<{snapshotCount: number, totalSize: number, lastUpdated: Date|null}>} 统计信息
   */
  async getStats(): Promise<{
    snapshotCount: number;
    totalSize: number;
    lastUpdated: Date | null;
  }> {
    try {
      const fs = await import('node:fs/promises');

      const data = await this._readStorageData();
      const stats = await fs.stat(this._storagePath);

      return {
        snapshotCount: Object.keys(data.snapshots).length,
        totalSize: stats.size,
        lastUpdated: data.lastUpdated ? new Date(data.lastUpdated) : null
      };
    } catch (error) {
      void this._logger?.warn?.('Failed to get storage stats', {
        error: error?.message
      });

      return {
        snapshotCount: 0,
        totalSize: 0,
        lastUpdated: null
      };
    }
  }

  /**
   * 清理过期快照
   *
   * @param {number} maxAge - 最大年龄（毫秒）
   * @returns {Promise<{cleaned: number, remaining: number}>} 清理结果
   */
  async cleanupOldSnapshots(maxAge: number): Promise<{
    cleaned: number;
    remaining: number;
  }> {
    try {
      const data = await this._readStorageData();
      const now = Date.now();
      let cleaned = 0;

      for (const [agentId, snapshot] of Object.entries(data.snapshots)) {
        const age = now - snapshot.timestamp.getTime();
        if (age > maxAge) {
          delete data.snapshots[agentId];
          cleaned++;
        }
      }

      data.lastUpdated = new Date().toISOString();
      await this._writeStorageData(data);

      const remaining = Object.keys(data.snapshots).length;

      void this._logger?.info?.('Old snapshots cleaned up', {
        cleaned,
        remaining,
        maxAge
      });

      return { cleaned, remaining };
    } catch (error) {
      void this._logger?.error?.('Failed to cleanup old snapshots', {
        error: error?.message
      });

      return { cleaned: 0, remaining: 0 };
    }
  }

  /**
   * 销毁管理器，清理资源
   */
  destroy(): void {
    if (this._persistTimer) {
      clearTimeout(this._persistTimer);
      this._persistTimer = null;
    }
  }
}
