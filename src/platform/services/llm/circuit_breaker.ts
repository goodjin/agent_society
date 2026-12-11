// @ts-nocheck
import { createNoopModuleLogger } from "../../utils/logger/logger.js";

/**
 * 熔断器状态
 */
export const CircuitBreakerState = {
  CLOSED: 'closed',     // 关闭状态：正常工作
  OPEN: 'open',         // 开启状态：熔断中，拒绝请求
  HALF_OPEN: 'half_open' // 半开状态：尝试恢复
};

/**
 * 熔断器配置
 */
export const CircuitBreakerConfig = {
  // 失败阈值：连续失败多少次后熔断
  failureThreshold: 5,

  // 超时阈值：连续超时多少次后熔断
  timeoutThreshold: 3,

  // 熔断持续时间：熔断后多久尝试恢复（毫秒）
  resetTimeoutMs: 60000, // 1 分钟

  // 半开状态允许的测试请求数
  halfOpenMaxCalls: 3,

  // 半开状态成功阈值：成功多少次后恢复到关闭状态
  halfOpenSuccessThreshold: 2,

  // 统计窗口大小（用于计算失败率）
  slidingWindowSize: 100,

  // 失败率阈值：失败率超过此值时熔断（0-1）
  failureRateThreshold: 0.5
};

/**
 * 熔断器：防止级联故障，自动隔离故障服务
 *
 * 工作原理：
 * 1. 关闭状态 (CLOSED)：正常请求，统计失败率
 * 2. 开启状态 (OPEN)：熔断中，直接拒绝请求
 * 3. 半开状态 (HALF_OPEN)：允许少量请求测试服务是否恢复
 */
export class CircuitBreaker {
  /**
   * @param {string} serviceId - 服务ID
   * @param {object} config - 熔断器配置
   * @param {object} logger - 日志记录器
   */
  constructor(serviceId, config = {}, logger = null) {
    this.serviceId = serviceId;
    this.config = { ...CircuitBreakerConfig, ...config };
    this.log = logger ?? createNoopModuleLogger();

    // 当前状态
    this._state = CircuitBreakerState.CLOSED;

    // 统计信息
    this._stats = {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      timeoutCalls: 0,
      rejectedCalls: 0
    };

    // 滑动窗口：记录最近的调用结果
    this._slidingWindow = [];

    // 连续失败/超时计数
    this._consecutiveFailures = 0;
    this._consecutiveTimeouts = 0;

    // 状态变更时间
    this._lastStateChangeTime = Date.now();
    this._lastFailureTime = null;

    // 半开状态测试计数
    this._halfOpenCalls = 0;
    this._halfOpenSuccesses = 0;
  }

  /**
   * 获取当前状态
   * @returns {string}
   */
  getState() {
    return this._state;
  }

  /**
   * 检查是否允许执行请求
   * @returns {{allowed: boolean, reason?: string}}
   */
  async canExecute() {
    const now = Date.now();

    // 如果在开启状态，检查是否可以进入半开状态
    if (this._state === CircuitBreakerState.OPEN) {
      const timeSinceLastChange = now - this._lastStateChangeTime;

      if (timeSinceLastChange >= this.config.resetTimeoutMs) {
        await this._transitionToHalfOpen();
        return { allowed: true, reason: '半开状态测试' };
      }

      this._stats.rejectedCalls++;
      return {
        allowed: false,
        reason: `熔断中，${Math.ceil((this.config.resetTimeoutMs - timeSinceLastChange) / 1000)}秒后重试`
      };
    }

    // 半开状态限制请求数
    if (this._state === CircuitBreakerState.HALF_OPEN) {
      if (this._halfOpenCalls >= this.config.halfOpenMaxCalls) {
        this._stats.rejectedCalls++;
        return { allowed: false, reason: '半开状态测试次数已满' };
      }
    }

    return { allowed: true };
  }

  /**
   * 记录成功调用
   */
  async recordSuccess() {
    this._stats.totalCalls++;
    this._stats.successfulCalls++;
    this._consecutiveFailures = 0;
    this._consecutiveTimeouts = 0;

    // 更新滑动窗口
    this._updateSlidingWindow(true);

    // 半开状态：检查是否可以恢复到关闭状态
    if (this._state === CircuitBreakerState.HALF_OPEN) {
      this._halfOpenSuccesses++;

      if (this._halfOpenSuccesses >= this.config.halfOpenSuccessThreshold) {
        await this._transitionToClosed();
      }
    }
  }

  /**
   * 记录失败调用
   * @param {Error} error - 错误对象
   */
  async recordFailure(error) {
    this._stats.totalCalls++;
    this._stats.failedCalls++;
    this._consecutiveFailures++;
    this._lastFailureTime = Date.now();

    // 更新滑动窗口
    this._updateSlidingWindow(false);

    // 检查是否需要熔断
    await this._checkThresholds();
  }

  /**
   * 记录超时调用
   */
  async recordTimeout() {
    this._stats.totalCalls++;
    this._stats.timeoutCalls++;
    this._consecutiveTimeouts++;
    this._consecutiveFailures++;
    this._lastFailureTime = Date.now();

    // 更新滑动窗口
    this._updateSlidingWindow(false);

    // 检查是否需要熔断
    await this._checkThresholds();
  }

  /**
   * 检查是否达到熔断阈值
   * @private
   */
  async _checkThresholds() {
    // 检查连续失败次数
    if (this._consecutiveFailures >= this.config.failureThreshold) {
      await this._transitionToOpen('连续失败');
      return;
    }

    // 检查连续超时次数
    if (this._consecutiveTimeouts >= this.config.timeoutThreshold) {
      await this._transitionToOpen('连续超时');
      return;
    }

    // 检查失败率
    const failureRate = this._calculateFailureRate();
    if (this._stats.totalCalls >= 10 && failureRate >= this.config.failureRateThreshold) {
      await this._transitionToOpen(`失败率过高: ${(failureRate * 100).toFixed(1)}%`);
      return;
    }
  }

  /**
   * 计算失败率
   * @private
   * @returns {number}
   */
  _calculateFailureRate() {
    if (this._slidingWindow.length === 0) {
      return 0;
    }

    const failures = this._slidingWindow.filter(r => !r.success).length;
    return failures / this._slidingWindow.length;
  }

  /**
   * 更新滑动窗口
   * @private
   * @param {boolean} success - 是否成功
   */
  _updateSlidingWindow(success) {
    this._slidingWindow.push({ success, timestamp: Date.now() });

    // 保持窗口大小
    if (this._slidingWindow.length > this.config.slidingWindowSize) {
      this._slidingWindow.shift();
    }
  }

  /**
   * 转换到开启状态（熔断）
   * @private
   * @param {string} reason - 原因
   */
  async _transitionToOpen(reason) {
    if (this._state !== CircuitBreakerState.OPEN) {
      const previousState = this._state;
      this._state = CircuitBreakerState.OPEN;
      this._lastStateChangeTime = Date.now();
      this._halfOpenCalls = 0;
      this._halfOpenSuccesses = 0;

      await this.log.warn('熔断器已开启', {
        serviceId: this.serviceId,
        reason,
        previousState,
        consecutiveFailures: this._consecutiveFailures,
        consecutiveTimeouts: this._consecutiveTimeouts,
        resetTimeoutSeconds: this.config.resetTimeoutMs / 1000
      });
    }
  }

  /**
   * 转换到半开状态（测试恢复）
   * @private
   */
  async _transitionToHalfOpen() {
    const previousState = this._state;
    this._state = CircuitBreakerState.HALF_OPEN;
    this._lastStateChangeTime = Date.now();
    this._halfOpenCalls = 0;
    this._halfOpenSuccesses = 0;

    await this.log.info('熔断器进入半开状态', {
      serviceId: this.serviceId,
      previousState,
      maxTestCalls: this.config.halfOpenMaxCalls
    });
  }

  /**
   * 转换到关闭状态（恢复正常）
   * @private
   */
  async _transitionToClosed() {
    const previousState = this._state;
    this._state = CircuitBreakerState.CLOSED;
    this._lastStateChangeTime = Date.now();
    this._consecutiveFailures = 0;
    this._consecutiveTimeouts = 0;
    this._halfOpenCalls = 0;
    this._halfOpenSuccesses = 0;

    await this.log.info('熔断器已关闭，服务恢复正常', {
      serviceId: this.serviceId,
      previousState
    });
  }

  /**
   * 重置熔断器
   */
  async reset() {
    const previousState = this._state;
    this._state = CircuitBreakerState.CLOSED;
    this._stats = {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      timeoutCalls: 0,
      rejectedCalls: 0
    };
    this._slidingWindow = [];
    this._consecutiveFailures = 0;
    this._consecutiveTimeouts = 0;
    this._lastStateChangeTime = Date.now();
    this._lastFailureTime = null;
    this._halfOpenCalls = 0;
    this._halfOpenSuccesses = 0;

    await this.log.info('熔断器已重置', {
      serviceId: this.serviceId,
      previousState
    });
  }

  /**
   * 获取统计信息
   * @returns {object}
   */
  getStats() {
    return {
      ...this._stats,
      state: this._state,
      consecutiveFailures: this._consecutiveFailures,
      consecutiveTimeouts: this._consecutiveTimeouts,
      failureRate: this._calculateFailureRate(),
      lastFailureTime: this._lastFailureTime,
      lastStateChangeTime: this._lastStateChangeTime
    };
  }
}
