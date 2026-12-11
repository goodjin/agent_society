/**
 * 健康检查器模块
 *
 * 本模块负责智能体的全面健康检查和评估。
 *
 * 【设计初衷】
 * 健康检查是故障转移的第一道防线。本模块提供全面的健康检查机制，
 * 包括心跳检测、健康评估、故障预测和健康报告。
 *
 * 【主要功能】
 * 1. 心跳检测：定期发送心跳并检测响应
 * 2. 健康评估：综合评估智能体健康状态
 * 3. 故障预测：基于历史数据预测潜在故障
 * 4. 健康报告：生成详细的健康报告
 *
 * 【与其他模块的关系】
 * - 使用 LoadMonitor 获取负载数据
 * - 与 FailoverManager 配合进行故障处理
 * - 使用 Runtime 的日志系统记录事件
 *
 * @module runtime/coordinator/health_checker
 */

/**
 * Logger 接口
 */
interface Logger {
  warn?: (message: string, data?: Record<string, unknown>) => void;
  info?: (message: string, data?: Record<string, unknown>) => void;
  error?: (message: string, data?: Record<string, unknown>) => void;
  debug?: (message: string, data?: Record<string, unknown>) => void;
}

/**
 * 健康状态
 */
export enum HealthStatus {
  /** 健康 */
  HEALTHY = 'healthy',
  /** 亚健康 */
  DEGRADED = 'degraded',
  /** 不健康 */
  UNHEALTHY = 'unhealthy',
  /** 失效 */
  FAILED = 'failed'
}

/**
 * 健康指标
 */
export interface HealthMetrics {
  /** CPU使用率（0-1） */
  cpuUsage?: number;
  /** 内存使用率（0-1） */
  memoryUsage?: number;
  /** 响应时间（毫秒） */
  responseTime?: number;
  /** 错误率（0-1） */
  errorRate?: number;
  /** 队列深度 */
  queueDepth?: number;
  /** 最后心跳时间 */
  lastHeartbeat?: number;
  /** 连续失败次数 */
  consecutiveFailures?: number;
  /** 健康分数（0-100） */
  healthScore?: number;
}

/**
 * 健康检查结果
 */
export interface HealthCheckResult {
  /** 智能体ID */
  agentId: string;
  /** 健康状态 */
  status: HealthStatus;
  /** 检查时间 */
  checkTime: number;
  /** 健康指标 */
  metrics: HealthMetrics;
  /** 问题列表 */
  issues: string[];
  /** 建议 */
  recommendations: string[];
}

/**
 * 健康检查配置
 */
export interface HealthCheckerConfig {
  /** 心跳间隔（毫秒） */
  heartbeatInterval?: number;
  /** 心跳超时（毫秒） */
  heartbeatTimeout?: number;
  /** 健康检查间隔（毫秒） */
  checkInterval?: number;
  /** 失效阈值（连续失败次数） */
  failureThreshold?: number;
  /** 健康分数阈值（低于此值视为不健康） */
  healthScoreThreshold?: number;
  /** 是否启用故障预测 */
  enablePrediction?: boolean;
  /** 历史数据保留时长（毫秒） */
  historyRetention?: number;
}

/**
 * 健康历史记录
 */
interface HealthHistoryRecord {
  /** 时间戳 */
  timestamp: number;
  /** 健康状态 */
  status: HealthStatus;
  /** 健康分数 */
  healthScore: number;
  /** 指标 */
  metrics: HealthMetrics;
}

/**
 * 健康检查订阅者
 */
type HealthCheckSubscriber = (result: HealthCheckResult) => void;

/**
 * 健康检查器类
 */
export class HealthChecker {
  private agentManager: unknown;
  private runtime: { log?: Logger } | undefined;
  private config: Required<HealthCheckerConfig>;
  private checkTimer?: NodeJS.Timeout;
  private heartbeatTimers = new Map<string, NodeJS.Timeout>();
  private healthHistory = new Map<string, HealthHistoryRecord[]>();
  private subscribers = new Map<string, Set<HealthCheckSubscriber>>();
  private lastCheckResults = new Map<string, HealthCheckResult>();
  private pendingHeartbeats = new Map<string, number>();

  /**
   * 创建健康检查器实例
   *
   * @param {object} agentManager - AgentManager 实例引用
   * @param {object} runtime - Runtime 实例引用
   * @param {HealthCheckerConfig} config - 配置选项
   */
  constructor(
    agentManager: unknown,
    runtime: { log?: Logger } | undefined,
    config: HealthCheckerConfig = {}
  ) {
    this.agentManager = agentManager;
    this.runtime = runtime;
    this.config = {
      heartbeatInterval: config.heartbeatInterval ?? 30000, // 30秒
      heartbeatTimeout: config.heartbeatTimeout ?? 10000, // 10秒
      checkInterval: config.checkInterval ?? 15000, // 15秒
      failureThreshold: config.failureThreshold ?? 3,
      healthScoreThreshold: config.healthScoreThreshold ?? 50,
      enablePrediction: config.enablePrediction ?? true,
      historyRetention: config.historyRetention ?? 3600000 // 1小时
    };
  }

  /**
   * 启动健康检查器
   */
  start(): void {
    if (this.checkTimer) {
      return;
    }

    this.checkTimer = setInterval(() => {
      void this.performHealthChecks();
    }, this.config.checkInterval);

    void this.runtime?.log?.info?.('健康检查器已启动', {
      checkInterval: this.config.checkInterval
    });
  }

  /**
   * 停止健康检查器
   */
  stop(): void {
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = undefined;
    }

    // 清理所有心跳定时器
    for (const timer of this.heartbeatTimers.values()) {
      clearInterval(timer);
    }
    this.heartbeatTimers.clear();

    void this.runtime?.log?.info?.('健康检查器已停止');
  }

  /**
   * 执行健康检查
   *
   * @private
   */
  private async performHealthChecks(): Promise<void> {
    const agentIds = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];

    for (const agentId of agentIds) {
      const result = await this.checkAgent(agentId);
      // checkAgent 内部已经调用了 recordHealthHistory，这里不需要重复调用
      this.notifySubscribers(agentId, result);
      // lastCheckResults 在 checkAgent 内部已更新
    }
  }

  /**
   * 检查单个智能体的健康状态
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<HealthCheckResult>} 健康检查结果
   */
  async checkAgent(agentId: string): Promise<HealthCheckResult> {
    const metrics: HealthMetrics = {};
    const issues: string[] = [];
    const recommendations: string[] = [];

    // 初始化历史记录（如果不存在）
    if (!this.healthHistory.has(agentId)) {
      this.healthHistory.set(agentId, []);
    }

    try {
      // 获取智能体状态
      const status = (this.agentManager as any)?.getAgentStatus?.(agentId);

      // 检查智能体是否存在于管理器中
      const agentExists = (this.agentManager as any)?._agents?.has?.(agentId);

      if (!agentExists || !status) {
        const failedResult = {
          agentId,
          status: HealthStatus.FAILED,
          checkTime: Date.now(),
          metrics: {} as HealthMetrics,
          issues: ['智能体不存在'],
          recommendations: ['检查智能体是否已终止']
        };

        // 记录到历史
        this.recordHealthHistory(agentId, failedResult);

        // 设置连续失败次数
        failedResult.metrics.consecutiveFailures = this.getConsecutiveFailures(agentId);

        // 更新最后的检查结果
        this.lastCheckResults.set(agentId, failedResult);

        return failedResult;
      }

      // 检查心跳
      const heartbeatResult = await this.checkHeartbeat(agentId);
      metrics.lastHeartbeat = heartbeatResult.lastHeartbeat;
      metrics.responseTime = heartbeatResult.responseTime;

      if (!heartbeatResult.alive) {
        issues.push('智能体无响应');
        recommendations.push('检查智能体进程状态');
      }

      // 检查队列深度
      metrics.queueDepth = status.queueDepth ?? 0;
      if (metrics.queueDepth > 100) {
        issues.push(`队列深度过高: ${metrics.queueDepth}`);
        recommendations.push('考虑增加智能体数量或优化任务处理');
      }

      // 检查CPU使用率
      if (status.cpuUsage !== undefined) {
        metrics.cpuUsage = status.cpuUsage;
        if (metrics.cpuUsage > 0.9) {
          issues.push(`CPU使用率过高: ${(metrics.cpuUsage * 100).toFixed(1)}%`);
          recommendations.push('考虑升级资源配置或优化算法');
        }
      }

      // 检查内存使用率
      if (status.memoryUsage !== undefined) {
        metrics.memoryUsage = status.memoryUsage;
        if (metrics.memoryUsage > 0.9) {
          issues.push(`内存使用率过高: ${(metrics.memoryUsage * 100).toFixed(1)}%`);
          recommendations.push('考虑升级资源配置或优化内存使用');
        }
      }

      // 检查错误率
      const errorRate = this.calculateErrorRate(agentId);
      metrics.errorRate = errorRate;
      if (errorRate > 0.1) {
        issues.push(`错误率过高: ${(errorRate * 100).toFixed(1)}%`);
        recommendations.push('检查智能体日志以识别错误原因');
      }

      // 计算健康分数（初步，用于确定状态）
      const preliminaryScore = this.calculateHealthScore(metrics, issues.length);
      const preliminaryStatus = this.determineHealthStatus(metrics, issues);

      // 先记录到历史（为了正确计算连续失败次数）
      const tempResult = {
        agentId,
        status: preliminaryStatus,
        checkTime: Date.now(),
        metrics,
        issues,
        recommendations
      };
      this.recordHealthHistory(agentId, tempResult);

      // 获取连续失败次数（现在包含本次检查）
      const consecutiveFailures = this.getConsecutiveFailures(agentId);
      metrics.consecutiveFailures = consecutiveFailures;

      // 计算最终健康分数（考虑连续失败次数）
      metrics.healthScore = this.calculateHealthScore(metrics, issues.length);

      // 确定最终健康状态
      const healthStatus = this.determineHealthStatus(metrics, issues);

      const result = {
        agentId,
        status: healthStatus,
        checkTime: Date.now(),
        metrics,
        issues,
        recommendations
      };

      // 更新最后的检查结果
      this.lastCheckResults.set(agentId, result);

      return result;
    } catch (error) {
      void this.runtime?.log?.error?.('健康检查失败', {
        agentId,
        error: error instanceof Error ? error.message : String(error)
      });

      const result = {
        agentId,
        status: HealthStatus.FAILED,
        checkTime: Date.now(),
        metrics,
        issues: ['健康检查异常'],
        recommendations: ['检查智能体运行时环境']
      };

      // 记录到历史
      this.recordHealthHistory(agentId, result);

      // 设置连续失败次数
      result.metrics.consecutiveFailures = this.getConsecutiveFailures(agentId);

      // 更新最后的检查结果
      this.lastCheckResults.set(agentId, result);

      return result;
    }
  }

  /**
   * 检查智能体心跳
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{alive: boolean, lastHeartbeat: number, responseTime: number}>} 心跳检查结果
   * @private
   */
  private async checkHeartbeat(agentId: string): Promise<{
    alive: boolean;
    lastHeartbeat: number;
    responseTime: number;
  }> {
    const startTime = Date.now();
    const lastHeartbeat = this.pendingHeartbeats.get(agentId) ?? 0;

    try {
      // 尝试获取智能体最后活动时间
      const lastActivityTime = (this.agentManager as any)?.getAgentLastActivityTime?.(agentId);
      const actualLastHeartbeat = lastActivityTime ?? lastHeartbeat;

      // 检查是否超时
      const timeSinceLastHeartbeat = Date.now() - actualLastHeartbeat;
      const alive = timeSinceLastHeartbeat < this.config.heartbeatTimeout;

      const responseTime = Date.now() - startTime;

      // 更新心跳时间戳
      if (alive) {
        this.pendingHeartbeats.set(agentId, Date.now());
      }

      return {
        alive,
        lastHeartbeat: actualLastHeartbeat,
        responseTime
      };
    } catch (error) {
      return {
        alive: false,
        lastHeartbeat,
        responseTime: Date.now() - startTime
      };
    }
  }

  /**
   * 计算错误率
   *
   * @param {string} agentId - 智能体ID
   * @returns {number} 错误率（0-1）
   * @private
   */
  private calculateErrorRate(agentId: string): number {
    const history = this.healthHistory.get(agentId);
    if (!history || history.length < 10) {
      return 0;
    }

    const recentHistory = history.slice(-50); // 使用最近50条记录
    const failedCount = recentHistory.filter(
      r => r.status === HealthStatus.FAILED || r.status === HealthStatus.UNHEALTHY
    ).length;

    return failedCount / recentHistory.length;
  }

  /**
   * 获取连续失败次数
   *
   * @param {string} agentId - 智能体ID
   * @returns {number} 连续失败次数
   * @private
   */
  private getConsecutiveFailures(agentId: string): number {
    const history = this.healthHistory.get(agentId);
    if (!history) {
      return 0;
    }

    let count = 0;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].status === HealthStatus.FAILED || history[i].status === HealthStatus.UNHEALTHY) {
        count++;
      } else {
        break;
      }
    }

    return count;
  }

  /**
   * 计算健康分数
   *
   * @param {HealthMetrics} metrics - 健康指标
   * @param {number} issueCount - 问题数量
   * @returns {number} 健康分数（0-100）
   * @private
   */
  private calculateHealthScore(metrics: HealthMetrics, issueCount: number): number {
    let score = 100;

    // 根据问题数量扣分
    score -= issueCount * 10;

    // 根据连续失败次数扣分
    if (metrics.consecutiveFailures !== undefined) {
      score -= metrics.consecutiveFailures * 5;
    }

    // 根据错误率扣分
    if (metrics.errorRate !== undefined) {
      score -= metrics.errorRate * 30;
    }

    // 根据CPU使用率扣分
    if (metrics.cpuUsage !== undefined && metrics.cpuUsage > 0.8) {
      score -= (metrics.cpuUsage - 0.8) * 50;
    }

    // 根据内存使用率扣分
    if (metrics.memoryUsage !== undefined && metrics.memoryUsage > 0.8) {
      score -= (metrics.memoryUsage - 0.8) * 50;
    }

    // 根据队列深度扣分
    if (metrics.queueDepth !== undefined && metrics.queueDepth > 50) {
      score -= Math.min(20, (metrics.queueDepth - 50) / 5);
    }

    return Math.max(0, Math.min(100, score));
  }

  /**
   * 确定健康状态
   *
   * @param {HealthMetrics} metrics - 健康指标
   * @param {string[]} issues - 问题列表
   * @returns {HealthStatus} 健康状态
   * @private
   */
  private determineHealthStatus(metrics: HealthMetrics, issues: string[]): HealthStatus {
    // 如果连续失败次数达到阈值，判定为失效
    if (
      metrics.consecutiveFailures !== undefined &&
      metrics.consecutiveFailures >= this.config.failureThreshold
    ) {
      return HealthStatus.FAILED;
    }

    // 如果健康分数低于阈值，判定为不健康
    if ((metrics.healthScore ?? 100) < this.config.healthScoreThreshold) {
      return HealthStatus.UNHEALTHY;
    }

    // 如果有问题但分数还可以，判定为亚健康
    if (issues.length > 0) {
      return HealthStatus.DEGRADED;
    }

    // 否则健康
    return HealthStatus.HEALTHY;
  }

  /**
   * 记录健康历史
   *
   * @param {string} agentId - 智能体ID
   * @param {HealthCheckResult} result - 健康检查结果
   * @private
   */
  private recordHealthHistory(agentId: string, result: HealthCheckResult): void {
    let history = this.healthHistory.get(agentId);
    if (!history) {
      history = [];
      this.healthHistory.set(agentId, history);
    }

    history.push({
      timestamp: result.checkTime,
      status: result.status,
      healthScore: result.metrics.healthScore ?? 0,
      metrics: result.metrics
    });

    // 清理过期历史
    const cutoffTime = Date.now() - this.config.historyRetention;
    const validIndex = history.findIndex(h => h.timestamp >= cutoffTime);
    if (validIndex > 0) {
      history.splice(0, validIndex);
    }
  }

  /**
   * 通知订阅者
   *
   * @param {string} agentId - 智能体ID
   * @param {HealthCheckResult} result - 健康检查结果
   * @private
   */
  private notifySubscribers(agentId: string, result: HealthCheckResult): void {
    const subscribers = this.subscribers.get(agentId);
    if (subscribers) {
      for (const subscriber of subscribers) {
        try {
          subscriber(result);
        } catch (error) {
          void this.runtime?.log?.error?.('健康检查订阅者回调失败', {
            agentId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }
  }

  /**
   * 订阅智能体健康检查
   *
   * @param {string} agentId - 智能体ID
   * @param {HealthCheckSubscriber} callback - 回调函数
   */
  subscribe(agentId: string, callback: HealthCheckSubscriber): void {
    let subscribers = this.subscribers.get(agentId);
    if (!subscribers) {
      subscribers = new Set();
      this.subscribers.set(agentId, subscribers);
    }
    subscribers.add(callback);
  }

  /**
   * 取消订阅
   *
   * @param {string} agentId - 智能体ID
   * @param {HealthCheckSubscriber} callback - 回调函数
   */
  unsubscribe(agentId: string, callback: HealthCheckSubscriber): void {
    const subscribers = this.subscribers.get(agentId);
    if (subscribers) {
      subscribers.delete(callback);
      if (subscribers.size === 0) {
        this.subscribers.delete(agentId);
      }
    }
  }

  /**
   * 获取最后的健康检查结果
   *
   * @param {string} agentId - 智能体ID
   * @returns {HealthCheckResult | null} 健康检查结果
   */
  getLastCheckResult(agentId: string): HealthCheckResult | null {
    return this.lastCheckResults.get(agentId) ?? null;
  }

  /**
   * 获取健康历史
   *
   * @param {string} agentId - 智能体ID
   * @returns {HealthHistoryRecord[]} 健康历史记录
   */
  getHealthHistory(agentId: string): HealthHistoryRecord[] {
    return this.healthHistory.get(agentId) ?? [];
  }

  /**
   * 预测智能体健康趋势
   *
   * @param {string} agentId - 智能体ID
   * @param {number} horizonMs - 预测时间范围（毫秒）
   * @returns {{predictsFailure: boolean, confidence: number, reason: string}} 预测结果
   */
  predictHealthTrend(agentId: string, horizonMs: number): {
    predictsFailure: boolean;
    confidence: number;
    reason: string;
  } {
    if (!this.config.enablePrediction) {
      return {
        predictsFailure: false,
        confidence: 0,
        reason: '故障预测未启用'
      };
    }

    const history = this.healthHistory.get(agentId);
    if (!history || history.length < 10) {
      return {
        predictsFailure: false,
        confidence: 0,
        reason: '历史数据不足'
      };
    }

    const recentHistory = history.slice(-20); // 使用最近20条记录

    // 计算健康分数趋势
    const healthScores = recentHistory.map(h => h.healthScore);
    const avgHealthScore = healthScores.reduce((a, b) => a + b, 0) / healthScores.length;
    const recentHealthScore = healthScores[healthScores.length - 1];

    // 计算趋势（线性回归斜率）
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumXX = 0;
    const n = recentHistory.length;

    for (let i = 0; i < n; i++) {
      const x = i;
      const y = recentHistory[i].healthScore;
      sumX += x;
      sumY += y;
      sumXY += x * y;
      sumXX += x * x;
    }

    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);

    // 预测未来的健康分数
    const futureSteps = horizonMs / this.config.checkInterval;
    const predictedScore = recentHealthScore + slope * futureSteps;

    // 分析失败模式
    const failedCount = recentHistory.filter(h => h.status === HealthStatus.FAILED).length;
    const failureRate = failedCount / recentHistory.length;

    // 综合判断
    let predictsFailure = false;
    let confidence = 0;
    const reasons: string[] = [];

    if (predictedScore < this.config.healthScoreThreshold) {
      predictsFailure = true;
      confidence = Math.min(0.9, 0.5 + (this.config.healthScoreThreshold - predictedScore) / 100);
      reasons.push(`预测健康分数将降至 ${predictedScore.toFixed(1)}`);
    }

    if (failureRate > 0.3) {
      predictsFailure = true;
      confidence = Math.max(confidence, failureRate);
      reasons.push(`近期失败率较高: ${(failureRate * 100).toFixed(1)}%`);
    }

    if (slope < -1) {
      predictsFailure = true;
      confidence = Math.max(confidence, 0.6);
      reasons.push('健康状态持续下降');
    }

    return {
      predictsFailure,
      confidence,
      reason: reasons.join('; ') || '健康状态稳定'
    };
  }

  /**
   * 生成健康报告
   *
   * @returns {object} 健康报告
   */
  generateHealthReport(): {
    timestamp: number;
    totalAgents: number;
    healthyAgents: number;
    degradedAgents: number;
    unhealthyAgents: number;
    failedAgents: number;
    avgHealthScore: number;
    agentReports: Array<{
      agentId: string;
      status: HealthStatus;
      healthScore: number;
      issues: string[];
      prediction: {
        predictsFailure: boolean;
        confidence: number;
        reason: string;
      };
    }>;
  } {
    const agentReports: Array<{
      agentId: string;
      status: HealthStatus;
      healthScore: number;
      issues: string[];
      prediction: {
        predictsFailure: boolean;
        confidence: number;
        reason: string;
      };
    }> = [];

    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;
    let failedCount = 0;
    let totalScore = 0;

    for (const [agentId, result] of this.lastCheckResults) {
      const prediction = this.predictHealthTrend(agentId, 300000); // 预测5分钟

      agentReports.push({
        agentId,
        status: result.status,
        healthScore: result.metrics.healthScore ?? 0,
        issues: result.issues,
        prediction
      });

      totalScore += result.metrics.healthScore ?? 0;

      switch (result.status) {
        case HealthStatus.HEALTHY:
          healthyCount++;
          break;
        case HealthStatus.DEGRADED:
          degradedCount++;
          break;
        case HealthStatus.UNHEALTHY:
          unhealthyCount++;
          break;
        case HealthStatus.FAILED:
          failedCount++;
          break;
      }
    }

    return {
      timestamp: Date.now(),
      totalAgents: this.lastCheckResults.size,
      healthyAgents: healthyCount,
      degradedAgents: degradedCount,
      unhealthyAgents: unhealthyCount,
      failedAgents: failedCount,
      avgHealthScore: this.lastCheckResults.size > 0 ? totalScore / this.lastCheckResults.size : 0,
      agentReports
    };
  }

  /**
   * 手动触发健康检查
   *
   * @param {string} agentId - 智能体ID（可选，不提供则检查所有）
   * @returns {Promise<HealthCheckResult | HealthCheckResult[]>} 健康检查结果
   */
  async triggerCheck(agentId?: string): Promise<HealthCheckResult | HealthCheckResult[]> {
    if (agentId) {
      const result = await this.checkAgent(agentId);
      // checkAgent 内部已经调用了 recordHealthHistory，这里不需要重复调用
      this.notifySubscribers(agentId, result);
      return result;
    } else {
      const agentIds = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];
      const results: HealthCheckResult[] = [];

      for (const id of agentIds) {
        const result = await this.checkAgent(id);
        // checkAgent 内部已经调用了 recordHealthHistory，这里不需要重复调用
        this.notifySubscribers(id, result);
        results.push(result);
      }

      return results;
    }
  }

  /**
   * 更新配置
   *
   * @param {Partial<HealthCheckerConfig>} config - 新配置
   */
  updateConfig(config: Partial<HealthCheckerConfig>): void {
    this.config = { ...this.config, ...config };

    void this.runtime?.log?.info?.('健康检查器配置已更新', {
      config
    });

    // 如果检查间隔改变，重启定时器
    if (config.checkInterval && this.checkTimer) {
      this.stop();
      this.start();
    }
  }

  /**
   * 获取当前配置
   *
   * @returns {Required<HealthCheckerConfig>} 当前配置
   */
  getConfig(): Required<HealthCheckerConfig> {
    return { ...this.config };
  }
}
