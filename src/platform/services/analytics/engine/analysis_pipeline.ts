/**
 * Analysis Pipeline Engine
 *
 * 实现分析管道功能，包括分析调度、增量分析、结果缓存、错误处理等
 *
 * @module platform/services/analytics/engine/analysis_pipeline
 */

import { StatisticsEngine, type StatisticalSummary } from './statistics.js';
import { AdvancedAnalysisEngine } from './advanced_analysis.js';
import { AggregationEngine } from './aggregation.js';
import { PredictionEngine } from './prediction.js';

/**
 * 分析任务类型
 */
export type AnalysisType =
  | 'statistics'
  | 'correlation'
  | 'regression'
  | 'outlier'
  | 'aggregation'
  | 'prediction';

/**
 * 分析任务配置接口
 */
export interface AnalysisTask<TConfig extends AnalysisConfig = AnalysisConfig> {
  /** 任务ID */
  id: string;
  /** 任务名称 */
  name: string;
  /** 分析类型 */
  type: AnalysisType;
  /** 数据源 */
  dataSource: {
    /** 集合名称 */
    collection: string;
    /** 查询条件 */
    query?: Record<string, unknown>;
    /** 字段选择 */
    fields?: string[];
  };
  /** 分析配置 */
  config: TConfig;
  /** 调度配置 */
  schedule?: ScheduleConfig;
  /** 是否启用缓存 */
  enableCache?: boolean;
  /** 缓存过期时间（毫秒） */
  cacheTTL?: number;
}

/**
 * 分析配置类型
 */
export type AnalysisConfig =
  | StatisticsConfig
  | CorrelationConfig
  | RegressionConfig
  | OutlierConfig
  | AggregationConfig
  | PredictionConfig;

/**
 * 统计分析配置
 */
export interface StatisticsConfig {
  type: 'statistics';
  fields: string[];
  includeMoments?: boolean;
  customPercentiles?: number[];
}

/**
 * 相关性分析配置
 */
export interface CorrelationConfig {
  type: 'correlation';
  fieldX: string;
  fieldY: string;
  alpha?: number;
}

/**
 * 回归分析配置
 */
export interface RegressionConfig {
  type: 'regression';
  fieldX: string;
  fieldY: string;
}

/**
 * 异常检测配置
 */
export interface OutlierConfig {
  type: 'outlier';
  field: string;
  method?: 'zscore' | 'iqr' | 'isolation';
  threshold?: number;
}

/**
 * 聚合分析配置
 */
export interface AggregationConfig {
  type: 'aggregation';
  groupBy: string[];
  aggregations: Array<{
    field: string;
    func: 'sum' | 'avg' | 'count' | 'min' | 'max';
    alias?: string;
  }>;
}

/**
 * 预测分析配置
 */
export interface PredictionConfig {
  type: 'prediction';
  field: string;
  model: 'linear' | 'polynomial' | 'moving-average' | 'arima';
  steps: number;
}

/**
 * 调度配置接口
 */
export interface ScheduleConfig {
  /** Cron表达式 */
  cron?: string;
  /** 间隔（毫秒） */
  interval?: number;
  /** 立即执行 */
  immediate?: boolean;
}

/**
 * 分析结果接口
 */
export interface AnalysisResult<T = unknown> {
  /** 任务ID */
  taskId: string;
  /** 结果数据 */
  data: T;
  /** 执行时间戳 */
  timestamp: Date;
  /** 执行时长（毫秒） */
  duration: number;
  /** 是否来自缓存 */
  fromCache: boolean;
  /** 元数据 */
  metadata: {
    /** 数据点数 */
    dataPoints: number;
    /** 分析类型 */
    analysisType: AnalysisType;
  };
}

/**
 * 管道状态接口
 */
export interface PipelineStatus {
  /** 总任务数 */
  totalTasks: number;
  /** 运行中任务数 */
  runningTasks: number;
  /** 已完成任务数 */
  completedTasks: number;
  /** 失败任务数 */
  failedTasks: number;
  /** 缓存命中率 */
  cacheHitRate: number;
}

/**
 * 分析管道引擎
 */
export class AnalysisPipeline {
  private statisticsEngine: StatisticsEngine;
  private advancedAnalysisEngine: AdvancedAnalysisEngine;
  private aggregationEngine: AggregationEngine;
  private predictionEngine: PredictionEngine;

  private tasks: Map<string, AnalysisTask> = new Map();
  private results: Map<string, AnalysisResult> = new Map();
  private cache: Map<string, { result: AnalysisResult; expiry: number }> = new Map();

  private scheduledTasks: Map<string, NodeJS.Timeout> = new Map();
  private status: PipelineStatus = {
    totalTasks: 0,
    runningTasks: 0,
    completedTasks: 0,
    failedTasks: 0,
    cacheHitRate: 0,
  };

  private cacheHits = 0;
  private cacheMisses = 0;

  constructor() {
    this.statisticsEngine = new StatisticsEngine();
    this.advancedAnalysisEngine = new AdvancedAnalysisEngine();
    this.aggregationEngine = new AggregationEngine();
    this.predictionEngine = new PredictionEngine();
  }

  /**
   * 添加分析任务
   * @param task 分析任务
   */
  addTask(task: AnalysisTask): void {
    this.tasks.set(task.id, task);
    this.status.totalTasks = this.tasks.size;

    if (task.schedule) {
      this.scheduleTask(task);
    }
  }

  /**
   * 移除分析任务
   * @param taskId 任务ID
   */
  removeTask(taskId: string): void {
    this.tasks.delete(taskId);
    this.results.delete(taskId);
    this.cache.delete(taskId);

    const timer = this.scheduledTasks.get(taskId);
    if (timer) {
      clearTimeout(timer);
      this.scheduledTasks.delete(taskId);
    }

    this.status.totalTasks = this.tasks.size;
  }

  /**
   * 执行分析任务
   * @param taskId 任务ID
   * @param data 数据
   * @returns 分析结果
   */
  async executeTask<T = unknown>(taskId: string, data: unknown[]): Promise<AnalysisResult<T>> {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    this.status.runningTasks++;
    const startTime = Date.now();

    try {
      // 检查缓存
      if (task.enableCache) {
        const cached = this.getFromCache(taskId);
        if (cached) {
          this.cacheHits++;
          this.status.runningTasks--;
          this.status.completedTasks++;
          this.updateCacheHitRate();
          // Return cached result with fromCache flag set to true
          return { ...cached, fromCache: true } as AnalysisResult<T>;
        }
        this.cacheMisses++;
      }

      // 执行分析
      const result = await this.performAnalysis<T>(task, data);

      const duration = Date.now() - startTime;
      const analysisResult: AnalysisResult<T> = {
        taskId,
        data: result.data,
        timestamp: new Date(),
        duration,
        fromCache: false,
        metadata: {
          dataPoints: data.length,
          analysisType: task.type,
        },
      };

      // 缓存结果
      if (task.enableCache) {
        this.setToCache(taskId, analysisResult, task.cacheTTL);
      }

      this.results.set(taskId, analysisResult);
      this.status.runningTasks--;
      this.status.completedTasks++;
      this.updateCacheHitRate();

      return analysisResult;
    } catch (error) {
      this.status.runningTasks--;
      this.status.failedTasks++;
      throw error;
    }
  }

  /**
   * 批量执行任务
   * @param taskIds 任务ID列表
   * @param dataSource 数据源函数
   * @returns 分析结果映射
   */
  async executeBatch<T = unknown>(
    taskIds: string[],
    dataSource: (taskId: string) => Promise<unknown[]>,
  ): Promise<Map<string, AnalysisResult<T>>> {
    const results = new Map<string, AnalysisResult<T>>();

    for (const taskId of taskIds) {
      try {
        const data = await dataSource(taskId);
        const result = await this.executeTask<T>(taskId, data);
        results.set(taskId, result);
      } catch (error) {
        console.error(`Failed to execute task ${taskId}:`, error);
      }
    }

    return results;
  }

  /**
   * 增量分析
   * @param taskId 任务ID
   * @param newData 新增数据
   * @param previousData 之前的数据（可选）
   * @returns 分析结果
   */
  async incrementalAnalysis<T = unknown>(
    taskId: string,
    newData: unknown[],
    previousData?: unknown[],
  ): Promise<AnalysisResult<T>> {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    // 合并新旧数据
    const combinedData = previousData ? [...previousData, ...newData] : newData;

    return this.executeTask<T>(taskId, combinedData);
  }

  /**
   * 获取管道状态
   * @returns 管道状态
   */
  getStatus(): PipelineStatus {
    return { ...this.status };
  }

  /**
   * 清除缓存
   * @param taskId 任务ID（可选，不指定则清除所有）
   */
  clearCache(taskId?: string): void {
    if (taskId) {
      this.cache.delete(taskId);
    } else {
      this.cache.clear();
    }
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.updateCacheHitRate();
  }

  /**
   * 获取任务结果
   * @param taskId 任务ID
   * @returns 分析结果
   */
  getResult<T = unknown>(taskId: string): AnalysisResult<T> | undefined {
    return this.results.get(taskId) as AnalysisResult<T> | undefined;
  }

  /**
   * 停止所有调度任务
   */
  shutdown(): void {
    Array.from(this.scheduledTasks.values()).forEach((timer) => {
      clearTimeout(timer);
    });
    this.scheduledTasks.clear();
  }

  /**
   * 执行分析
   */
  private async performAnalysis<T>(task: AnalysisTask, data: unknown[]): Promise<{ data: T }> {
    switch (task.config.type) {
      case 'statistics':
        return await this.performStatisticsAnalysis(task as AnalysisTask<StatisticsConfig>, data);
      case 'correlation':
        return await this.performCorrelationAnalysis(task as AnalysisTask<CorrelationConfig>, data);
      case 'regression':
        return await this.performRegressionAnalysis(task as AnalysisTask<RegressionConfig>, data);
      case 'outlier':
        return await this.performOutlierAnalysis(task as AnalysisTask<OutlierConfig>, data);
      case 'aggregation':
        return await this.performAggregationAnalysis(task as AnalysisTask<AggregationConfig>, data);
      case 'prediction':
        return await this.performPredictionAnalysis(task as AnalysisTask<PredictionConfig>, data);
      default: {
        // Ensure all analysis types are handled
        const unsupportedType = task.config;
        throw new Error(`Unsupported analysis type: ${(unsupportedType as any).type}`);
      }
    }
  }

  /**
   * 执行统计分析
   */
  private async performStatisticsAnalysis<T>(
    task: AnalysisTask<StatisticsConfig>,
    data: unknown[],
  ): Promise<{ data: T }> {
    const config = task.config;
    const results = new Map<string, StatisticalSummary>();

    for (const field of config.fields) {
      const numericData = this.extractNumericField(data, field);
      const summary = await this.statisticsEngine.analyze(numericData, {
        includeMoments: config.includeMoments,
        customPercentiles: config.customPercentiles,
      });
      results.set(field, summary);
    }

    return { data: results as T };
  }

  /**
   * 执行相关性分析
   */
  private async performCorrelationAnalysis<T>(
    task: AnalysisTask<CorrelationConfig>,
    data: unknown[],
  ): Promise<{ data: T }> {
    const config = task.config;
    const x = this.extractNumericField(data, config.fieldX);
    const y = this.extractNumericField(data, config.fieldY);

    const result = await this.advancedAnalysisEngine.correlate(x, y, config.alpha);

    return { data: result as T };
  }

  /**
   * 执行回归分析
   */
  private async performRegressionAnalysis<T>(
    task: AnalysisTask<RegressionConfig>,
    data: unknown[],
  ): Promise<{ data: T }> {
    const config = task.config;
    const x = this.extractNumericField(data, config.fieldX);
    const y = this.extractNumericField(data, config.fieldY);

    const result = await this.advancedAnalysisEngine.linearRegression(x, y);

    return { data: result as T };
  }

  /**
   * 执行异常检测
   */
  private async performOutlierAnalysis<T>(
    task: AnalysisTask<OutlierConfig>,
    data: unknown[],
  ): Promise<{ data: T }> {
    const config = task.config;
    const numericData = this.extractNumericField(data, config.field);

    let result;
    switch (config.method) {
      case 'zscore':
        result = await this.advancedAnalysisEngine.detectOutliersZScore(numericData, config.threshold);
        break;
      case 'isolation':
        result = await this.advancedAnalysisEngine.detectOutliersIsolation(numericData);
        break;
      case 'iqr':
      default:
        result = await this.advancedAnalysisEngine.detectOutliersIQR(numericData, config.threshold);
        break;
    }

    return { data: result as T };
  }

  /**
   * 执行聚合分析
   */
  private async performAggregationAnalysis<T>(
    task: AnalysisTask<AggregationConfig>,
    data: unknown[],
  ): Promise<{ data: T }> {
    const config = task.config;
    const result = await this.aggregationEngine.groupBy(data as Record<string, unknown>[], {
      fields: config.groupBy,
      aggregations: config.aggregations,
    });

    return { data: result as T };
  }

  /**
   * 执行预测分析
   */
  private async performPredictionAnalysis<T>(
    task: AnalysisTask<PredictionConfig>,
    data: unknown[],
  ): Promise<{ data: T }> {
    const config = task.config;
    const numericData = this.extractNumericField(data, config.field);

    const result = await this.predictionEngine.predict(numericData, {
      model: config.model,
      steps: config.steps,
    });

    return { data: result as T };
  }

  /**
   * 提取数值字段
   */
  private extractNumericField(data: unknown[], field: string): number[] {
    return data
      .map((item) => {
        if (typeof item === 'number') {
          return item;
        }
        if (typeof item === 'object' && item !== null && field in item) {
          const value = (item as Record<string, unknown>)[field];
          return typeof value === 'number' ? value : NaN;
        }
        return NaN;
      })
      .filter((v) => !isNaN(v));
  }

  /**
   * 调度任务
   */
  private scheduleTask(task: AnalysisTask): void {
    const execute = async () => {
      try {
        // 这里需要从数据源获取数据
        // 实际实现中需要注入数据源访问器
        console.log(`Executing scheduled task: ${task.id}`);
      } catch (error) {
        console.error(`Scheduled task ${task.id} failed:`, error);
      }
    };

    if (task.schedule?.immediate) {
      execute();
    }

    if (task.schedule?.interval) {
      const timer = setInterval(execute, task.schedule.interval);
      this.scheduledTasks.set(task.id, timer as unknown as NodeJS.Timeout);
    }

    // TODO: 支持cron表达式
  }

  /**
   * 从缓存获取
   */
  private getFromCache(taskId: string): AnalysisResult | null {
    const cached = this.cache.get(taskId);
    if (!cached) {
      return null;
    }

    if (Date.now() > cached.expiry) {
      this.cache.delete(taskId);
      return null;
    }

    return cached.result;
  }

  /**
   * 获取缓存大小（用于调试）
   */
  getCacheSize(): number {
    return this.cache.size;
  }

  /**
   * 设置缓存
   */
  private setToCache(taskId: string, result: AnalysisResult, ttl = 3600000): void {
    this.cache.set(taskId, {
      result,
      expiry: Date.now() + ttl,
    });
  }

  /**
   * 更新缓存命中率
   */
  private updateCacheHitRate(): void {
    const total = this.cacheHits + this.cacheMisses;
    this.status.cacheHitRate = total > 0 ? this.cacheHits / total : 0;
  }
}
