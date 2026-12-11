/**
 * Metrics Collection Module
 *
 * Provides metrics aggregation, compression, and storage optimization.
 */

export * from './collector.js';

// Re-export main classes for convenience
export {
  MetricsCollector,
  createMetricsCollector,
  createDefaultAggregationWindows
} from './collector.js';

export type {
  AggregationType,
  AggregationWindow,
  AggregatedMetric,
  MetricsCollectorConfig
} from './collector.js';
