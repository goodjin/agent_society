// @ts-nocheck
/**
 * Performance Analyzer
 *
 * Analyzes performance metrics to identify:
 * - Bottlenecks
 * - Trends
 * - Anomalies
 * - Optimization recommendations
 */

import type {
  PerformanceMetricsData,
  PerformanceAnalysis,
  Bottleneck,
  Trend,
  Anomaly,
  Recommendation,
  Span
} from './types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';

/**
 * Historical data point
 */
interface HistoricalDataPoint {
  timestamp: number;
  value: number;
}

/**
 * Performance analyzer
 */
export class PerformanceAnalyzer {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, HistoricalDataPoint[]>} */
  private history = new Map<string, HistoricalDataPoint[]>();

  /** @type {number} */
  private maxHistorySize;

  /** @type {number} */
  private analysisWindow;

  /**
   * @param {{logger?: ModuleLogger, maxHistorySize?: number, analysisWindow?: number}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.maxHistorySize = options.maxHistorySize || 1000;
    this.analysisWindow = options.analysisWindow || 3600000; // 1 hour
  }

  /**
   * Record a metric value
   * @param {string} metric
   * @param {number} value
   */
  recordMetric(metric: string, value: number): void {
    if (!this.history.has(metric)) {
      this.history.set(metric, []);
    }

    const data = this.history.get(metric)!;
    data.push({
      timestamp: Date.now(),
      value
    });

    // Trim history
    if (data.length > this.maxHistorySize) {
      data.shift();
    }
  }

  /**
   * Analyze performance metrics
   * @param {PerformanceMetricsData[]} metrics
   * @returns {PerformanceAnalysis}
   */
  analyze(metrics: PerformanceMetricsData[]): PerformanceAnalysis {
    const analysis: PerformanceAnalysis = {
      timestamp: new Date().toISOString(),
      bottlenecks: [],
      trends: [],
      anomalies: [],
      recommendations: []
    };

    for (const metric of metrics) {
      // Record metrics for trend analysis
      this.recordMetric(`${metric.method}:${metric.endpoint}.qps`, metric.qps);
      this.recordMetric(`${metric.method}:${metric.endpoint}.latency.p99`, metric.latency.p99);
      this.recordMetric(`${metric.method}:${metric.endpoint}.errorRate`, metric.errorRate);

      // Identify bottlenecks
      const bottleneck = this._identifyBottleneck(metric);
      if (bottleneck) {
        analysis.bottlenecks.push(bottleneck);
      }

      // Analyze trends
      const trends = this._analyzeTrends(metric);
      analysis.trends.push(...trends);

      // Detect anomalies
      const anomalies = this._detectAnomalies(metric);
      analysis.anomalies.push(...anomalies);
    }

    // Generate recommendations based on findings
    analysis.recommendations = this._generateRecommendations(analysis);

    return analysis;
  }

  /**
   * Analyze traces to find bottlenecks
   * @param {Span[]} spans
   * @returns {Bottleneck[]}
   */
  analyzeTraces(spans: Span[]): Bottleneck[] {
    const bottlenecks: Bottleneck[] = [];
    const spanGroups = new Map<string, Span[]>();

    // Group spans by name
    for (const span of spans) {
      if (!spanGroups.has(span.name)) {
        spanGroups.set(span.name, []);
      }
      spanGroups.get(span.name)!.push(span);
    }

    // Analyze each group
    for (const [name, groupSpans] of spanGroups) {
      if (groupSpans.length < 5) {
        continue; // Need at least 5 samples
      }

      const durations = groupSpans
        .filter(s => s.duration !== undefined)
        .map(s => s.duration!)
        .sort((a, b) => a - b);

      if (durations.length === 0) {
        continue;
      }

      const avgDuration = durations.reduce((sum, d) => sum + d, 0) / durations.length;
      const p99Duration = durations[Math.floor(durations.length * 0.99)] || durations[durations.length - 1];

      // Determine if this is a bottleneck
      if (avgDuration > 500 || p99Duration > 2000) {
        bottlenecks.push({
          type: this._inferBottleneckType(name),
          name,
          impact: p99Duration > 5000 ? 'high' : avgDuration > 1000 ? 'medium' : 'low',
          avgLatency: avgDuration,
          p99Latency: p99Duration,
          throughput: groupSpans.length,
          description: `${name} shows high latency (avg: ${avgDuration.toFixed(0)}ms, p99: ${p99Duration.toFixed(0)}ms)`
        });
      }
    }

    return bottlenecks;
  }

  /**
   * Identify bottleneck in a metric
   * @param {PerformanceMetricsData} metric
   * @returns {Bottleneck | null}
   * @private
   */
  _identifyBottleneck(metric: PerformanceMetricsData): Bottleneck | null {
    // Check if P99 latency is high
    if (metric.latency.p99 > 2000) {
      return {
        type: 'endpoint',
        name: `${metric.method} ${metric.endpoint}`,
        impact: metric.latency.p99 > 5000 ? 'high' : 'medium',
        avgLatency: metric.latency.avg,
        p99Latency: metric.latency.p99,
        throughput: metric.qps * 60, // Convert to per-minute
        description: `High P99 latency (${metric.latency.p99.toFixed(0)}ms) on ${metric.method} ${metric.endpoint}`
      };
    }

    // Check if error rate is high
    if (metric.errorRate > 5) {
      return {
        type: 'endpoint',
        name: `${metric.method} ${metric.endpoint}`,
        impact: metric.errorRate > 10 ? 'high' : 'medium',
        avgLatency: metric.latency.avg,
        p99Latency: metric.latency.p99,
        throughput: metric.qps * 60,
        description: `High error rate (${metric.errorRate.toFixed(1)}%) on ${metric.method} ${metric.endpoint}`
      };
    }

    return null;
  }

  /**
   * Analyze trends in metrics
   * @param {PerformanceMetricsData} metric
   * @returns {Trend[]}
   * @private
   */
  _analyzeTrends(metric: PerformanceMetricsData): Trend[] {
    const trends: Trend[] = [];
    const metricKey = `${metric.method}:${metric.endpoint}`;

    // Analyze QPS trend
    const qpsHistory = this.history.get(`${metricKey}.qps`);
    if (qpsHistory && qpsHistory.length >= 10) {
      const qpsTrend = this._calculateTrend(qpsHistory);
      trends.push({
        metric: 'qps',
        direction: qpsTrend.direction,
        changeRate: qpsTrend.changeRate,
        timeframe: 'last hour',
        significance: qpsTrend.significance
      });
    }

    // Analyze latency trend
    const latencyHistory = this.history.get(`${metricKey}.latency.p99`);
    if (latencyHistory && latencyHistory.length >= 10) {
      const latencyTrend = this._calculateTrend(latencyHistory);
      trends.push({
        metric: 'latency.p99',
        direction: latencyTrend.direction,
        changeRate: latencyTrend.changeRate,
        timeframe: 'last hour',
        significance: latencyTrend.significance
      });
    }

    // Analyze error rate trend
    const errorHistory = this.history.get(`${metricKey}.errorRate`);
    if (errorHistory && errorHistory.length >= 10) {
      const errorTrend = this._calculateTrend(errorHistory);
      trends.push({
        metric: 'errorRate',
        direction: errorTrend.direction,
        changeRate: errorTrend.changeRate,
        timeframe: 'last hour',
        significance: errorTrend.significance
      });
    }

    return trends;
  }

  /**
   * Calculate trend from historical data
   * @param {HistoricalDataPoint[]} history
   * @returns {{direction: 'increasing' | 'decreasing' | 'stable', changeRate: number, significance: 'high' | 'medium' | 'low'}}
   * @private
   */
  _calculateTrend(history: HistoricalDataPoint[]): {
    direction: 'increasing' | 'decreasing' | 'stable';
    changeRate: number;
    significance: 'high' | 'medium' | 'low';
  } {
    if (history.length < 2) {
      return {
        direction: 'stable',
        changeRate: 0,
        significance: 'low'
      };
    }

    const first = history[0].value;
    const last = history[history.length - 1].value;
    const changeRate = first !== 0 ? ((last - first) / first) * 100 : 0;

    let direction: 'increasing' | 'decreasing' | 'stable';
    if (Math.abs(changeRate) < 5) {
      direction = 'stable';
    } else if (changeRate > 0) {
      direction = 'increasing';
    } else {
      direction = 'decreasing';
    }

    let significance: 'high' | 'medium' | 'low';
    if (Math.abs(changeRate) > 50) {
      significance = 'high';
    } else if (Math.abs(changeRate) > 20) {
      significance = 'medium';
    } else {
      significance = 'low';
    }

    return {
      direction,
      changeRate,
      significance
    };
  }

  /**
   * Detect anomalies in metrics
   * @param {PerformanceMetricsData} metric
   * @returns {Anomaly[]}
   * @private
   */
  _detectAnomalies(metric: PerformanceMetricsData): Anomaly[] {
    const anomalies: Anomaly[] = [];
    const metricKey = `${metric.method}:${metric.endpoint}`;

    // Check for P99 latency anomalies
    const latencyHistory = this.history.get(`${metricKey}.latency.p99`);
    if (latencyHistory && latencyHistory.length >= 20) {
      const anomaly = this._detectAnomaly('latency.p99', metric.latency.p99, latencyHistory);
      if (anomaly) {
        anomalies.push(anomaly);
      }
    }

    // Check for error rate anomalies
    const errorHistory = this.history.get(`${metricKey}.errorRate`);
    if (errorHistory && errorHistory.length >= 20) {
      const anomaly = this._detectAnomaly('errorRate', metric.errorRate, errorHistory);
      if (anomaly) {
        anomalies.push(anomaly);
      }
    }

    return anomalies;
  }

  /**
   * Detect anomaly using statistical analysis
   * @param {string} metric
   * @param {number} value
   * @param {HistoricalDataPoint[]} history
   * @returns {Anomaly | null}
   * @private
   */
  _detectAnomaly(metric: string, value: number, history: HistoricalDataPoint[]): Anomaly | null {
    const values = history.map(h => h.value);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
    const stdDev = Math.sqrt(variance);

    const deviation = Math.abs((value - mean) / stdDev);

    // Consider it an anomaly if it's more than 2 standard deviations away
    if (deviation > 2) {
      return {
        metric,
        timestamp: new Date().toISOString(),
        expectedValue: mean,
        actualValue: value,
        deviation,
        severity: deviation > 3 ? 'high' : deviation > 2.5 ? 'medium' : 'low',
        description: `${metric} is ${deviation.toFixed(1)}σ from normal (expected: ${mean.toFixed(2)}, actual: ${value.toFixed(2)})`
      };
    }

    return null;
  }

  /**
   * Generate optimization recommendations
   * @param {PerformanceAnalysis} analysis
   * @returns {Recommendation[]}
   * @private
   */
  _generateRecommendations(analysis: PerformanceAnalysis): Recommendation[] {
    const recommendations: Recommendation[] = [];

    // Check for latency bottlenecks
    const latencyBottlenecks = analysis.bottlenecks.filter(b => b.p99Latency > 2000);
    if (latencyBottlenecks.length > 0) {
      recommendations.push({
        category: 'performance',
        priority: 'high',
        title: 'Optimize High-Latency Endpoints',
        description: `${latencyBottlenecks.length} endpoint(s) with P99 latency > 2s detected. Consider adding caching, optimizing queries, or implementing async processing.`,
        expectedImpact: '20-50% reduction in latency',
        effort: 'medium'
      });
    }

    // Check for error rate issues
    const errorAnomalies = analysis.anomalies.filter(a => a.metric === 'errorRate');
    if (errorAnomalies.length > 0) {
      recommendations.push({
        category: 'reliability',
        priority: 'high',
        title: 'Reduce Error Rates',
        description: 'High error rates detected. Review error logs, improve error handling, and add retry logic for transient failures.',
        expectedImpact: 'Improved reliability and user experience',
        effort: 'medium'
      });
    }

    // Check for increasing trends
    const increasingTrends = analysis.trends.filter(
      t => t.direction === 'increasing' && t.significance === 'high'
    );
    if (increasingTrends.length > 0) {
      recommendations.push({
        category: 'scalability',
        priority: 'medium',
        title: 'Prepare for Increased Load',
        description: `Significant increasing trends detected in: ${increasingTrends.map(t => t.metric).join(', ')}. Consider scaling infrastructure or optimizing performance.`,
        expectedImpact: 'Maintain performance under load',
        effort: 'high'
      });
    }

    // Check for QPS scaling needs
    const highQpstrends = analysis.trends.filter(
      t => t.metric === 'qps' && t.direction === 'increasing' && t.changeRate > 50
    );
    if (highQpstrends.length > 0) {
      recommendations.push({
        category: 'scalability',
        priority: 'high',
        title: 'Scale for Traffic Growth',
        description: 'QPS increasing rapidly. Implement auto-scaling, load balancing, or rate limiting to handle growth.',
        expectedImpact: 'Handle 2x current load without degradation',
        effort: 'high'
      });
    }

    return recommendations;
  }

  /**
   * Infer bottleneck type from span name
   * @param {string} name
   * @returns {Bottleneck['type']}
   * @private
   */
  _inferBottleneckType(name: string): Bottleneck['type'] {
    const lowerName = name.toLowerCase();

    if (lowerName.includes('database') || lowerName.includes('db') || lowerName.includes('query')) {
      return 'database';
    } else if (lowerName.includes('http') || lowerName.includes('api') || lowerName.includes('external')) {
      return 'external_service';
    } else if (lowerName.includes('compute') || lowerName.includes('process') || lowerName.includes('calculate')) {
      return 'algorithm';
    } else {
      return 'endpoint';
    }
  }

  /**
   * Get historical data for a metric
   * @param {string} metric
   * @param {number} duration
   * @returns {HistoricalDataPoint[]}
   */
  getHistory(metric: string, duration = 3600000): HistoricalDataPoint[] {
    const history = this.history.get(metric);
    if (!history) {
      return [];
    }

    const cutoff = Date.now() - duration;
    return history.filter(point => point.timestamp >= cutoff);
  }

  /**
   * Get statistics
   * @returns {{metrics: number, dataPoints: number}}
   */
  getStats(): { metrics: number; dataPoints: number } {
    let dataPoints = 0;
    for (const history of this.history.values()) {
      dataPoints += history.length;
    }

    return {
      metrics: this.history.size,
      dataPoints
    };
  }

  /**
   * Clear all history
   */
  clear(): void {
    this.history.clear();
    void this.log?.info?.('Performance analyzer history cleared');
  }
}

/**
 * Create a performance analyzer
 * @param {{logger?: ModuleLogger, maxHistorySize?: number, analysisWindow?: number}} options
 * @returns {PerformanceAnalyzer}
 */
export function createPerformanceAnalyzer(options = {}): PerformanceAnalyzer {
  return new PerformanceAnalyzer(options);
}
