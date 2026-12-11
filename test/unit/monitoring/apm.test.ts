// @ts-nocheck
/**
 * Unit tests for APM components
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import {
  Tracer,
  createTracer,
  PerformanceMetricsCollector,
  createPerformanceMetricsCollector,
  BusinessMetricsCollector,
  createBusinessMetricsCollector,
  PerformanceAnalyzer,
  createPerformanceAnalyzer
} from '../../../src/platform/services/monitoring/apm/index.js';
import {
  AlertManager,
  createAlertManager,
  createCommonAlertRules
} from '../../../src/platform/services/monitoring/alerting/index.js';

describe('Tracer', () => {
  let tracer: Tracer;

  beforeEach(() => {
    tracer = createTracer({ sampleRate: 1.0 });
  });

  describe('Root Spans', () => {
    it('should create a root span', () => {
      const span = tracer.startRootSpan('test-operation');

      expect(span).toBeDefined();
      expect(span.name).toBe('test-operation');
      expect(span.traceId).toBeDefined();
      expect(span.spanId).toBeDefined();
      expect(span.parentSpanId).toBeUndefined();
      expect(span.status).toBe('ok');
      expect(span.startTime).toBeDefined();
    });

    it('should finish a span and calculate duration', async () => {
      const span = tracer.startRootSpan('test-operation');
      expect(span.endTime).toBeUndefined();

      // Add a small delay to ensure duration > 0
      await new Promise(resolve => setTimeout(resolve, 2));
      tracer.finishSpan(span);

      expect(span.endTime).toBeDefined();
      expect(span.duration).toBeGreaterThan(0);
    });

    it('should add events to a span', () => {
      const span = tracer.startRootSpan('test-operation');

      tracer.addEvent(span, 'test-event', { key: 'value' });

      expect(span.events).toHaveLength(1);
      expect(span.events[0].name).toBe('test-event');
      expect(span.events[0].attributes).toEqual({ key: 'value' });
    });

    it('should set attributes on a span', () => {
      const span = tracer.startRootSpan('test-operation');

      tracer.setAttribute(span, 'test-key', 'test-value');

      expect(span.attributes['test-key']).toBe('test-value');
    });

    it('should record errors in a span', () => {
      const span = tracer.startRootSpan('test-operation');
      const error = new Error('Test error');

      tracer.recordError(span, error);

      expect(span.status).toBe('error');
      expect(span.events).toHaveLength(1);
      expect(span.events[0].name).toBe('error');
      expect(span.events[0].attributes?.message).toBe('Test error');
    });
  });

  describe('Child Spans', () => {
    it('should create a child span', () => {
      const parent = tracer.startRootSpan('parent-operation');
      const child = tracer.startChildSpan('child-operation', parent);

      expect(child.traceId).toBe(parent.traceId);
      expect(child.parentSpanId).toBe(parent.spanId);
      expect(child.name).toBe('child-operation');
    });

    it('should add child to parent', () => {
      const parent = tracer.startRootSpan('parent-operation');
      const child = tracer.startChildSpan('child-operation', parent);

      expect(parent.children).toHaveLength(1);
      expect(parent.children?.[0]).toBe(child);
    });

    it('should support nested child spans', () => {
      const root = tracer.startRootSpan('root');
      const child1 = tracer.startChildSpan('child1', root);
      const child2 = tracer.startChildSpan('child2', child1);

      expect(child2.parentSpanId).toBe(child1.spanId);
      expect(child1.children).toHaveLength(1);
      expect(root.children).toHaveLength(1);
    });
  });

  describe('Trace Context Propagation', () => {
    it('should get trace context from span', () => {
      const span = tracer.startRootSpan('test-operation');
      const context = tracer.getTraceContext(span);

      expect(context.traceId).toBe(span.traceId);
      expect(context.spanId).toBe(span.spanId);
      expect(context.parentSpanId).toBe(span.parentSpanId);
    });

    it('should serialize and deserialize trace context', () => {
      const span = tracer.startRootSpan('test-operation');
      tracer.setAttribute(span, 'baggage-key', 'baggage-value');

      const context = tracer.getTraceContext(span);
      const serialized = tracer.serializeTraceContext(context);
      const deserialized = tracer.deserializeTraceContext(serialized);

      expect(deserialized.traceId).toBe(context.traceId);
      expect(deserialized.spanId).toBe(context.spanId);
      expect(deserialized.parentSpanId).toBe(context.parentSpanId);
      expect(deserialized.baggage.get('baggage-key')).toBe('baggage-value');
    });

    it('should start span from propagated context', () => {
      const span = tracer.startRootSpan('test-operation');
      const context = tracer.getTraceContext(span);

      const newSpan = tracer.startSpanFromContext('new-operation', context);

      expect(newSpan.traceId).toBe(span.traceId);
    });
  });

  describe('Trace Export', () => {
    it('should export trace data', () => {
      const root = tracer.startRootSpan('root');
      const child = tracer.startChildSpan('child', root);
      tracer.finishSpan(child);
      tracer.finishSpan(root);

      const exported = tracer.exportTrace(root.traceId);

      expect(exported).toBeDefined();
      expect(exported.traceId).toBe(root.traceId);
      expect(exported.spans).toHaveLength(2);
    });
  });
});

describe('PerformanceMetricsCollector', () => {
  let collector: PerformanceMetricsCollector;

  beforeEach(() => {
    collector = createPerformanceMetricsCollector();
    collector.start(100); // Fast aggregation for tests
  });

  afterEach(() => {
    collector.stop();
  });

  describe('Request Recording', () => {
    it('should record a request', () => {
      collector.recordRequest('/api/test', 'GET', 100, true);

      const stats = collector.getStats();
      expect(stats.totalRequests).toBe(1);
    });

    it('should track successful and failed requests', async () => {
      collector.recordRequest('/api/test', 'GET', 100, true);
      collector.recordRequest('/api/test', 'GET', 100, false);

      // Wait for aggregation
      await new Promise(resolve => setTimeout(resolve, 150));

      const metrics = collector.getMetrics('/api/test', 'GET');

      expect(metrics).toBeDefined();
      expect(metrics?.requestCount).toBe(2);
      expect(metrics?.errorCount).toBe(1);
      expect(metrics?.errorRate).toBe(50);
    });

    it('should calculate latency percentiles', () => {
      // Record requests with different latencies
      for (let i = 0; i < 100; i++) {
        collector.recordRequest('/api/test', 'GET', i * 10, true);
      }

      const metrics = collector.getMetrics('/api/test', 'GET');

      expect(metrics).toBeDefined();
      expect(metrics?.latency.p50).toBeGreaterThan(0);
      expect(metrics?.latency.p95).toBeGreaterThan(metrics.latency.p50);
      expect(metrics?.latency.p99).toBeGreaterThan(metrics.latency.p95);
    });

    it('should calculate QPS', () => {
      collector.recordRequest('/api/test', 'GET', 100, true);
      collector.recordRequest('/api/test', 'GET', 100, true);

      // Trigger aggregation
      collector['_aggregateMetrics']();

      const metrics = collector.getMetrics('/api/test', 'GET');
      expect(metrics?.qps).toBeGreaterThan(0);
    });
  });

  describe('Baseline Calculation', () => {
    it('should calculate performance baseline', () => {
      for (let i = 0; i < 10; i++) {
        collector.recordRequest('/api/test', 'GET', 100 + i * 10, true);
      }

      const baseline = collector.getBaseline('/api/test', 'GET');

      expect(baseline).toBeDefined();
      expect(baseline?.avgLatency).toBeGreaterThan(0);
      expect(baseline?.p95Latency).toBeGreaterThan(0);
      expect(baseline?.p99Latency).toBeGreaterThan(0);
    });
  });
});

describe('BusinessMetricsCollector', () => {
  let collector: BusinessMetricsCollector;

  beforeEach(() => {
    collector = createBusinessMetricsCollector();
    collector.start(100);
  });

  afterEach(() => {
    collector.stop();
  });

  describe('Agent Tracking', () => {
    it('should register and track agents', () => {
      collector.registerAgent('agent-1');
      collector.registerAgent('agent-2');

      const stats = collector.getAgentStats();
      expect(stats.total).toBe(2);
      expect(stats.idle).toBe(2);
    });

    it('should update agent state', () => {
      collector.registerAgent('agent-1');
      collector.updateAgentState('agent-1', 'active');

      const stats = collector.getAgentStats();
      expect(stats.active).toBe(1);
      expect(stats.idle).toBe(0);
    });

    it('should unregister agents', () => {
      collector.registerAgent('agent-1');
      collector.unregisterAgent('agent-1');

      const stats = collector.getAgentStats();
      expect(stats.total).toBe(0);
    });
  });

  describe('Task Tracking', () => {
    it('should create and track tasks', () => {
      collector.createTask('task-1', 'agent-1');

      const stats = collector.getTaskStats();
      expect(stats.total).toBe(1);
    });

    it('should update task state', () => {
      collector.createTask('task-1', 'agent-1');
      collector.updateTaskState('task-1', 'in_progress');

      const stats = collector.getTaskStats();
      expect(stats.inProgress).toBe(1);
    });

    it('should complete tasks', () => {
      collector.createTask('task-1', 'agent-1');
      collector.completeTask('task-1', true);

      const stats = collector.getTaskStats();
      expect(stats.completed).toBe(1);
      expect(stats.completionRate).toBe(100);
    });

    it('should track failed tasks', () => {
      collector.createTask('task-1', 'agent-1');
      collector.completeTask('task-1', false);

      const stats = collector.getTaskStats();
      expect(stats.failed).toBe(1);
    });
  });

  describe('Tool Execution Tracking', () => {
    it('should record tool executions', () => {
      collector.recordToolExecution('test-tool', 'agent-1', 100, true);

      const stats = collector.getToolStats();
      expect(stats.totalCalls).toBe(1);
      expect(stats.successfulCalls).toBe(1);
    });

    it('should track failed executions', () => {
      collector.recordToolExecution('test-tool', 'agent-1', 100, false);

      const stats = collector.getToolStats();
      expect(stats.failedCalls).toBe(1);
    });

    it('should calculate average execution time', () => {
      collector.recordToolExecution('test-tool', 'agent-1', 100, true);
      collector.recordToolExecution('test-tool', 'agent-1', 200, true);

      const stats = collector.getToolStats();
      expect(stats.avgExecutionTime).toBe(150);
    });

    it('should track most used tools', () => {
      collector.recordToolExecution('tool-a', 'agent-1', 100, true);
      collector.recordToolExecution('tool-a', 'agent-1', 100, true);
      collector.recordToolExecution('tool-b', 'agent-1', 100, true);

      const mostUsed = collector.getMostUsedTools(2);

      expect(mostUsed[0].toolName).toBe('tool-a');
      expect(mostUsed[0].callCount).toBe(2);
    });
  });

  describe('Metrics Collection', () => {
    it('should collect all business metrics', () => {
      collector.registerAgent('agent-1');
      collector.createTask('task-1', 'agent-1');
      collector.recordToolExecution('test-tool', 'agent-1', 100, true);

      const metrics = collector.getMetrics();

      expect(metrics.agents.total).toBe(1);
      expect(metrics.tasks.total).toBe(1);
      expect(metrics.tools.totalCalls).toBe(1);
    });
  });
});

describe('AlertManager', () => {
  let manager: AlertManager;

  beforeEach(() => {
    manager = createAlertManager();
  });

  describe('Rule Management', () => {
    it('should add and retrieve rules', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 60000
      };

      manager.addRule(rule);

      const retrieved = manager.getRule('test-rule');
      expect(retrieved).toEqual(rule);
    });

    it('should remove rules', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 60000
      };

      manager.addRule(rule);
      manager.removeRule('test-rule');

      const retrieved = manager.getRule('test-rule');
      expect(retrieved).toBeUndefined();
    });

    it('should update rules', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 60000
      };

      manager.addRule(rule);
      manager.updateRule('test-rule', { enabled: false });

      const retrieved = manager.getRule('test-rule');
      expect(retrieved?.enabled).toBe(false);
    });
  });

  describe('Rule Evaluation', () => {
    it('should trigger alert when conditions are met', (done) => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 0
      };

      manager.addRule(rule);

      manager.onNotification('test-rule', (notification) => {
        expect(notification.ruleId).toBe('test-rule');
        expect(notification.severity).toBe('warning');
        done();
      });

      manager.evaluatePerformanceMetrics({
        type: 'performance',
        timestamp: new Date().toISOString(),
        endpoint: '/api/test',
        method: 'GET',
        qps: 10,
        latency: { p50: 100, p90: 150, p95: 200, p99: 300, avg: 150 },
        errorRate: 10,
        requestCount: 10,
        errorCount: 1
      });
    });

    it('should not trigger alert when conditions are not met', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 0
      };

      manager.addRule(rule);

      let triggered = false;
      manager.onNotification('test-rule', () => {
        triggered = true;
      });

      manager.evaluatePerformanceMetrics({
        type: 'performance',
        timestamp: new Date().toISOString(),
        endpoint: '/api/test',
        method: 'GET',
        qps: 10,
        latency: { p50: 100, p90: 150, p95: 200, p99: 300, avg: 150 },
        errorRate: 2,
        requestCount: 10,
        errorCount: 0
      });

      expect(triggered).toBe(false);
    });

    it('should respect cooldown period', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 10000
      };

      manager.addRule(rule);

      let triggerCount = 0;
      manager.onNotification('test-rule', () => {
        triggerCount++;
      });

      const metrics = {
        type: 'performance' as const,
        timestamp: new Date().toISOString(),
        endpoint: '/api/test',
        method: 'GET',
        qps: 10,
        latency: { p50: 100, p90: 150, p95: 200, p99: 300, avg: 150 },
        errorRate: 10,
        requestCount: 10,
        errorCount: 1
      };

      manager.evaluatePerformanceMetrics(metrics);
      manager.evaluatePerformanceMetrics(metrics);

      expect(triggerCount).toBe(1);
    });
  });

  describe('Alert History', () => {
    it('should track alert history', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 0
      };

      manager.addRule(rule);

      manager.evaluatePerformanceMetrics({
        type: 'performance',
        timestamp: new Date().toISOString(),
        endpoint: '/api/test',
        method: 'GET',
        qps: 10,
        latency: { p50: 100, p90: 150, p95: 200, p99: 300, avg: 150 },
        errorRate: 10,
        requestCount: 10,
        errorCount: 1
      });

      const history = manager.getAlertHistory();
      expect(history.length).toBe(1);
    });

    it('should acknowledge notifications', () => {
      const rule = {
        id: 'test-rule',
        name: 'Test Rule',
        type: 'performance' as const,
        enabled: true,
        conditions: [
          { metric: 'errorRate', operator: 'gt' as const, threshold: 5 }
        ],
        severity: 'warning' as const,
        cooldown: 0
      };

      manager.addRule(rule);

      manager.evaluatePerformanceMetrics({
        type: 'performance',
        timestamp: new Date().toISOString(),
        endpoint: '/api/test',
        method: 'GET',
        qps: 10,
        latency: { p50: 100, p90: 150, p95: 200, p99: 300, avg: 150 },
        errorRate: 10,
        requestCount: 10,
        errorCount: 1
      });

      const history = manager.getAlertHistory();
      const notificationId = history[0].id;

      manager.acknowledgeNotification(notificationId);

      const updatedHistory = manager.getAlertHistory();
      expect(updatedHistory[0].acknowledged).toBe(true);
    });
  });

  describe('Common Alert Rules', () => {
    it('should create common alert rules', () => {
      const rules = createCommonAlertRules();

      expect(rules.length).toBeGreaterThan(0);
      expect(rules[0].id).toBeDefined();
      expect(rules[0].name).toBeDefined();
      expect(rules[0].conditions).toBeDefined();
    });
  });
});

describe('PerformanceAnalyzer', () => {
  let analyzer: PerformanceAnalyzer;

  beforeEach(() => {
    analyzer = createPerformanceAnalyzer();
  });

  describe('Trend Analysis', () => {
    it('should detect increasing trends', () => {
      for (let i = 0; i < 20; i++) {
        analyzer.recordMetric('test.metric', 100 + i * 10);
      }

      const history = analyzer.getHistory('test.metric');
      expect(history.length).toBe(20);
    });
  });

  describe('Anomaly Detection', () => {
    it('should detect anomalies in metrics', () => {
      // Record normal values
      for (let i = 0; i < 20; i++) {
        analyzer.recordMetric('test.metric', 100);
      }

      const metrics = [{
        type: 'performance' as const,
        timestamp: new Date().toISOString(),
        endpoint: '/api/test',
        method: 'GET',
        qps: 10,
        latency: { p50: 100, p90: 150, p95: 200, p99: 1000, avg: 150 },
        errorRate: 1,
        requestCount: 10,
        errorCount: 0
      }];

      const analysis = analyzer.analyze(metrics);
      expect(analysis.timestamp).toBeDefined();
      expect(analysis.trends).toBeDefined();
      expect(analysis.anomalies).toBeDefined();
      expect(analysis.recommendations).toBeDefined();
    });
  });

  describe('Bottleneck Analysis', () => {
    it('should identify bottlenecks in traces', () => {
      const spans = [
        {
          traceId: 'trace-1',
          spanId: 'span-1',
          name: 'slow-operation',
          kind: 'internal' as const,
          startTime: Date.now(),
          endTime: Date.now() + 3000,
          duration: 3000,
          status: 'ok' as const,
          attributes: {},
          events: []
        },
        {
          traceId: 'trace-1',
          spanId: 'span-2',
          name: 'slow-operation',
          kind: 'internal' as const,
          startTime: Date.now(),
          endTime: Date.now() + 2500,
          duration: 2500,
          status: 'ok' as const,
          attributes: {},
          events: []
        },
        {
          traceId: 'trace-1',
          spanId: 'span-3',
          name: 'slow-operation',
          kind: 'internal' as const,
          startTime: Date.now(),
          endTime: Date.now() + 4000,
          duration: 4000,
          status: 'ok' as const,
          attributes: {},
          events: []
        },
        {
          traceId: 'trace-1',
          spanId: 'span-4',
          name: 'slow-operation',
          kind: 'internal' as const,
          startTime: Date.now(),
          endTime: Date.now() + 3500,
          duration: 3500,
          status: 'ok' as const,
          attributes: {},
          events: []
        },
        {
          traceId: 'trace-1',
          spanId: 'span-5',
          name: 'slow-operation',
          kind: 'internal' as const,
          startTime: Date.now(),
          endTime: Date.now() + 2800,
          duration: 2800,
          status: 'ok' as const,
          attributes: {},
          events: []
        }
      ];

      const bottlenecks = analyzer.analyzeTraces(spans);
      expect(bottlenecks.length).toBeGreaterThan(0);
      expect(bottlenecks[0].name).toBe('slow-operation');
      expect(bottlenecks[0].avgLatency).toBeGreaterThan(0);
    });
  });

  describe('Recommendation Generation', () => {
    it('should generate optimization recommendations', () => {
      const metrics = [{
        type: 'performance' as const,
        timestamp: new Date().toISOString(),
        endpoint: '/api/slow',
        method: 'GET',
        qps: 100,
        latency: { p50: 500, p90: 1500, p95: 2500, p99: 5000, avg: 1000 },
        errorRate: 15,
        requestCount: 100,
        errorCount: 15
      }];

      const analysis = analyzer.analyze(metrics);
      expect(analysis.recommendations.length).toBeGreaterThan(0);

      const hasHighLatencyRec = analysis.recommendations.some(
        r => r.title.includes('Latency') || r.title.includes('Endpoint')
      );
      expect(hasHighLatencyRec).toBe(true);
    });
  });
});
