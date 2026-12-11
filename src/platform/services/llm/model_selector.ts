// @ts-nocheck
import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import { CircuitBreaker } from './circuit_breaker.js';
import { HealthChecker } from './health_checker.js';

/**
 * 简化的模型选择器：基于权重随机选择
 * 支持智能体级 LLM 缓存（root 除外）
 * 支持服务健康检查和熔断器
 * 支持故障转移
 */
export class ModelSelector {
  /**
   * @param {{
   *   serviceRegistry: object,
   *   logger?: object,
   *   enableCache?: boolean,
   *   enableCircuitBreaker?: boolean,
   *   enableHealthCheck?: boolean
   * }} options
   */
  constructor(options) {
    this.serviceRegistry = options.serviceRegistry;
    this.log = options.logger ?? createNoopModuleLogger();

    // 智能体级 LLM 缓存 (agentId -> serviceId)
    this._agentLlmCache = new Map();

    // 是否启用缓存
    this.enableCache = options.enableCache ?? true;

    // 熔断器映射 (serviceId -> CircuitBreaker)
    this._circuitBreakers = new Map();
    this.enableCircuitBreaker = options.enableCircuitBreaker ?? true;

    // 健康检查器映射 (serviceId -> HealthChecker)
    this._healthCheckers = new Map();
    this.enableHealthCheck = options.enableHealthCheck ?? true;

    // 服务失败计数 (用于故障转移决策)
    this._serviceFailureCounts = new Map();

    // 统计信息
    this._stats = {
      totalSelections: 0,
      cacheHits: 0,
      cacheMisses: 0,
      fallbacks: 0,
      circuitBreakerTrips: 0,
      healthCheckFailures: 0,
    };
  }

  /**
   * 初始化健康检查器
   * @param {Function} createLlmClientFn - 创建 LLM 客户端的函数
   */
  initializeHealthCheck(createLlmClientFn) {
    if (!this.enableHealthCheck) {
      return;
    }

    const services = this.serviceRegistry
      .getServices()
      .filter((service) => (service.transport || 'openai-compatible') === 'openai-compatible');

    for (const service of services) {
      try {
        const healthCheckFn = async () => {
          const client = createLlmClientFn(service);
          // 发送简单的测试请求
          await client.chat({
            messages: [{ role: 'user', content: 'test' }],
            meta: { healthCheck: true },
          });
        };

        const checker = new HealthChecker(service.id, healthCheckFn, {}, this.log);
        this._healthCheckers.set(service.id, checker);
        checker.start();
      } catch (error) {
        this.log.warn('健康检查器初始化失败', {
          serviceId: service.id,
          error: error.message,
        });
      }
    }
  }

  /**
   * 停止所有健康检查器
   */
  stopHealthChecks() {
    for (const checker of this._healthCheckers.values()) {
      checker.stop();
    }
    this._healthCheckers.clear();
  }

  /**
   * 根据智能体 ID 选择合适的 LLM 服务
   * @param {string} agentId - 智能体 ID
   * @param {{useCache?: boolean, excludedServiceIds?: string[]}} options - 选项
   * @returns {Promise<{serviceId: string | null, reason?: string, fromCache?: boolean, fallback?: boolean}>}
   */
  async selectService(agentId, options = {}) {
    const useCache = options.useCache !== false && this.enableCache;
    const excludedServiceIds = new Set(options.excludedServiceIds || []);

    this._stats.totalSelections++;

    // Root 智能体不使用缓存，每次都重新选择
    if (agentId === 'root' || !useCache) {
      const result = await this._selectByWeight(agentId, excludedServiceIds);
      return { ...result, fromCache: false };
    }

    // 检查缓存
    const cachedServiceId = this._agentLlmCache.get(agentId);
    if (cachedServiceId && !excludedServiceIds.has(cachedServiceId)) {
      // 验证缓存的服务是否可用
      if (await this._isServiceAvailable(cachedServiceId)) {
        this._stats.cacheHits++;
        return {
          serviceId: cachedServiceId,
          reason: '从缓存获取',
          fromCache: true,
        };
      }
      // 缓存的服务不可用，清除缓存
      this._agentLlmCache.delete(agentId);
      this.log.info('缓存的服务不可用，已清除', {
        agentId,
        cachedServiceId,
      });
    }

    this._stats.cacheMisses++;

    // 选择新服务
    const result = await this._selectByWeight(agentId, excludedServiceIds);

    // 更新缓存
    if (result.serviceId && !result.fallback) {
      this._agentLlmCache.set(agentId, result.serviceId);
    }

    return { ...result, fromCache: false };
  }

  /**
   * 基于权重选择服务，支持故障转移
   * @private
   * @param {string} agentId - 智能体 ID
   * @param {Set<string>} excludedServiceIds - 排除的服务 ID
   * @returns {Promise<{serviceId: string | null, reason: string, fallback: boolean}>}
   */
  async _selectByWeight(agentId, excludedServiceIds) {
    const services = this.serviceRegistry.getServices({
      includeDisabled: false,
    });

    // 过滤掉排除的服务和不可用的服务
    const availableServices = [];
    for (const service of services) {
      if (excludedServiceIds.has(service.id)) {
        continue;
      }

      if (await this._isServiceAvailable(service)) {
        availableServices.push(service);
      }
    }

    if (availableServices.length === 0) {
      this.log.warn('没有可用的 LLM 服务', {
        agentId,
        totalServices: services.length,
        excludedServiceIds: Array.from(excludedServiceIds),
      });
      return {
        serviceId: null,
        reason: '没有可用的 LLM 服务',
        fallback: false,
      };
    }

    // 计算总权重
    const totalWeight = availableServices.reduce((sum, s) => sum + (s.weight || 100), 0);

    // 生成随机数
    let random = Math.random() * totalWeight;

    // 按权重选择服务
    for (const service of availableServices) {
      random -= service.weight || 100;
      if (random <= 0) {
        return {
          serviceId: service.id,
          reason: `权重选择 (权重:${service.weight || 100})`,
          fallback: false,
        };
      }
    }

    // 兜底：返回最后一个服务
    const lastService = availableServices[availableServices.length - 1];
    return {
      serviceId: lastService.id,
      reason: '权重选择（兜底）',
      fallback: false,
    };
  }

  /**
   * 检查服务是否可用
   * @private
   * @param {string | object} service - 服务 ID 或服务对象
   * @returns {Promise<boolean>}
   */
  async _isServiceAvailable(service) {
    const serviceConfig =
      typeof service === 'string' ? this.serviceRegistry.getServiceById(service) : service;
    if (
      !serviceConfig ||
      (serviceConfig.transport || 'openai-compatible') !== 'openai-compatible'
    ) {
      return false;
    }
    const serviceId = serviceConfig.id;

    // 检查熔断器状态
    if (this.enableCircuitBreaker) {
      const breaker = this._circuitBreakers.get(serviceId);
      if (breaker) {
        const canExecute = await breaker.canExecute();
        if (!canExecute.allowed) {
          return false;
        }
      }
    }

    // 检查健康状态
    if (this.enableHealthCheck) {
      const checker = this._healthCheckers.get(serviceId);
      if (checker && !checker.isHealthy()) {
        return false;
      }
    }

    return true;
  }

  /**
   * 记录服务调用成功
   * @param {string} serviceId - 服务 ID
   */
  async recordSuccess(serviceId) {
    // 重置失败计数
    this._serviceFailureCounts.delete(serviceId);

    // 更新熔断器
    if (this.enableCircuitBreaker) {
      const breaker = this._circuitBreakers.get(serviceId);
      if (breaker) {
        await breaker.recordSuccess();
      }
    }
  }

  /**
   * 记录服务调用失败
   * @param {string} serviceId - 服务 ID
   * @param {Error} error - 错误对象
   * @param {number} retryCount - 当前重试次数（可选）
   * @returns {Promise<boolean>} 是否应该故障转移
   */
  async recordFailure(serviceId, error, retryCount = 0) {
    // 增加失败计数
    const count = (this._serviceFailureCounts.get(serviceId) || 0) + 1;
    this._serviceFailureCounts.set(serviceId, count);

    // 更新熔断器
    if (this.enableCircuitBreaker) {
      let breaker = this._circuitBreakers.get(serviceId);

      if (!breaker) {
        // 创建熔断器
        breaker = new CircuitBreaker(serviceId, {}, this.log);
        this._circuitBreakers.set(serviceId, breaker);
      }

      const isTimeout =
        error?.message?.toLowerCase().includes('timeout') ||
        error?.code === 'ETIMEDOUT' ||
        error?.type === 'timeout';

      if (isTimeout) {
        await breaker.recordTimeout();
      } else {
        await breaker.recordFailure(error);
      }

      // 检查是否熔断
      if (breaker.getState() === 'open') {
        this._stats.circuitBreakerTrips++;
      }
    }

    // 判断是否需要故障转移
    const shouldFallback = await this._shouldFallback(serviceId, error, count, retryCount);

    if (shouldFallback) {
      this._stats.fallbacks++;
      await this.log.warn('服务失败，建议故障转移', {
        serviceId,
        failureCount: count,
        retryCount,
        error: error.message,
      });
    }

    return shouldFallback;
  }

  /**
   * 判断是否应该故障转移
   * @private
   * @param {string} serviceId - 服务 ID
   * @param {Error} error - 错误对象
   * @param {number} failureCount - 失败次数
   * @param {number} retryCount - 当前重试次数
   * @returns {Promise<boolean>}
   */
  _shouldFallback(serviceId, error, failureCount, retryCount = 0) {
    // 不可重试的错误，立即转移
    const nonRetryablePatterns = [
      'authentication',
      'authorization',
      'invalid api key',
      'invalid token',
      'unauthorized',
      'forbidden',
      'invalid model',
      'not found',
      'does not exist',
    ];

    const errorMessage = error?.message?.toLowerCase() || '';
    for (const pattern of nonRetryablePatterns) {
      if (errorMessage.includes(pattern)) {
        return true;
      }
    }

    // 连续失败超过阈值（3次）或者重试次数过多
    if (failureCount >= 3 || retryCount >= 2) {
      return true;
    }

    // 检查熔断器状态
    if (this.enableCircuitBreaker) {
      const breaker = this._circuitBreakers.get(serviceId);
      if (breaker?.getState() === 'open') {
        return true;
      }
    }

    return false;
  }

  /**
   * 清除智能体的 LLM 缓存
   * @param {string} agentId - 智能体 ID
   */
  clearAgentCache(agentId) {
    const had = this._agentLlmCache.has(agentId);
    this._agentLlmCache.delete(agentId);

    if (had) {
      this.log.info('已清除智能体的 LLM 缓存', { agentId });
    }
  }

  /**
   * 获取统计信息
   * @returns {object}
   */
  getStats() {
    const cacheHitRate =
      this._stats.totalSelections > 0 ? this._stats.cacheHits / this._stats.totalSelections : 0;

    return {
      ...this._stats,
      cacheHitRate: Math.round(cacheHitRate * 10000) / 100,
      cacheSize: this._agentLlmCache.size,
      circuitBreakerStates: Object.fromEntries(
        Array.from(this._circuitBreakers.entries()).map(([id, b]) => [id, b.getState()])
      ),
      healthStates: Object.fromEntries(
        Array.from(this._healthCheckers.entries()).map(([id, h]) => [id, h.getStatus()])
      ),
    };
  }

  /**
   * 重置统计信息
   */
  resetStats() {
    this._stats = {
      totalSelections: 0,
      cacheHits: 0,
      cacheMisses: 0,
      fallbacks: 0,
      circuitBreakerTrips: 0,
      healthCheckFailures: 0,
    };
  }

  /**
   * 获取服务的详细状态
   * @param {string} serviceId - 服务 ID
   * @returns {object}
   */
  getServiceStatus(serviceId) {
    const status = {
      serviceId,
      failureCount: this._serviceFailureCounts.get(serviceId) || 0,
      circuitBreaker: null,
      healthCheck: null,
    };

    const breaker = this._circuitBreakers.get(serviceId);
    if (breaker) {
      status.circuitBreaker = breaker.getStats();
    }

    const checker = this._healthCheckers.get(serviceId);
    if (checker) {
      status.healthCheck = checker.getStats();
    }

    return status;
  }
}
