/**
 * 熔断器模块
 *
 * 本模块实现熔断器模式，防止级联故障和雪崩效应。
 *
 * 【设计初衷】
 * 在分布式系统中，一个服务的故障可能导致级联失败，最终导致整个系统崩溃。
 * 熔断器模式可以在检测到故障时快速失败，防止资源耗尽和系统雪崩。
 *
 * 【主要功能】
 * 1. 状态管理：管理熔断器的三种状态（关闭、打开、半开）
 * 2. 故障检测：检测服务故障并触发熔断
 * 3. 自动恢复：在半开状态下尝试恢复服务
 * 4. 降级策略：提供降级方案
 *
 * 【与其他模块的关系】
 * - 与 FailoverManager 配合进行故障处理
 * - 与 HealthChecker 配合检测服务健康状态
 * - 使用 Runtime 的日志系统记录事件
 *
 * @module runtime/coordinator/circuit_breaker
 */

/**
 * Logger 接口
 */
interface Logger {
  warn?: (message: string, data?: Record<string, unknown>) => void;
  info?: (message: string, data?: Record<string, unknown>) => void;
}

/**
 * 熔断器状态
 */
export enum CircuitBreakerState {
  /** 关闭：正常工作 */
  CLOSED = 'closed',
  /** 打开：熔断触发，拒绝请求 */
  OPEN = 'open',
  /** 半开：尝试恢复 */
  HALF_OPEN = 'half_open'
}

/**
 * 熔断器配置
 */
export interface CircuitBreakerConfig {
  /** 失败阈值（连续失败次数） */
  failureThreshold?: number;
  /** 成功阈值（半开状态下连续成功次数） */
  successThreshold?: number;
  /** 超时时间（毫秒，打开状态下多久进入半开） */
  timeout?: number;
  /** 重试间隔（毫秒，半开状态下的重试间隔） */
  retryInterval?: number;
  /** 滑动窗口大小（用于计算失败率） */
  slidingWindowSize?: number;
  /** 失败率阈值（0-1） */
  failureRateThreshold?: number;
  /** 最小请求数（开始计算失败率的最小请求数） */
  minimumRequests?: number;
  /** 是否启用熔断器 */
  enabled?: boolean;
}

/**
 * 熔断器事件
 */
export interface CircuitBreakerEvent {
  /** 事件ID */
  id: string;
  /** 时间戳 */
  timestamp: number;
  /** 事件类型 */
  type: 'state_changed' | 'failure_detected' | 'recovery_attempted' | 'recovery_succeeded' | 'recovery_failed';
  /** 智能体ID */
  agentId: string;
  /** 旧状态 */
  oldState?: CircuitBreakerState;
  /** 新状态 */
  newState?: CircuitBreakerState;
  /** 详情 */
  details: Record<string, unknown>;
}

/**
 * 执行结果
 */
export interface ExecutionResult<T> {
  /** 是否成功 */
  success: boolean;
  /** 结果 */
  result?: T;
  /** 错误 */
  error?: Error;
  /** 是否被熔断器拒绝 */
  rejected?: boolean;
}

/**
 * 降级函数类型
 */
type FallbackFunction<T> = () => Promise<T> | T;

/**
 * 滑动窗口记录
 */
interface SlidingWindowRecord {
  /** 时间戳 */
  timestamp: number;
  /** 是否成功 */
  success: boolean;
}

/**
 * 熔断器统计信息
 */
interface CircuitBreakerStats {
  /** 总请求数 */
  totalRequests: number;
  /** 成功请求数 */
  successfulRequests: number;
  /** 失败请求数 */
  failedRequests: number;
  /** 被拒绝的请求数 */
  rejectedRequests: number;
  /** 当前失败率 */
  currentFailureRate: number;
  /** 状态转换次数 */
  stateTransitions: number;
}

/**
 * 熔断器错误类
 */
export class CircuitBreakerOpenError extends Error {
  constructor(message = '熔断器已打开，请求被拒绝') {
    super(message);
    this.name = 'CircuitBreakerOpenError';
  }
}

/**
 * 熔断器类
 */
export class CircuitBreaker {
  private agentId: string;
  private runtime: { log?: Logger } | undefined;
  private config: Required<CircuitBreakerConfig>;
  private state: CircuitBreakerState;
  private failureCount: number;
  private successCount: number;
  private lastFailureTime: number;
  private lastStateChange: number;
  private slidingWindow: SlidingWindowRecord[] = [];
  private stats: CircuitBreakerStats;
  private eventHistory: CircuitBreakerEvent[] = [];
  private eventCounter = 0;
  private fallbackHandlers = new Map<string, FallbackFunction<unknown>>();

  /**
   * 创建熔断器实例
   *
   * @param {string} agentId - 智能体ID
   * @param {object} runtime - Runtime 实例引用
   * @param {CircuitBreakerConfig} config - 配置选项
   */
  constructor(
    agentId: string,
    runtime: { log?: Logger } | undefined,
    config: CircuitBreakerConfig = {}
  ) {
    this.agentId = agentId;
    this.runtime = runtime;
    this.config = {
      failureThreshold: config.failureThreshold ?? 5,
      successThreshold: config.successThreshold ?? 2,
      timeout: config.timeout ?? 60000, // 1分钟
      retryInterval: config.retryInterval ?? 10000, // 10秒
      slidingWindowSize: config.slidingWindowSize ?? 100,
      failureRateThreshold: config.failureRateThreshold ?? 0.5,
      minimumRequests: config.minimumRequests ?? 10,
      enabled: config.enabled ?? true
    };

    this.state = CircuitBreakerState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = 0;
    this.lastStateChange = Date.now();

    this.stats = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      rejectedRequests: 0,
      currentFailureRate: 0,
      stateTransitions: 0
    };
  }

  /**
   * 执行函数（带熔断保护）
   *
   * @param {() => Promise<T>} fn - 要执行的函数
   * @param {FallbackFunction<T>} fallback - 降级函数
   * @returns {Promise<T>} 执行结果
   */
  async execute<T>(
    fn: () => Promise<T>,
    fallback?: FallbackFunction<T>
  ): Promise<T> {
    if (!this.config.enabled) {
      return await fn();
    }

    // 检查是否需要转换状态
    this.checkStateTransition();

    // 如果熔断器打开，拒绝请求
    if (this.state === CircuitBreakerState.OPEN) {
      this.stats.rejectedRequests++;
      this.stats.totalRequests++;

      // 尝试使用降级函数
      if (fallback) {
        void this.runtime?.log?.warn?.('熔断器已打开，使用降级方案', {
          agentId: this.agentId
        });
        return await fallback();
      }

      throw new CircuitBreakerOpenError();
    }

    this.stats.totalRequests++;

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  /**
   * 记录成功
   *
   * @private
   */
  private onSuccess(): void {
    this.successCount++;
    this.failureCount = 0;
    this.stats.successfulRequests++;

    this.addToSlidingWindow(true);

    // 半开状态下，如果连续成功次数达到阈值，关闭熔断器
    if (
      this.state === CircuitBreakerState.HALF_OPEN &&
      this.successCount >= this.config.successThreshold
    ) {
      this.transitionTo(CircuitBreakerState.CLOSED);
      this.recordEvent({
        id: `event_${++this.eventCounter}`,
        timestamp: Date.now(),
        type: 'recovery_succeeded',
        agentId: this.agentId,
        details: {
          successCount: this.successCount
        }
      });
    }
  }

  /**
   * 记录失败
   *
   * @private
   */
  private onFailure(): void {
    this.failureCount++;
    this.successCount = 0;
    this.stats.failedRequests++;
    this.lastFailureTime = Date.now();

    this.addToSlidingWindow(false);

    this.recordEvent({
      id: `event_${++this.eventCounter}`,
      timestamp: Date.now(),
      type: 'failure_detected',
      agentId: this.agentId,
      details: {
        failureCount: this.failureCount,
        failureRate: this.calculateFailureRate()
      }
    });

    // 检查是否需要打开熔断器
    if (this.shouldTrip()) {
      this.transitionTo(CircuitBreakerState.OPEN);
    }
  }

  /**
   * 添加到滑动窗口
   *
   * @param {boolean} success - 是否成功
   * @private
   */
  private addToSlidingWindow(success: boolean): void {
    this.slidingWindow.push({
      timestamp: Date.now(),
      success
    });

    // 限制窗口大小
    if (this.slidingWindow.length > this.config.slidingWindowSize) {
      this.slidingWindow.shift();
    }

    // 更新失败率
    this.stats.currentFailureRate = this.calculateFailureRate();
  }

  /**
   * 计算失败率
   *
   * @returns {number} 失败率（0-1）
   * @private
   */
  private calculateFailureRate(): number {
    if (this.slidingWindow.length < this.config.minimumRequests) {
      return 0;
    }

    const failures = this.slidingWindow.filter(r => !r.success).length;
    return failures / this.slidingWindow.length;
  }

  /**
   * 判断是否应该触发熔断
   *
   * @returns {boolean} 是否应该触发
   * @private
   */
  private shouldTrip(): boolean {
    // 检查连续失败次数
    if (this.failureCount >= this.config.failureThreshold) {
      return true;
    }

    // 检查失败率
    if (
      this.slidingWindow.length >= this.config.minimumRequests &&
      this.stats.currentFailureRate >= this.config.failureRateThreshold
    ) {
      return true;
    }

    return false;
  }

  /**
   * 检查状态转换
   *
   * @private
   */
  private checkStateTransition(): void {
    const now = Date.now();
    const timeSinceLastChange = now - this.lastStateChange;

    // 打开状态下，超时后进入半开状态
    if (this.state === CircuitBreakerState.OPEN && timeSinceLastChange >= this.config.timeout) {
      this.transitionTo(CircuitBreakerState.HALF_OPEN);
      this.recordEvent({
        id: `event_${++this.eventCounter}`,
        timestamp: now,
        type: 'recovery_attempted',
        agentId: this.agentId,
        details: {
          timeInOpenState: timeSinceLastChange
        }
      });
    }
  }

  /**
   * 转换到指定状态
   *
   * @param {CircuitBreakerState} newState - 新状态
   * @private
   */
  private transitionTo(newState: CircuitBreakerState): void {
    const oldState = this.state;
    this.state = newState;
    this.lastStateChange = Date.now();
    this.stats.stateTransitions++;

    // 重置计数器
    if (newState === CircuitBreakerState.CLOSED) {
      this.failureCount = 0;
      this.successCount = 0;
    } else if (newState === CircuitBreakerState.HALF_OPEN) {
      this.successCount = 0;
    }

    this.recordEvent({
      id: `event_${++this.eventCounter}`,
      timestamp: Date.now(),
      type: 'state_changed',
      agentId: this.agentId,
      oldState,
      newState,
      details: {}
    });

    void this.runtime?.log?.info?.('熔断器状态变更', {
      agentId: this.agentId,
      oldState,
      newState
    });
  }

  /**
   * 记录事件
   *
   * @param {CircuitBreakerEvent} event - 事件
   * @private
   */
  private recordEvent(event: CircuitBreakerEvent): void {
    this.eventHistory.push(event);

    // 保留最近1000条事件
    if (this.eventHistory.length > 1000) {
      this.eventHistory.shift();
    }
  }

  /**
   * 获取当前状态
   *
   * @returns {CircuitBreakerState} 当前状态
   */
  getState(): CircuitBreakerState {
    return this.state;
  }

  /**
   * 获取统计信息
   *
   * @returns {CircuitBreakerStats} 统计信息
   */
  getStats(): CircuitBreakerStats {
    return { ...this.stats };
  }

  /**
   * 获取事件历史
   *
   * @returns {CircuitBreakerEvent[]} 事件历史
   */
  getEventHistory(): CircuitBreakerEvent[] {
    return [...this.eventHistory];
  }

  /**
   * 手动重置熔断器
   *
   * @param {CircuitBreakerState} newState - 新状态（默认为关闭）
   */
  reset(newState: CircuitBreakerState = CircuitBreakerState.CLOSED): void {
    this.transitionTo(newState);
    this.failureCount = 0;
    this.successCount = 0;
    this.slidingWindow = [];

    void this.runtime?.log?.info?.('熔断器已重置', {
      agentId: this.agentId,
      newState
    });
  }

  /**
   * 设置降级处理函数
   *
   * @param {string} key - 降级函数键
   * @param {FallbackFunction<T>} fallback - 降级函数
   */
  setFallback<T>(key: string, fallback: FallbackFunction<T>): void {
    this.fallbackHandlers.set(key, fallback as FallbackFunction<unknown>);
  }

  /**
   * 移除降级处理函数
   *
   * @param {string} key - 降级函数键
   */
  removeFallback(key: string): void {
    this.fallbackHandlers.delete(key);
  }

  /**
   * 执行带降级的函数
   *
   * @param {string} fallbackKey - 降级函数键
   * @param {() => Promise<T>} fn - 要执行的函数
   * @returns {Promise<T>} 执行结果
   */
  async executeWithFallback<T>(
    fallbackKey: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const fallback = this.fallbackHandlers.get(fallbackKey) as FallbackFunction<T> | undefined;
    return await this.execute(fn, fallback);
  }

  /**
   * 更新配置
   *
   * @param {Partial<CircuitBreakerConfig>} config - 新配置
   */
  updateConfig(config: Partial<CircuitBreakerConfig>): void {
    this.config = { ...this.config, ...config };

    void this.runtime?.log?.info?.('熔断器配置已更新', {
      agentId: this.agentId,
      config
    });
  }

  /**
   * 获取配置
   *
   * @returns {Required<CircuitBreakerConfig>} 当前配置
   */
  getConfig(): Required<CircuitBreakerConfig> {
    return { ...this.config };
  }

  /**
   * 判断是否允许请求
   *
   * @returns {boolean} 是否允许
   */
  allowRequest(): boolean {
    this.checkStateTransition();
    return this.state !== CircuitBreakerState.OPEN;
  }
}

/**
 * 熔断器管理器
 * 管理多个智能体的熔断器
 */
export class CircuitBreakerManager {
  private runtime: { log?: Logger } | undefined;
  private circuitBreakers = new Map<string, CircuitBreaker>();
  private config: CircuitBreakerConfig;

  /**
   * 创建熔断器管理器实例
   *
   * @param {object} runtime - Runtime 实例引用
   * @param {CircuitBreakerConfig} defaultConfig - 默认配置
   */
  constructor(runtime: { log?: Logger } | undefined, defaultConfig: CircuitBreakerConfig = {}) {
    this.runtime = runtime;
    this.config = defaultConfig;
  }

  /**
   * 获取或创建熔断器
   *
   * @param {string} agentId - 智能体ID
   * @param {CircuitBreakerConfig} config - 配置（可选，覆盖默认配置）
   * @returns {CircuitBreaker} 熔断器实例
   */
  getOrCreateCircuitBreaker(
    agentId: string,
    config?: CircuitBreakerConfig
  ): CircuitBreaker {
    let breaker = this.circuitBreakers.get(agentId);

    if (!breaker) {
      breaker = new CircuitBreaker(
        agentId,
        this.runtime,
        config ?? this.config
      );
      this.circuitBreakers.set(agentId, breaker);
    }

    return breaker;
  }

  /**
   * 移除熔断器
   *
   * @param {string} agentId - 智能体ID
   */
  removeCircuitBreaker(agentId: string): void {
    this.circuitBreakers.delete(agentId);
  }

  /**
   * 获取所有熔断器
   *
   * @returns {Map<string, CircuitBreaker>} 熔断器映射
   */
  getAllCircuitBreakers(): Map<string, CircuitBreaker> {
    return new Map(this.circuitBreakers);
  }

  /**
   * 获取所有熔断器的状态
   *
   * @returns {Array<{agentId: string, state: CircuitBreakerState, stats: CircuitBreakerStats}>} 状态列表
   */
  getAllStates(): Array<{
    agentId: string;
    state: CircuitBreakerState;
    stats: CircuitBreakerStats;
  }> {
    const states: Array<{
      agentId: string;
      state: CircuitBreakerState;
      stats: CircuitBreakerStats;
    }> = [];

    for (const [agentId, breaker] of this.circuitBreakers) {
      states.push({
        agentId,
        state: breaker.getState(),
        stats: breaker.getStats()
      });
    }

    return states;
  }

  /**
   * 重置所有熔断器
   *
   * @param {CircuitBreakerState} newState - 新状态
   */
  resetAll(newState: CircuitBreakerState = CircuitBreakerState.CLOSED): void {
    for (const breaker of this.circuitBreakers.values()) {
      breaker.reset(newState);
    }

    void this.runtime?.log?.info?.('所有熔断器已重置', {
      count: this.circuitBreakers.size,
      newState
    });
  }

  /**
   * 生成熔断器报告
   *
   * @returns {object} 熔断器报告
   */
  generateReport(): {
    timestamp: number;
    totalBreakers: number;
    openBreakers: number;
    halfOpenBreakers: number;
    closedBreakers: number;
    totalRequests: number;
    totalRejectedRequests: number;
    overallFailureRate: number;
    breakerDetails: Array<{
      agentId: string;
      state: CircuitBreakerState;
      stats: CircuitBreakerStats;
    }>;
  } {
    let openCount = 0;
    let halfOpenCount = 0;
    let closedCount = 0;
    let totalRequests = 0;
    let totalRejected = 0;
    let totalFailures = 0;

    const breakerDetails: Array<{
      agentId: string;
      state: CircuitBreakerState;
      stats: CircuitBreakerStats;
    }> = [];

    for (const [agentId, breaker] of this.circuitBreakers) {
      const state = breaker.getState();
      const stats = breaker.getStats();

      switch (state) {
        case CircuitBreakerState.OPEN:
          openCount++;
          break;
        case CircuitBreakerState.HALF_OPEN:
          halfOpenCount++;
          break;
        case CircuitBreakerState.CLOSED:
          closedCount++;
          break;
      }

      totalRequests += stats.totalRequests;
      totalRejected += stats.rejectedRequests;
      totalFailures += stats.failedRequests;

      breakerDetails.push({
        agentId,
        state,
        stats
      });
    }

    return {
      timestamp: Date.now(),
      totalBreakers: this.circuitBreakers.size,
      openBreakers: openCount,
      halfOpenBreakers: halfOpenCount,
      closedBreakers: closedCount,
      totalRequests,
      totalRejectedRequests: totalRejected,
      overallFailureRate: totalRequests > 0 ? totalFailures / totalRequests : 0,
      breakerDetails
    };
  }
}
