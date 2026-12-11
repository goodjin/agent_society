/**
 * APM (Application Performance Monitoring) Type Definitions
 */

/**
 * Span status
 */
export type SpanStatus = 'ok' | 'error' | 'cancelled';

/**
 * Span kind
 */
export type SpanKind = 'internal' | 'server' | 'client' | 'producer' | 'consumer';

/**
 * Trace context for distributed tracing
 */
export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  baggage: Map<string, string>;
}

/**
 * Span attributes
 */
export interface SpanAttributes {
  [key: string]: string | number | boolean | undefined;
}

/**
 * Span events for timeline
 */
export interface SpanEvent {
  name: string;
  timestamp: number;
  attributes?: SpanAttributes;
}

/**
 * A span represents a single operation in a distributed trace
 */
export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: SpanKind;
  startTime: number;
  endTime?: number;
  duration?: number;
  status: SpanStatus;
  attributes: SpanAttributes;
  events: SpanEvent[];
  children?: Span[];
}

/**
 * Trace represents a complete distributed transaction
 */
export interface Trace {
  traceId: string;
  rootSpan: Span;
  spans: Map<string, Span>;
  startTime: number;
  endTime?: number;
  duration?: number;
}

/**
 * Performance metrics data
 */
export interface PerformanceMetricsData {
  type: 'performance';
  timestamp: string;
  endpoint: string;
  method: string;
  qps: number; // Queries per second
  latency: {
    p50: number;
    p90: number;
    p95: number;
    p99: number;
    avg: number;
  };
  errorRate: number;
  requestCount: number;
  errorCount: number;
}

/**
 * Business metrics data
 */
export interface BusinessMetricsData {
  type: 'business';
  timestamp: string;
  agents: {
    total: number;
    active: number;
    idle: number;
  };
  tasks: {
    total: number;
    completed: number;
    failed: number;
    inProgress: number;
    completionRate: number;
  };
  tools: {
    totalCalls: number;
    successfulCalls: number;
    failedCalls: number;
    avgExecutionTime: number;
  };
}

/**
 * Alert rule types
 */
export type AlertRuleType = 'performance' | 'business' | 'error_rate' | 'custom';

/**
 * Alert rule condition
 */
export interface AlertCondition {
  metric: string;
  operator: 'gt' | 'lt' | 'eq' | 'gte' | 'lte';
  threshold: number;
  duration?: number; // milliseconds
}

/**
 * Alert rule
 */
export interface AlertRule {
  id: string;
  name: string;
  type: AlertRuleType;
  enabled: boolean;
  conditions: AlertCondition[];
  severity: 'info' | 'warning' | 'critical';
  cooldown: number; // milliseconds between alerts
}

/**
 * Alert notification
 */
export interface AlertNotification {
  id: string;
  ruleId: string;
  ruleName: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  timestamp: string;
  data: Record<string, any>;
  acknowledged: boolean;
}

/**
 * Performance analysis result
 */
export interface PerformanceAnalysis {
  timestamp: string;
  bottlenecks: Bottleneck[];
  trends: Trend[];
  anomalies: Anomaly[];
  recommendations: Recommendation[];
}

/**
 * Bottleneck analysis
 */
export interface Bottleneck {
  type: 'endpoint' | 'database' | 'external_service' | 'algorithm';
  name: string;
  impact: 'high' | 'medium' | 'low';
  avgLatency: number;
  p99Latency: number;
  throughput: number;
  description: string;
}

/**
 * Trend analysis
 */
export interface Trend {
  metric: string;
  direction: 'increasing' | 'decreasing' | 'stable';
  changeRate: number; // percentage
  timeframe: string;
  significance: 'high' | 'medium' | 'low';
}

/**
 * Anomaly detection result
 */
export interface Anomaly {
  metric: string;
  timestamp: string;
  expectedValue: number;
  actualValue: number;
  deviation: number; // standard deviations
  severity: 'high' | 'medium' | 'low';
  description: string;
}

/**
 * Optimization recommendation
 */
export interface Recommendation {
  category: 'performance' | 'scalability' | 'reliability' | 'cost';
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  expectedImpact: string;
  effort: 'low' | 'medium' | 'high';
}
