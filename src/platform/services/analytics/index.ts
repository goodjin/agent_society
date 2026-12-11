/**
 * Analytics Data Collection Service
 *
 * Provides comprehensive data collection capabilities supporting multiple
 * data sources including HTTP endpoints, files, and databases.
 *
 * @module analytics
 */

// Import classes for use in service classes
import { StatisticsEngine } from './engine/statistics.js';
import { AdvancedAnalysisEngine } from './engine/advanced_analysis.js';
import { AggregationEngine } from './engine/aggregation.js';
import { PredictionEngine } from './engine/prediction.js';
import { AnalysisPipeline } from './engine/analysis_pipeline.js';
import { TemplateEngine } from './reporting/template_engine.js';
import { ReportGenerator } from './reporting/report_generator.js';
import { ReportScheduler } from './reporting/scheduler.js';
import { ReportManager } from './reporting/manager.js';

// Import types for use in service classes
import type { ReportFormat, ReportData, TemplateSection, TemplateVariable, ScheduleType } from './reporting/types.js';

// Type definitions
export type {
  DataSourceType,
  CollectionStatus,
  CollectedData,
  ValidationResult,
  CollectionStats,
  DataCollector,
  HttpCollectionConfig,
  FileCollectionConfig,
  DatabaseCollectionConfig,
  BufferConfig,
  BatchResult,
  BufferStats,
} from './types.js';

// Base collector
export { BaseCollector } from './collectors/base_collector.js';

// Collection scheduler
export { CollectionScheduler } from './collectors/collection_scheduler.js';

// HTTP collector
export { HttpCollector, WebhookHandler } from './collectors/http_collector.js';

// File collector
export { FileCollector, LogParser } from './collectors/file_collector.js';

// Database collector
export { DatabaseCollector } from './collectors/database_collector.js';

// Data buffer
export { DataBuffer, BatchProcessor, BufferPool } from './buffer/data_buffer.js';

// ===== Analysis Engines (T-030) =====

// Statistics Engine
export {
  StatisticsEngine,
  type BasicStatistics,
  type Dataset,
  type DistributionStatistics,
  type PercentileStatistics,
  type StatisticalSummary,
} from './engine/statistics.js';

// Advanced Analysis Engine
export {
  AdvancedAnalysisEngine,
  type CorrelationResult,
  type DataPoint,
  type OutlierResult,
  type RegressionResult,
  type TimeSeriesDecomposition,
  type TimeSeriesStatistics,
} from './engine/advanced_analysis.js';

// Aggregation Engine
export {
  AggregationEngine,
  type AggregateConfig,
  type AggregateFunction,
  type AggregateResult,
  type GroupByConfig,
  type MultiDimAnalysisResult,
  type PivotConfig,
  type PivotResult,
  type WindowConfig,
  type WindowResult,
} from './engine/aggregation.js';

// Prediction Engine
export {
  PredictionEngine,
  type AnomalyPredictionResult,
  type ModelType,
  type PredictionConfig,
  type PredictionResult,
  type SeasonalityResult,
  type TimeSeriesPrediction,
  type TrendAnalysisResult,
} from './engine/prediction.js';

// Analysis Pipeline
export {
  AnalysisPipeline,
  type AggregationConfig as PipelineAggregationConfig,
  type AnalysisConfig,
  type AnalysisResult,
  type AnalysisTask,
  type AnalysisType,
  type CorrelationConfig,
  type OutlierConfig as PipelineOutlierConfig,
  type PipelineStatus,
  type PredictionConfig as PipelinePredictionConfig,
  type RegressionConfig,
  type ScheduleConfig,
  type StatisticsConfig,
} from './engine/analysis_pipeline.js';

// ===== Reporting System (T-032) =====

// Reporting Types
export type {
  ReportFormat,
  ReportStatus,
  TemplateLayout,
  SectionType,
  VariableType,
  ScheduleType,
  ReportTemplate,
  TemplateSection,
  TemplateVariable,
  ReportData,
  Report,
  ReportGenerationOptions,
  ReportSchedule,
  ReportSubscription,
  ReportLibraryItem,
  ReportSearchFilters,
  ReportSearchResults,
  ReportGenerationStats,
} from './reporting/types.js';

// Template Engine
export { TemplateEngine, TemplateEditor } from './reporting/template_engine.js';

// Report Generator
export {
  ReportGenerator,
  ReportUtils,
  type GenerationOptions,
} from './reporting/report_generator.js';

// Report Scheduler
export { ReportScheduler } from './reporting/scheduler.js';

// Report Manager
export { ReportManager } from './reporting/manager.js';

/**
 * Analytics Analysis Service
 *
 * 提供统一的数据分析服务接口
 */
export class AnalyticsAnalysisService {
  private statistics: StatisticsEngine;
  private advancedAnalysis: AdvancedAnalysisEngine;
  private aggregation: AggregationEngine;
  private prediction: PredictionEngine;
  private pipeline: AnalysisPipeline;

  constructor() {
    this.statistics = new StatisticsEngine();
    this.advancedAnalysis = new AdvancedAnalysisEngine();
    this.aggregation = new AggregationEngine();
    this.prediction = new PredictionEngine();
    this.pipeline = new AnalysisPipeline();
  }

  /**
   * 获取统计分析引擎
   */
  getStatisticsEngine(): StatisticsEngine {
    return this.statistics;
  }

  /**
   * 获取高级分析引擎
   */
  getAdvancedAnalysisEngine(): AdvancedAnalysisEngine {
    return this.advancedAnalysis;
  }

  /**
   * 获取聚合分析引擎
   */
  getAggregationEngine(): AggregationEngine {
    return this.aggregation;
  }

  /**
   * 获取预测分析引擎
   */
  getPredictionEngine(): PredictionEngine {
    return this.prediction;
  }

  /**
   * 获取分析管道
   */
  getPipeline(): AnalysisPipeline {
    return this.pipeline;
  }

  /**
   * 快速统计分析
   */
  async quickStats(data: number[]) {
    return this.statistics.analyze(data);
  }

  /**
   * 快速相关性分析
   */
  async quickCorrelate(x: number[], y: number[]) {
    return this.advancedAnalysis.correlate(x, y);
  }

  /**
   * 快速预测
   */
  async quickPredict(data: number[], steps: number) {
    return this.prediction.predict(data, { model: 'linear', steps });
  }

  /**
   * 快速分组聚合
   */
  async quickGroupBy<T extends Record<string, unknown>>(
    data: T[],
    fields: string[],
    aggregations: Array<{ field: string; func: 'sum' | 'avg' | 'count' | 'min' | 'max' }>,
  ) {
    return this.aggregation.groupBy(data, { fields, aggregations });
  }
}

/**
 * Analytics Reporting Service
 *
 * 提供统一的报告生成和管理服务接口
 */
export class AnalyticsReportingService {
  private templateEngine: TemplateEngine;
  private reportGenerator: ReportGenerator;
  private scheduler: ReportScheduler;
  private manager: ReportManager;

  constructor(storagePath?: string) {
    this.templateEngine = new TemplateEngine();
    this.reportGenerator = new ReportGenerator(this.templateEngine);
    this.scheduler = new ReportScheduler(this.reportGenerator, this.templateEngine);
    this.manager = new ReportManager(storagePath);
  }

  /**
   * 获取模板引擎
   */
  getTemplateEngine(): TemplateEngine {
    return this.templateEngine;
  }

  /**
   * 获取报告生成器
   */
  getReportGenerator(): ReportGenerator {
    return this.reportGenerator;
  }

  /**
   * 获取报告调度器
   */
  getScheduler(): ReportScheduler {
    return this.scheduler;
  }

  /**
   * 获取报告管理器
   */
  getManager(): ReportManager {
    return this.manager;
  }

  /**
   * 快速生成报告
   */
  async quickGenerateReport(
    templateId: string,
    format: ReportFormat,
    data: ReportData
  ) {
    return this.reportGenerator.generate({
      templateId,
      format,
      data,
    });
  }

  /**
   * 快速创建模板
   */
  async quickCreateTemplate(
    name: string,
    sections: TemplateSection[],
    variables?: TemplateVariable[]
  ) {
    return this.templateEngine.createTemplate({
      name,
      layout: 'single-column',
      sections,
      variables: variables || [],
      styles: {},
      metadata: {},
    });
  }

  /**
   * 快速调度报告
   */
  async quickScheduleReport(
    name: string,
    templateId: string,
    scheduleType: ScheduleType,
    scheduleConfig: any
  ) {
    return this.scheduler.createSchedule({
      name,
      templateId,
      scheduleType,
      scheduleConfig,
      dataConfig: { variables: {} },
      outputConfig: {
        formats: ['html'],
        destinations: [],
      },
      enabled: false,
    });
  }
}

// 默认导出分析服务
export default AnalyticsAnalysisService;
