// @ts-nocheck
import { createNoopModuleLogger } from "../../utils/logger/logger.js";

/**
 * 健康检查配置
 */
export const HealthCheckConfig = {
  // 健康检查间隔（毫秒）
  intervalMs: 30000, // 30 秒

  // 检查超时时间（毫秒）
  timeoutMs: 10000, // 10 秒

  // 健康状态持续时间阈值（毫秒）
  // 服务需要保持健康状态多长时间才被认为是真正健康的
  healthyThresholdMs: 60000, // 1 分钟

  // 不健康状态持续时间阈值（毫秒）
  // 服务需要保持不健康状态多长时间才被认为是真正不健康的
  unhealthyThresholdMs: 30000, // 30 秒

  // 最大连续失败次数
  maxConsecutiveFailures: 3
};

/**
 * 健康状态
 */
export const HealthStatus = {
  HEALTHY: 'healthy',
  UNHEALTHY: 'unhealthy',
  UNKNOWN: 'unknown'
};

/**
 * 服务健康检查器
 */
export class HealthChecker {
  /**
   * @param {string} serviceId - 服务ID
   * @param {Function} checkFn - 健康检查函数
   * @param {object} config - 配置
   * @param {object} logger - 日志记录器
   */
  constructor(serviceId, checkFn, config = {}, logger = null) {
    this.serviceId = serviceId;
    this.checkFn = checkFn;
    this.config = { ...HealthCheckConfig, ...config };
    this.log = logger ?? createNoopModuleLogger();

    // 当前健康状态
    this._status = HealthStatus.UNKNOWN;

    // 健康状态变更时间
    this._lastStatusChangeTime = Date.now();

    // 连续成功/失败计数
    this._consecutiveSuccesses = 0;
    this._consecutiveFailures = 0;

    // 定时器
    this._intervalId = null;

    // 统计信息
    this._stats = {
      totalChecks: 0,
      successfulChecks: 0,
      failedChecks: 0,
      lastCheckTime: null,
      lastError: null
    };
  }

  /**
   * 启动健康检查
   */
  start() {
    if (this._intervalId !== null) {
      this.log.warn('健康检查已在运行', { serviceId: this.serviceId });
      return;
    }

    // 立即执行一次检查
    this._performCheck().catch(() => {});

    // 定期执行检查
    this._intervalId = setInterval(() => {
      this._performCheck().catch(() => {});
    }, this.config.intervalMs);

    this.log.info('健康检查已启动', {
      serviceId: this.serviceId,
      intervalSeconds: this.config.intervalMs / 1000
    });
  }

  /**
   * 停止健康检查
   */
  stop() {
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;

      this.log.info('健康检查已停止', { serviceId: this.serviceId });
    }
  }

  /**
   * 获取当前健康状态
   * @returns {string}
   */
  getStatus() {
    return this._status;
  }

  /**
   * 检查服务是否健康
   * @returns {boolean}
   */
  isHealthy() {
    return this._status === HealthStatus.HEALTHY;
  }

  /**
   * 执行健康检查
   * @private
   */
  async _performCheck() {
    const startTime = Date.now();

    try {
      // 设置超时
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error('健康检查超时'));
        }, this.config.timeoutMs);
      });

      // 执行检查
      await Promise.race([
        this.checkFn(),
        timeoutPromise
      ]);

      const latencyMs = Date.now() - startTime;

      // 记录成功
      this._stats.totalChecks++;
      this._stats.successfulChecks++;
      this._stats.lastCheckTime = new Date().toISOString();
      this._stats.lastError = null;

      this._consecutiveSuccesses++;
      this._consecutiveFailures = 0;

      // 检查是否需要更新状态
      await this._updateStatusIfNeeded(true);

      await this.log.debug('健康检查成功', {
        serviceId: this.serviceId,
        latencyMs,
        consecutiveSuccesses: this._consecutiveSuccesses
      });

    } catch (error) {
      const latencyMs = Date.now() - startTime;
      const errorMessage = error?.message ?? String(error);

      // 记录失败
      this._stats.totalChecks++;
      this._stats.failedChecks++;
      this._stats.lastCheckTime = new Date().toISOString();
      this._stats.lastError = errorMessage;

      this._consecutiveFailures++;
      this._consecutiveSuccesses = 0;

      // 检查是否需要更新状态
      await this._updateStatusIfNeeded(false);

      await this.log.warn('健康检查失败', {
        serviceId: this.serviceId,
        error: errorMessage,
        latencyMs,
        consecutiveFailures: this._consecutiveFailures
      });
    }
  }

  /**
   * 根据连续成功/失败次数更新健康状态
   * @private
   * @param {boolean} success - 是否成功
   */
  async _updateStatusIfNeeded(success) {
    const now = Date.now();
    const timeSinceLastChange = now - this._lastStatusChangeTime;

    if (success) {
      // 连续成功达到阈值，从不健康转为健康
      if (this._status === HealthStatus.UNHEALTHY &&
          this._consecutiveSuccesses >= this.config.maxConsecutiveFailures &&
          timeSinceLastChange >= this.config.healthyThresholdMs) {
        await this._transitionTo(HealthStatus.HEALTHY);
      }
      // 从未知转为健康
      else if (this._status === HealthStatus.UNKNOWN) {
        await this._transitionTo(HealthStatus.HEALTHY);
      }
    } else {
      // 连续失败达到阈值，从健康转为不健康
      if (this._status === HealthStatus.HEALTHY &&
          this._consecutiveFailures >= this.config.maxConsecutiveFailures &&
          timeSinceLastChange >= this.config.unhealthyThresholdMs) {
        await this._transitionTo(HealthStatus.UNHEALTHY);
      }
      // 从未知转为不健康
      else if (this._status === HealthStatus.UNKNOWN) {
        await this._transitionTo(HealthStatus.UNHEALTHY);
      }
    }
  }

  /**
   * 转换健康状态
   * @private
   * @param {string} newStatus - 新状态
   */
  async _transitionTo(newStatus) {
    if (this._status !== newStatus) {
      const previousStatus = this._status;
      this._status = newStatus;
      this._lastStatusChangeTime = Date.now();

      await this.log.info('服务健康状态变更', {
        serviceId: this.serviceId,
        previousStatus,
        newStatus
      });
    }
  }

  /**
   * 获取统计信息
   * @returns {object}
   */
  getStats() {
    return {
      ...this._stats,
      status: this._status,
      consecutiveSuccesses: this._consecutiveSuccesses,
      consecutiveFailures: this._consecutiveFailures,
      lastStatusChangeTime: this._lastStatusChangeTime
    };
  }

  /**
   * 重置统计信息
   */
  resetStats() {
    this._stats = {
      totalChecks: 0,
      successfulChecks: 0,
      failedChecks: 0,
      lastCheckTime: null,
      lastError: null
    };
    this._consecutiveSuccesses = 0;
    this._consecutiveFailures = 0;
  }
}
