/**
 * 智能体状态管理器
 * 
 * 负责跟踪和管理智能体的运行状态
 */

/**
 * 智能体状态枚举
 */
export enum AgentStatus {
  Initializing = 'initializing',
  Idle = 'idle',
  Processing = 'processing',
  Waiting = 'waiting',
  Suspended = 'suspended',
  Terminated = 'terminated',
  Error = 'error'
}

/**
 * 状态变化记录
 */
export interface StateChange {
  agentId: string;
  oldState: AgentStatus | null;
  newState: AgentStatus;
  timestamp: Date;
  reason?: string;
}

/**
 * 状态统计信息
 */
export interface StateStats {
  totalAgents: number;
  stateDistribution: Record<AgentStatus, number>;
  totalTransitions: number;
}

/**
 * 状态变化事件类型
 */
export enum StateEventType {
  StateChanged = 'agent:state_changed'
}

/**
 * 状态变化事件数据
 */
export interface StateEvent {
  type: StateEventType;
  agentId: string;
  data: {
    oldState: AgentStatus | null;
    newState: AgentStatus;
    reason?: string;
  };
  timestamp: Date;
}

/**
 * 事件总线接口
 */
export interface EventBus {
  emit(event: string, data: any): void;
}

/**
 * 日志器接口
 */
export interface Logger {
  info(message: string, meta?: any): void;
  warn(message: string, meta?: any): void;
  error(message: string, meta?: any): void;
  debug(message: string, meta?: any): void;
}

/**
 * 智能体状态管理器类
 */
export class AgentStateManager {
  private agentStates: Map<string, AgentStatus>;
  private stateHistory: Map<string, StateChange[]>;
  private transitionCounts: Map<string, number>;
  private eventBus?: EventBus;
  private logger?: Logger;
  private disposed: boolean;

  // 有效的状态转换
  private static readonly VALID_TRANSITIONS: Map<AgentStatus, Set<AgentStatus>> = new Map([
    [AgentStatus.Initializing, new Set([AgentStatus.Idle, AgentStatus.Terminated, AgentStatus.Error])],
    [AgentStatus.Idle, new Set([AgentStatus.Processing, AgentStatus.Waiting, AgentStatus.Suspended, AgentStatus.Terminated, AgentStatus.Error])],
    [AgentStatus.Processing, new Set([AgentStatus.Idle, AgentStatus.Error, AgentStatus.Terminated])],
    [AgentStatus.Waiting, new Set([AgentStatus.Idle, AgentStatus.Terminated, AgentStatus.Error])],
    [AgentStatus.Suspended, new Set([AgentStatus.Idle, AgentStatus.Terminated, AgentStatus.Error])],
    [AgentStatus.Error, new Set([AgentStatus.Idle, AgentStatus.Terminated])],
    [AgentStatus.Terminated, new Set()] // 终止状态不能转换
  ]);

  constructor(eventBus?: EventBus, logger?: Logger) {
    this.agentStates = new Map();
    this.stateHistory = new Map();
    this.transitionCounts = new Map();
    this.eventBus = eventBus;
    this.logger = logger;
    this.disposed = false;
  }

  /**
   * 更新智能体状态
   * @param agentId 智能体 ID
   * @param newState 新状态
   * @param reason 状态变更原因
   * @throws Error 如果状态转换无效或管理器已销毁
   */
  updateState(agentId: string, newState: AgentStatus, reason?: string): void {
    this.assertNotDisposed();

    const oldState = this.agentStates.get(agentId);

    // 验证状态转换
    this.validateStateTransition(oldState, newState);

    // 记录状态变化
    const stateChange: StateChange = {
      agentId,
      oldState: oldState || null,
      newState,
      timestamp: new Date(),
      reason
    };

    // 保存状态
    this.agentStates.set(agentId, newState);

    // 记录历史
    const history = this.stateHistory.get(agentId) || [];
    history.push(stateChange);
    this.stateHistory.set(agentId, history);

    // 更新转换计数
    const count = this.transitionCounts.get(agentId) || 0;
    this.transitionCounts.set(agentId, count + 1);

    // 发布状态变化事件
    this.emitStateChangeEvent(stateChange);

    this.logDebug(`Agent state changed: ${agentId}`, {
      oldState,
      newState,
      reason
    });
  }

  /**
   * 获取智能体当前状态
   * @param agentId 智能体 ID
   * @returns 当前状态，不存在或已销毁则返回 undefined
   */
  getState(agentId: string): AgentStatus | undefined {
    if (this.disposed) {
      return undefined;
    }
    return this.agentStates.get(agentId);
  }

  /**
   * 获取状态历史
   * @param agentId 智能体 ID
   * @param options 选项
   * @returns 状态变化历史
   */
  getHistory(agentId: string, options?: { limit?: number; offset?: number }): StateChange[] {
    if (this.disposed) {
      return [];
    }

    const history = this.stateHistory.get(agentId);
    if (!history) {
      return [];
    }

    let result = [...history];

    // 应用 offset
    if (options?.offset) {
      result = result.slice(options.offset);
    }

    // 应用 limit
    if (options?.limit && options.limit > 0) {
      result = result.slice(0, options.limit);
    }

    return result;
  }

  /**
   * 获取最新的状态变化
   * @param agentId 智能体 ID
   * @param count 获取的数量，默认 1
   * @returns 最新的状态变化列表（按时间倒序）
   */
  getLatestHistory(agentId: string, count: number = 1): StateChange[] {
    if (this.disposed) {
      return [];
    }

    const history = this.stateHistory.get(agentId);
    if (!history) {
      return [];
    }

    // 返回最新的 count 条记录，按时间倒序
    return history.slice(-count).reverse();
  }

  /**
   * 获取处于指定状态的所有智能体 ID
   * @param state 状态
   * @returns 智能体 ID 列表
   */
  getAgentsByState(state: AgentStatus): string[] {
    if (this.disposed) {
      return [];
    }

    const agentIds: string[] = [];
    for (const [agentId, agentState] of this.agentStates.entries()) {
      if (agentState === state) {
        agentIds.push(agentId);
      }
    }

    return agentIds;
  }

  /**
   * 获取活跃的智能体（非 terminated 状态）
   * @returns 智能体 ID 列表
   */
  getActiveAgents(): string[] {
    if (this.disposed) {
      return [];
    }

    const activeAgents: string[] = [];
    for (const [agentId, state] of this.agentStates.entries()) {
      if (state !== AgentStatus.Terminated) {
        activeAgents.push(agentId);
      }
    }

    return activeAgents;
  }

  /**
   * 获取状态转换次数
   * @param agentId 智能体 ID
   * @returns 转换次数
   */
  getTransitionCount(agentId: string): number {
    if (this.disposed) {
      return 0;
    }
    return this.transitionCounts.get(agentId) || 0;
  }

  /**
   * 清除历史记录
   * @param agentId 智能体 ID，不指定则清除所有
   */
  clearHistory(agentId?: string): void {
    this.assertNotDisposed();

    if (agentId) {
      this.stateHistory.delete(agentId);
    } else {
      this.stateHistory.clear();
    }

    this.logDebug(`State history cleared${agentId ? ` for agent ${agentId}` : ''}`);
  }

  /**
   * 获取状态统计信息
   * @returns 统计信息
   */
  getStats(): StateStats {
    if (this.disposed) {
      const stateDistribution: Record<AgentStatus, number> = {
        [AgentStatus.Initializing]: 0,
        [AgentStatus.Idle]: 0,
        [AgentStatus.Processing]: 0,
        [AgentStatus.Waiting]: 0,
        [AgentStatus.Suspended]: 0,
        [AgentStatus.Terminated]: 0,
        [AgentStatus.Error]: 0
      };

      return {
        totalAgents: 0,
        stateDistribution,
        totalTransitions: 0
      };
    }

    const stateDistribution: Record<AgentStatus, number> = {
      [AgentStatus.Initializing]: 0,
      [AgentStatus.Idle]: 0,
      [AgentStatus.Processing]: 0,
      [AgentStatus.Waiting]: 0,
      [AgentStatus.Suspended]: 0,
      [AgentStatus.Terminated]: 0,
      [AgentStatus.Error]: 0
    };

    // 统计各状态的智能体数量
    for (const state of this.agentStates.values()) {
      stateDistribution[state]++;
    }

    // 统计总转换次数
    const totalTransitions = Array.from(this.transitionCounts.values())
      .reduce((sum, count) => sum + count, 0);

    return {
      totalAgents: this.agentStates.size,
      stateDistribution,
      totalTransitions
    };
  }

  /**
   * 验证状态转换是否有效
   * @param oldState 旧状态
   * @param newState 新状态
   * @throws Error 如果状态转换无效
   */
  private validateStateTransition(oldState: AgentStatus | undefined, newState: AgentStatus): void {
    // 如果是第一次设置状态，允许任何状态
    if (!oldState) {
      return;
    }

    // 获取允许的转换目标状态
    const allowedTransitions = AgentStateManager.VALID_TRANSITIONS.get(oldState);
    
    if (!allowedTransitions || !allowedTransitions.has(newState)) {
      throw new Error(
        `Invalid state transition from ${oldState} to ${newState}. ` +
        `Allowed transitions: ${Array.from(allowedTransitions || []).join(', ')}`
      );
    }
  }

  /**
   * 发布状态变化事件
   * @param stateChange 状态变化
   */
  private emitStateChangeEvent(stateChange: StateChange): void {
    if (this.eventBus) {
      const event: StateEvent = {
        type: StateEventType.StateChanged,
        agentId: stateChange.agentId,
        data: {
          oldState: stateChange.oldState,
          newState: stateChange.newState,
          reason: stateChange.reason
        },
        timestamp: stateChange.timestamp
      };
      this.eventBus.emit(StateEventType.StateChanged, event);
    }
  }

  /**
   * 记录调试日志
   * @param message 消息
   * @param meta 元数据
   */
  private logDebug(message: string, meta?: any): void {
    if (this.logger) {
      this.logger.debug(message, meta);
    }
  }

  /**
   * 断言管理器未销毁
   * @throws Error 如果管理器已销毁
   */
  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('AgentStateManager has been disposed');
    }
  }

  /**
   * 销毁管理器
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.logDebug('AgentStateManager disposing');

    this.agentStates.clear();
    this.stateHistory.clear();
    this.transitionCounts.clear();
    this.disposed = true;

    this.logDebug('AgentStateManager disposed');
  }
}

/**
 * 工厂函数：创建智能体状态管理器
 * @param eventBus 事件总线
 * @param logger 日志器
 * @returns 智能体状态管理器实例
 */
export function createAgentStateManager(eventBus?: EventBus, logger?: Logger): AgentStateManager {
  return new AgentStateManager(eventBus, logger);
}
