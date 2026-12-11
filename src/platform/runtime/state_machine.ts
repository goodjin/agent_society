// @ts-nocheck
/**
 * 智能体状态机模块
 *
 * 本模块负责管理智能体的生命周期状态转换，确保状态转换的合法性和一致性。
 *
 * 【主要功能】
 * 1. 状态转换验证：确保只有合法的状态转换才能执行
 * 2. 状态转换执行：执行合法的状态转换
 * 3. 状态转换日志：记录所有状态转换历史
 * 4. 状态查询：查询当前状态和历史状态
 *
 * 【状态转换规则】
 * - active -> paused, stopped, terminated
 * - paused -> active, stopped, terminated
 * - stopped -> terminated
 * - terminated -> (无，终止状态)
 *
 * @module runtime/state_machine
 */

import { AgentStatus } from "../../types/global.js";

/**
 * 状态转换日志条目
 */
export interface StateTransitionLog {
  /** 智能体ID */
  agentId: string;
  /** 转换前的状态 */
  fromState: AgentStatus;
  /** 转换后的状态 */
  toState: AgentStatus;
  /** 转换时间戳 */
  timestamp: Date;
  /** 转换原因 */
  reason?: string;
  /** 附加元数据 */
  metadata?: Record<string, unknown>;
}

/**
 * 状态转换错误
 */
export class InvalidStateTransitionError extends Error {
  /** 当前状态 */
  readonly currentState: AgentStatus;
  /** 目标状态 */
  readonly targetState: AgentStatus;

  constructor(currentState: AgentStatus, targetState: AgentStatus) {
    super(`Invalid state transition from ${currentState} to ${targetState}`);
    this.name = 'InvalidStateTransitionError';
    this.currentState = currentState;
    this.targetState = targetState;
  }
}

/**
 * 状态转换结果
 */
export type StateTransitionResult =
  | { success: true; previousState: AgentStatus }
  | { success: false; error: string };

/**
 * 状态机类
 *
 * 管理单个智能体的状态转换
 */
export class StateMachine {
  /** 当前状态 */
  private _currentState: AgentStatus;
  /** 状态转换日志 */
  private _transitionLog: StateTransitionLog[];
  /** 日志记录器 */
  private _logger: any;

  /**
   * 状态转换规则表
   * 定义每个状态可以转换到的目标状态列表
   */
  private static readonly TRANSITION_RULES: Record<AgentStatus, AgentStatus[]> = {
    'active': ['paused', 'stopped', 'terminated'],
    'paused': ['active', 'stopped', 'terminated'],
    'stopped': ['terminated'],
    'terminated': []
  };

  /**
   * 创建状态机实例
   *
   * @param {object} options - 配置选项
   * @param {AgentStatus} options.initialState - 初始状态
   * @param {object} options.logger - 日志记录器
   */
  constructor(options: { initialState: AgentStatus; logger?: any }) {
    this._currentState = options.initialState;
    this._transitionLog = [];
    this._logger = options.logger || null;

    // 记录初始状态
    this._logTransition({
      agentId: 'unknown',
      fromState: options.initialState,
      toState: options.initialState,
      timestamp: new Date(),
      reason: 'initial_state'
    });
  }

  /**
   * 获取当前状态
   *
   * @returns {AgentStatus} 当前状态
   */
  get currentState(): AgentStatus {
    return this._currentState;
  }

  /**
   * 检查是否可以转换到目标状态
   *
   * @param {AgentStatus} targetState - 目标状态
   * @returns {boolean} 是否可以转换
   */
  canTransitionTo(targetState: AgentStatus): boolean {
    // 如果当前状态和目标状态相同，不允许转换
    if (this._currentState === targetState) {
      return false;
    }

    const allowedTargets = StateMachine.TRANSITION_RULES[this._currentState];
    return allowedTargets.includes(targetState);
  }

  /**
   * 获取当前状态允许转换到的目标状态列表
   *
   * @returns {AgentStatus[]} 允许的目标状态列表
   */
  getAllowedTransitions(): AgentStatus[] {
    return [...StateMachine.TRANSITION_RULES[this._currentState]];
  }

  /**
   * 执行状态转换
   *
   * @param {object} options - 转换选项
   * @param {AgentStatus} options.targetState - 目标状态
   * @param {string} options.agentId - 智能体ID
   * @param {string} [options.reason] - 转换原因
   * @param {Record<string, unknown>} [options.metadata] - 附加元数据
   * @returns {StateTransitionResult} 转换结果
   */
  transitionTo(options: {
    targetState: AgentStatus;
    agentId: string;
    reason?: string;
    metadata?: Record<string, unknown>;
  }): StateTransitionResult {
    const { targetState, agentId, reason, metadata } = options;

    // 验证转换是否合法
    if (!this.canTransitionTo(targetState)) {
      const error = `Cannot transition from ${this._currentState} to ${targetState}`;

      // 记录非法转换尝试
      void this._logger?.warn?.('Invalid state transition attempted', {
        agentId,
        currentState: this._currentState,
        targetState,
        reason
      });

      return { success: false, error };
    }

    // 执行转换
    const previousState = this._currentState;
    this._currentState = targetState;

    // 记录转换
    this._logTransition({
      agentId,
      fromState: previousState,
      toState: targetState,
      timestamp: new Date(),
      reason,
      metadata
    });

    // 记录日志
    void this._logger?.info?.('Agent state transition', {
      agentId,
      fromState: previousState,
      toState: targetState,
      reason
    });

    return { success: true, previousState };
  }

  /**
   * 强制设置状态（跳过验证）
   *
   * ⚠️ 警告：此方法跳过状态转换验证，仅在恢复状态等特殊场景使用
   *
   * @param {AgentStatus} newState - 新状态
   * @param {string} agentId - 智能体ID
   * @param {string} [reason] - 设置原因
   */
  forceSetState(newState: AgentStatus, agentId: string, reason?: string): void {
    const previousState = this._currentState;
    this._currentState = newState;

    this._logTransition({
      agentId,
      fromState: previousState,
      toState: newState,
      timestamp: new Date(),
      reason: reason || 'force_set_state'
    });

    void this._logger?.info?.('Agent state force set', {
      agentId,
      fromState: previousState,
      toState: newState,
      reason
    });
  }

  /**
   * 获取状态转换历史
   *
   * @param {object} options - 查询选项
   * @param {Date} [options.startTime] - 开始时间
   * @param {Date} [options.endTime] - 结束时间
   * @returns {StateTransitionLog[]} 状态转换历史
   */
  getTransitionHistory(options?: {
    startTime?: Date;
    endTime?: Date;
  }): StateTransitionLog[] {
    let history = [...this._transitionLog];

    // 应用时间过滤
    if (options?.startTime) {
      history = history.filter(log => log.timestamp >= options.startTime);
    }
    if (options?.endTime) {
      history = history.filter(log => log.timestamp <= options.endTime);
    }

    return history;
  }

  /**
   * 获取最后一次状态转换
   *
   * @returns {StateTransitionLog|null} 最后一次转换，如果没有则返回null
   */
  getLastTransition(): StateTransitionLog | null {
    if (this._transitionLog.length === 0) {
      return null;
    }
    return this._transitionLog[this._transitionLog.length - 1];
  }

  /**
   * 清除状态转换历史
   *
   * @param {object} options - 清除选项
   * @param {Date} [options.beforeTime] - 清除此时间之前的历史
   */
  clearTransitionHistory(options?: { beforeTime?: Date }): void {
    if (options?.beforeTime) {
      this._transitionLog = this._transitionLog.filter(
        log => log.timestamp >= options.beforeTime
      );
    } else {
      this._transitionLog = [];
    }
  }

  /**
   * 记录状态转换
   *
   * @param {StateTransitionLog} log - 转换日志
   * @private
   */
  private _logTransition(log: StateTransitionLog): void {
    this._transitionLog.push(log);

    // 限制日志大小（最多保留1000条）
    if (this._transitionLog.length > 1000) {
      this._transitionLog = this._transitionLog.slice(-1000);
    }
  }
}

/**
 * 状态机管理器
 *
 * 管理所有智能体的状态机实例
 */
export class StateMachineManager {
  /** 状态机实例映射 */
  private _machines: Map<string, StateMachine>;
  /** 日志记录器 */
  private _logger: any;

  /**
   * 创建状态机管理器实例
   *
   * @param {object} options - 配置选项
   * @param {object} options.logger - 日志记录器
   */
  constructor(options: { logger?: any } = {}) {
    this._machines = new Map();
    this._logger = options.logger || null;
  }

  /**
   * 创建或获取智能体的状态机
   *
   * @param {string} agentId - 智能体ID
   * @param {AgentStatus} initialState - 初始状态
   * @returns {StateMachine} 状态机实例
   */
  getOrCreateMachine(agentId: string, initialState: AgentStatus = 'active'): StateMachine {
    if (!this._machines.has(agentId)) {
      const machine = new StateMachine({
        initialState,
        logger: this._logger
      });
      this._machines.set(agentId, machine);
    }
    return this._machines.get(agentId);
  }

  /**
   * 获取智能体的状态机
   *
   * @param {string} agentId - 智能体ID
   * @returns {StateMachine|undefined} 状态机实例，不存在则返回undefined
   */
  getMachine(agentId: string): StateMachine | undefined {
    return this._machines.get(agentId);
  }

  /**
   * 移除智能体的状态机
   *
   * @param {string} agentId - 智能体ID
   * @returns {boolean} 是否成功移除
   */
  removeMachine(agentId: string): boolean {
    return this._machines.delete(agentId);
  }

  /**
   * 获取所有智能体的状态
   *
   * @returns {Map<string, AgentStatus>} 智能体ID到状态的映射
   */
  getAllStates(): Map<string, AgentStatus> {
    const states = new Map<string, AgentStatus>();
    for (const [agentId, machine] of this._machines) {
      states.set(agentId, machine.currentState);
    }
    return states;
  }

  /**
   * 清除所有状态机
   */
  clear(): void {
    this._machines.clear();
  }

  /**
   * 获取状态机数量
   *
   * @returns {number} 状态机数量
   */
  get size(): number {
    return this._machines.size;
  }
}
