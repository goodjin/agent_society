/**
 * 审计日志模块入口
 * @module security/audit
 */

// 类型定义
export * from './types.js';

// 审计收集器
export {
  AuditCollector,
  createAuditCollector
} from './audit_collector.js';

// 审计存储
export {
  InMemoryAuditStorage,
  createAuditStorage
} from './audit_storage.js';
export type {
  IAuditStorage,
  AuditStorageConfig,
  StorageStats
} from './audit_storage.js';

// 审计查询
export {
  AuditQueryManager,
  AggregationType,
  createAuditQueryManager
} from './audit_query.js';
export type {
  AggregationQuery,
  AggregationResult
} from './audit_query.js';

// 审计报告
export {
  AuditReporter,
  ReportType,
  ReportFormat,
  createAuditReporter
} from './audit_reporter.js';
export type {
  ReportConfig,
  GeneratedReport,
  AlertRule,
  Alert,
  ChartConfig
} from './audit_reporter.js';

// 审计分析
export {
  AuditAnalyzer,
  createAuditAnalyzer
} from './audit_analyzer.js';
export type {
  AnomalyDetectionResult,
  BehaviorAnalysisResult,
  RiskAssessmentResult,
  PredictionAnalysisResult
} from './audit_analyzer.js';

// 事件丰富器
export {
  IPLocationEnricher,
  UserAgentEnricher,
  TimeRangeEnricher,
  SessionContextEnricher,
  OperationTracerEnricher,
  AccessFrequencyEnricher,
  createDefaultEnrichers
} from './enrichers.js';
