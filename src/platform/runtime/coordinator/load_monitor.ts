/**
 * 负载监控器模块
 *
 * 本模块负责监控智能体的负载状态和性能指标。
 *
 * 【设计初衷】
 * 负载均衡器需要实时的智能体负载数据来做出智能的分配决策。
 * 负载监控器定期收集智能体的性能指标，并提供历史数据用于负载预测。
 *
 * 【主要功能】
 * 1. 实时监控：收集智能体的连接数、队列深度、CPU和内存使用率
 * 2. 历史数据：保存历史负载数据用于趋势分析
 * 3. 负载预测：基于历史数据预测未来的负载趋势
 * 4. 统计分析：提供系统级的负载统计信息
 *
 * @module runtime/coordinator/load_monitor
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
 * 负载历史数据点
 */
interface LoadDataPoint {
  /** 时间戳 */
  timestamp: number;
  /** 负载值 */
  value: number;
}

/**
 * 负载监控器配置
 */
interface LoadMonitorConfig {
  /** 监控间隔（毫秒） */
  interval?: number;
  /** 历史数据保留时长（毫秒） */
  historyRetention?: number;
  /** 是否启用CPU监控 */
  enableCpuMonitoring?: boolean;
  /** 是否启用内存监控 */
  enableMemoryMonitoring?: boolean;
}

/**
 * 智能体负载统计
 */
interface AgentLoadStats {
  /** 总请求数 */
  totalRequests: number;
  /** 成功请求数 */
  successfulRequests: number;
  /** 失败请求数 */
  failedRequests: number;
  /** 总响应时间（毫秒） */
  totalResponseTime: number;
  /** 最大响应时间（毫秒） */
  maxResponseTime: number;
  /** 最小响应时间（毫秒） */
  minResponseTime: number;
}

/**
 * 负载监控器类
 */
export class LoadMonitor {
  private agentManager: unknown;
  private runtime: { log?: Logger } | undefined;
  private config: Required<LoadMonitorConfig>;
  private monitoringTimer?: NodeJS.Timeout;

  // 智能体负载数据
  private agentLoadInfo = new Map<string, import('./load_balancer.js').AgentLoadInfo>();

  // 历史数据
  private loadHistory = new Map<string, LoadDataPoint[]>();

  // 统计数据
  private agentStats = new Map<string, AgentLoadStats>();

  // 响应时间追踪
  private requestStartTimes = new Map<string, number>();

  /**
   * 创建负载监控器实例
   *
   * @param {object} agentManager - AgentManager 实例引用
   * @param {object} runtime - Runtime 实例引用
   * @param {LoadMonitorConfig} config - 配置选项
   */
  constructor(
    agentManager: unknown,
    runtime: { log?: Logger } | undefined,
    config: LoadMonitorConfig = {}
  ) {
    this.agentManager = agentManager;
    this.runtime = runtime;
    this.config = {
      interval: config.interval ?? 5000,
      historyRetention: config.historyRetention ?? 300000, // 5分钟
      enableCpuMonitoring: config.enableCpuMonitoring ?? false,
      enableMemoryMonitoring: config.enableMemoryMonitoring ?? false
    };
  }

  /**
   * 启动监控
   *
   * @returns {Promise<void>}
   */
  async start(): Promise<void> {
    if (this.monitoringTimer) {
      return;
    }

    // 初始化所有现有智能体的负载数据
    await this.initializeAgentData();

    // 启动定期监控
    this.monitoringTimer = setInterval(async () => {
      await this.collectLoadData();
    }, this.config.interval);

    void this.runtime?.log?.info?.('负载监控器已启动', {
      interval: this.config.interval
    });
  }

  /**
   * 停止监控
   *
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    if (this.monitoringTimer) {
      clearInterval(this.monitoringTimer);
      this.monitoringTimer = undefined;
    }

    // 清理历史数据
    this.loadHistory.clear();

    void this.runtime?.log?.info?.('负载监控器已停止');
  }

  /**
   * 获取智能体的负载信息
   *
   * @param {string} agentId - 智能体ID
   * @returns {import('./load_balancer.js').AgentLoadInfo | null} 负载信息，不存在返回 null
   */
  getAgentLoadInfo(agentId: string): import('./load_balancer.js').AgentLoadInfo | null {
    return this.agentLoadInfo.get(agentId) ?? null;
  }

  /**
   * 获取所有智能体的负载信息
   *
   * @returns {Map<string, import('./load_balancer.js').AgentLoadInfo>} 负载信息映射
   */
  getAllAgentLoadInfo(): Map<string, import('./load_balancer.js').AgentLoadInfo> {
    return new Map(this.agentLoadInfo);
  }

  /**
   * 设置智能体权重
   *
   * @param {string} agentId - 智能体ID
   * @param {number} weight - 新权重
   */
  setAgentWeight(agentId: string, weight: number): void {
    const info = this.agentLoadInfo.get(agentId);
    if (info) {
      info.weight = weight;
    }
  }

  /**
   * 获取系统负载统计
   *
   * @returns {object} 系统统计信息
   */
  getSystemStats(): {
    totalAgents: number;
    activeAgents: number;
    totalConnections: number;
    avgQueueDepth: number;
    avgCpuUsage?: number;
    avgMemoryUsage?: number;
  } {
    const agents = Array.from(this.agentLoadInfo.values());
    const activeAgents = agents.filter(a => a.connections > 0 || a.queueDepth > 0);

    const totalConnections = agents.reduce((sum, a) => sum + a.connections, 0);
    const avgQueueDepth = agents.length > 0
      ? agents.reduce((sum, a) => sum + a.queueDepth, 0) / agents.length
      : 0;

    let avgCpuUsage: number | undefined;
    let avgMemoryUsage: number | undefined;

    const agentsWithCpu = agents.filter(a => a.cpuUsage !== undefined);
    if (agentsWithCpu.length > 0) {
      avgCpuUsage = agentsWithCpu.reduce((sum, a) => sum + (a.cpuUsage ?? 0), 0) / agentsWithCpu.length;
    }

    const agentsWithMemory = agents.filter(a => a.memoryUsage !== undefined);
    if (agentsWithMemory.length > 0) {
      avgMemoryUsage = agentsWithMemory.reduce((sum, a) => sum + (a.memoryUsage ?? 0), 0) / agentsWithMemory.length;
    }

    return {
      totalAgents: agents.length,
      activeAgents: activeAgents.length,
      totalConnections,
      avgQueueDepth,
      avgCpuUsage,
      avgMemoryUsage
    };
  }

  /**
   * 获取智能体的历史负载数据
   *
   * @param {string} agentId - 智能体ID
   * @returns {LoadDataPoint[]} 历史数据点数组
   */
  getAgentLoadHistory(agentId: string): LoadDataPoint[] {
    return this.loadHistory.get(agentId) ?? [];
  }

  /**
   * 预测智能体的未来负载
   *
   * @param {string} agentId - 智能体ID
   * @param {number} horizonMs - 预测时间范围（毫秒）
   * @returns {number | null} 预测的负载值，无法预测返回 null
   */
  predictLoad(agentId: string, horizonMs: number): number | null {
    const history = this.loadHistory.get(agentId);
    if (!history || history.length < 2) {
      return null;
    }

    // 简单的线性预测
    const recent = history.slice(-10); // 使用最近10个数据点
    if (recent.length < 2) {
      return null;
    }

    // 计算平均变化率
    let totalChange = 0;
    for (let i = 1; i < recent.length; i++) {
      const timeDiff = recent[i].timestamp - recent[i - 1].timestamp;
      const valueDiff = recent[i].value - recent[i - 1].value;
      totalChange += valueDiff / timeDiff;
    }

    const avgChangeRate = totalChange / (recent.length - 1);
    const currentLoad = recent[recent.length - 1].value;
    const predictedLoad = currentLoad + avgChangeRate * horizonMs;

    return Math.max(0, Math.min(1, predictedLoad)); // 限制在0-1范围内
  }

  /**
   * 记录请求开始
   *
   * @param {string} agentId - 智能体ID
   * @param {string} requestId - 请求ID
   */
  recordRequestStart(agentId: string, requestId: string): void {
    this.requestStartTimes.set(requestId, Date.now());

    // 更新连接数
    const info = this.agentLoadInfo.get(agentId);
    if (info) {
      info.connections++;
    }
  }

  /**
   * 记录请求完成
   *
   * @param {string} agentId - 智能体ID
   * @param {string} requestId - 请求ID
   * @param {boolean} success - 是否成功
   */
  recordRequestComplete(agentId: string, requestId: string, success: boolean): void {
    const startTime = this.requestStartTimes.get(requestId);
    if (!startTime) {
      return;
    }

    const responseTime = Date.now() - startTime;
    this.requestStartTimes.delete(requestId);

    // 更新连接数
    const info = this.agentLoadInfo.get(agentId);
    if (info) {
      info.connections = Math.max(0, info.connections - 1);

      // 更新平均响应时间
      if (info.avgResponseTime === undefined) {
        info.avgResponseTime = responseTime;
      } else {
        // 使用指数移动平均
        info.avgResponseTime = 0.7 * info.avgResponseTime + 0.3 * responseTime;
      }
    }

    // 更新统计
    let stats = this.agentStats.get(agentId);
    if (!stats) {
      stats = {
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        totalResponseTime: 0,
        maxResponseTime: 0,
        minResponseTime: Infinity
      };
      this.agentStats.set(agentId, stats);
    }

    stats.totalRequests++;
    if (success) {
      stats.successfulRequests++;
    } else {
      stats.failedRequests++;
    }
    stats.totalResponseTime += responseTime;
    stats.maxResponseTime = Math.max(stats.maxResponseTime, responseTime);
    stats.minResponseTime = Math.min(stats.minResponseTime, responseTime);
  }

  /**
   * 获取智能体的统计信息
   *
   * @param {string} agentId - 智能体ID
   * @returns {AgentLoadStats | null} 统计信息，不存在返回 null
   */
  getAgentStats(agentId: string): AgentLoadStats | null {
    return this.agentStats.get(agentId) ?? null;
  }

  /**
   * 初始化智能体数据
   *
   * @private
   */
  private async initializeAgentData(): Promise<void> {
    const agentIds = Array.from((this.agentManager as any)?._agents?.keys?.() ?? []) as string[];

    for (const agentId of agentIds) {
      if (!this.agentLoadInfo.has(agentId)) {
        this.agentLoadInfo.set(agentId, {
          agentId,
          connections: 0,
          queueDepth: 0,
          lastActivityTime: Date.now(),
          weight: 1
        });

        this.agentStats.set(agentId, {
          totalRequests: 0,
          successfulRequests: 0,
          failedRequests: 0,
          totalResponseTime: 0,
          maxResponseTime: 0,
          minResponseTime: Infinity
        });

        this.loadHistory.set(agentId, []);
      }
    }
  }

  /**
   * 收集负载数据
   *
   * @private
   */
  private async collectLoadData(): Promise<void> {
    const now = Date.now();

    for (const [agentId, info] of this.agentLoadInfo) {
      try {
        // 获取智能体状态
        const status = (this.agentManager as any)?.getAgentStatus?.(agentId);
        if (status) {
          info.queueDepth = status.queueDepth ?? 0;
          info.lastActivityTime = now;
        }

        // 计算综合负载值（用于预测）
        const loadValue = this.calculateLoadValue(info);

        // 添加到历史数据
        let history = this.loadHistory.get(agentId);
        if (!history) {
          history = [];
          this.loadHistory.set(agentId, history);
        }

        history.push({
          timestamp: now,
          value: loadValue
        });

        // 清理过期数据
        this.cleanupHistory(history, now);
      } catch (error) {
        void this.runtime?.log?.error?.('收集智能体负载数据失败', {
          agentId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  /**
   * 计算综合负载值
   *
   * @param {import('./load_balancer.js').AgentLoadInfo} info - 负载信息
   * @returns {number} 负载值（0-1）
   * @private
   */
  private calculateLoadValue(info: import('./load_balancer.js').AgentLoadInfo): number {
    // 综合考虑连接数、队列深度、CPU和内存使用率
    let load = 0;

    // 连接数贡献（假设最大100个连接）
    load += Math.min(1, info.connections / 100) * 0.3;

    // 队列深度贡献（假设最大50个队列）
    load += Math.min(1, info.queueDepth / 50) * 0.3;

    // CPU使用率贡献
    if (info.cpuUsage !== undefined) {
      load += info.cpuUsage * 0.2;
    }

    // 内存使用率贡献
    if (info.memoryUsage !== undefined) {
      load += info.memoryUsage * 0.2;
    }

    return Math.min(1, load);
  }

  /**
   * 清理过期的历史数据
   *
   * @param {LoadDataPoint[]} history - 历史数据数组
   * @param {number} now - 当前时间戳
   * @private
   */
  private cleanupHistory(history: LoadDataPoint[], now: number): void {
    const cutoffTime = now - this.config.historyRetention;

    // 使用二分查找找到第一个保留的数据点
    let left = 0;
    let right = history.length;

    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (history[mid].timestamp < cutoffTime) {
        left = mid + 1;
      } else {
        right = mid;
      }
    }

    // 删除过期数据
    if (left > 0) {
      history.splice(0, left);
    }
  }

  /**
   * 创建负载仪表板数据
   *
   * @returns {object} 仪表板数据
   */
  createDashboardData(): {
    timestamp: number;
    systemStats: ReturnType<LoadMonitor['getSystemStats']>;
    agents: Array<{
      agentId: string;
      loadInfo: import('./load_balancer.js').AgentLoadInfo;
      stats: AgentLoadStats;
      predictedLoad: number | null;
    }>;
  } {
    const agents: Array<{
      agentId: string;
      loadInfo: import('./load_balancer.js').AgentLoadInfo;
      stats: AgentLoadStats;
      predictedLoad: number | null;
    }> = [];

    for (const [agentId, loadInfo] of this.agentLoadInfo) {
      const stats = this.agentStats.get(agentId);
      const predictedLoad = this.predictLoad(agentId, 60000); // 预测1分钟后的负载

      agents.push({
        agentId,
        loadInfo: { ...loadInfo },
        stats: stats ?? {
          totalRequests: 0,
          successfulRequests: 0,
          failedRequests: 0,
          totalResponseTime: 0,
          maxResponseTime: 0,
          minResponseTime: Infinity
        },
        predictedLoad
      });
    }

    return {
      timestamp: Date.now(),
      systemStats: this.getSystemStats(),
      agents
    };
  }
}
