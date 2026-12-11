/**
 * APM (Application Performance Monitoring) Module
 *
 * Provides distributed tracing, performance metrics collection,
 * business metrics tracking, alerting, and performance analysis.
 */

export * from './types.js';
export * from './tracer.js';
export * from './metrics_collector.js';
export * from './business_metrics.js';
export * from './analyzer.js';

// Re-export main classes for convenience
export { Tracer, createTracer } from './tracer.js';
export {
  PerformanceMetricsCollector,
  createPerformanceMetricsCollector,
  createRequestRecordingMiddleware
} from './metrics_collector.js';
export {
  BusinessMetricsCollector,
  createBusinessMetricsCollector
} from './business_metrics.js';
export { PerformanceAnalyzer, createPerformanceAnalyzer } from './analyzer.js';
