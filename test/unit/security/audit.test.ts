// @ts-nocheck
/**
 * 审计日志系统单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  AuditCollector,
  createAuditCollector,
  InMemoryAuditStorage,
  createAuditStorage,
  AuditQueryManager,
  createAuditQueryManager,
  AuditReporter,
  createAuditReporter,
  AuditAnalyzer,
  createAuditAnalyzer,
  AuditEventType,
  AuditCategory,
  ReportType,
  ReportFormat,
  AggregationType,
  createDefaultEnrichers
} from '@/platform/services/security/audit';

describe('Audit System', () => {
  describe('AuditCollector', () => {
    let collector: AuditCollector;

    beforeEach(() => {
      collector = createAuditCollector({
        enabled: true,
        async: false,
        enableEnrichment: true,
        enableNormalization: true,
        enableRiskScoring: true
      });
    });

    afterEach(() => {
      collector.destroy();
    });

    describe('collect', () => {
      it('should collect a basic audit event', async () => {
        const event = await collector.collect({
          eventType: AuditEventType.AUTH_LOGIN,
          actor: {
            userId: 'user-123',
            actorType: 'user',
            ipAddress: '192.168.1.1'
          },
          action: 'login',
          resource: {
            type: 'system',
            id: 'system-1'
          },
          result: 'success'
        });

        expect(event).toBeDefined();
        expect(event.eventId).toBeDefined();
        expect(event.eventType).toBe(AuditEventType.AUTH_LOGIN);
        expect(event.category).toBe(AuditCategory.AUTH);
        expect(event.actor.userId).toBe('user-123');
        expect(event.result).toBe('success');
      });

      it('should assess risk for failed authentication', async () => {
        const event = await collector.collect({
          eventType: AuditEventType.AUTH_FAILURE,
          actor: {
            userId: 'user-123',
            actorType: 'user',
            ipAddress: '192.168.1.1'
          },
          action: 'login',
          resource: {
            type: 'system',
            id: 'system-1'
          },
          result: 'failure',
          reason: 'Invalid credentials'
        });

        expect(event.riskLevel).toBe('high');
        expect(event.requiresInvestigation).toBeTrue();
      });

      it('should assess risk for sensitive resource access', async () => {
        const event = await collector.collect({
          eventType: AuditEventType.RBAC_ROLE_CREATE,
          actor: {
            userId: 'admin-123',
            actorType: 'user',
            ipAddress: '192.168.1.1'
          },
          action: 'create_role',
          resource: {
            type: 'role',
            id: 'role-admin'
          },
          result: 'success'
        });

        expect(event.riskLevel).toBe('medium');
      });

      it('should update statistics', async () => {
        await collector.collect({
          eventType: AuditEventType.AUTH_LOGIN,
          actor: { userId: 'user-1', actorType: 'user' },
          action: 'login',
          resource: { type: 'system' },
          result: 'success'
        });

        await collector.collect({
          eventType: AuditEventType.AUTH_FAILURE,
          actor: { userId: 'user-1', actorType: 'user' },
          action: 'login',
          resource: { type: 'system' },
          result: 'failure'
        });

        const stats = collector.getStatistics();
        expect(stats.totalEvents).toBe(2);
        expect(stats.successEvents).toBe(1);
        expect(stats.failureEvents).toBe(1);
      });
    });

    describe('query', () => {
      beforeEach(async () => {
        // 添加一些测试事件
        await collector.collect({
          eventType: AuditEventType.AUTH_LOGIN,
          actor: { userId: 'user-1', actorType: 'user' },
          action: 'login',
          resource: { type: 'system' },
          result: 'success'
        });

        await collector.collect({
          eventType: AuditEventType.AUTH_FAILURE,
          actor: { userId: 'user-1', actorType: 'user' },
          action: 'login',
          resource: { type: 'system' },
          result: 'failure'
        });

        await collector.collect({
          eventType: AuditEventType.RBAC_PERMISSION_CHECK,
          actor: { userId: 'user-2', actorType: 'user' },
          action: 'check_permission',
          resource: { type: 'document', id: 'doc-1' },
          result: 'success'
        });
      });

      it('should query events by user ID', () => {
        const results = collector.query({
          userId: 'user-1'
        });

        expect(results.length).toBe(2);
        expect(results.every(e => e.actor.userId === 'user-1')).toBeTrue();
      });

      it('should query events by result', () => {
        const results = collector.query({
          result: 'failure'
        });

        expect(results.length).toBe(1);
        expect(results[0].result).toBe('failure');
      });

      it('should query events by category', () => {
        const results = collector.query({
          category: AuditCategory.AUTH
        });

        expect(results.length).toBe(2);
        expect(results.every(e => e.category === AuditCategory.AUTH)).toBeTrue();
      });

      it('should apply pagination', () => {
        const results = collector.query({
          limit: 2,
          offset: 0
        });

        expect(results.length).toBe(2);
      });

      it('should sort results', () => {
        const results = collector.query({
          sortBy: 'timestamp',
          sortOrder: 'desc'
        });

        expect(results[0].timestamp.getTime()).toBeGreaterThanOrEqual(
          results[1].timestamp.getTime()
        );
      });
    });
  });

  describe('InMemoryAuditStorage', () => {
    let storage: InMemoryAuditStorage;

    beforeEach(() => {
      storage = createAuditStorage({
        maxEvents: 1000,
        retentionDays: 90,
        enableIndexing: true
      }) as InMemoryAuditStorage;
    });

    afterEach(() => {
      storage.destroy();
    });

    it('should save and retrieve events', async () => {
      const event = {
        eventId: 'event-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: {
          userId: 'user-1',
          actorType: 'user' as const
        },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: new Date()
      };

      await storage.save(event);
      const retrieved = await storage.get('event-1');

      expect(retrieved).toBeDefined();
      expect(retrieved?.eventId).toBe('event-1');
    });

    it('should query events with filters', async () => {
      const event1 = {
        eventId: 'event-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: {
          userId: 'user-1',
          actorType: 'user' as const
        },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: new Date()
      };

      const event2 = {
        eventId: 'event-2',
        eventType: AuditEventType.AUTH_FAILURE,
        category: AuditCategory.AUTH,
        actor: {
          userId: 'user-2',
          actorType: 'user' as const
        },
        action: 'login',
        resource: { type: 'system' },
        result: 'failure' as const,
        riskLevel: 'high' as const,
        requiresInvestigation: true,
        timestamp: new Date()
      };

      await storage.saveBatch([event1, event2]);

      const results = await storage.query({
        result: 'failure'
      });

      expect(results.length).toBe(1);
      expect(results[0].eventId).toBe('event-2');
    });

    it('should delete old events', async () => {
      const oldDate = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000);

      const event = {
        eventId: 'event-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: {
          userId: 'user-1',
          actorType: 'user' as const
        },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: oldDate
      };

      await storage.save(event);
      const deleted = await storage.deleteOld(new Date());

      expect(deleted).toBe(1);
    });

    it('should provide storage statistics', async () => {
      const event = {
        eventId: 'event-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: {
          userId: 'user-1',
          actorType: 'user' as const
        },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: new Date()
      };

      await storage.save(event);
      const stats = await storage.getStats();

      expect(stats.totalEvents).toBe(1);
      expect(stats.storageSize).toBeGreaterThan(0);
    });
  });

  describe('AuditQueryManager', () => {
    let storage: InMemoryAuditStorage;
    let queryManager: AuditQueryManager;

    beforeEach(async () => {
      storage = createAuditStorage() as InMemoryAuditStorage;
      queryManager = createAuditQueryManager(storage);

      // 添加测试数据
      const now = new Date();
      for (let i = 0; i < 10; i++) {
        const event = {
          eventId: `event-${i}`,
          eventType: i % 2 === 0 ? AuditEventType.AUTH_LOGIN : AuditEventType.AUTH_FAILURE,
          category: AuditCategory.AUTH,
          actor: {
            userId: `user-${i % 3}`,
            actorType: 'user' as const
          },
          action: 'login',
          resource: { type: 'system' },
          result: i % 2 === 0 ? ('success' as const) : ('failure' as const),
          riskLevel: i % 2 === 0 ? ('low' as const) : ('high' as const),
          requiresInvestigation: i % 2 !== 0,
          timestamp: new Date(now.getTime() - i * 60 * 1000)
        };
        await storage.save(event);
      }
    });

    afterEach(() => {
      storage.destroy();
    });

    it('should search events with metadata', async () => {
      const result = await queryManager.search({
        userId: 'user-0'
      });

      expect(result.events.length).toBeGreaterThan(0);
      expect(result.total).toBeGreaterThan(0);
      expect(result.hasMore).toBeDefined();
    });

    it('should perform aggregation queries', async () => {
      const results = await queryManager.aggregate([
        {
          type: AggregationType.COUNT,
          where: { result: 'success' }
        },
        {
          type: AggregationType.COUNT,
          where: { result: 'failure' }
        }
      ]);

      expect(results).toHaveLength(2);
      expect(results[0]).toHaveLength(1);
      expect(results[0][0].value).toBeGreaterThanOrEqual(0);
    });

    it('should perform time series analysis', async () => {
      const results = await queryManager.timeSeriesAnalysis(
        {
          startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
          endTime: new Date()
        },
        'day'
      );

      expect(Array.isArray(results)).toBeTrue();
    });

    it('should perform top N analysis', async () => {
      const results = await queryManager.topN(
        {
          startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
          endTime: new Date()
        },
        'actor',
        5
      );

      expect(Array.isArray(results)).toBeTrue();
      expect(results.length).toBeLessThanOrEqual(5);
    });

    it('should perform trend analysis', async () => {
      const currentRange = {
        startTime: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        endTime: new Date()
      };

      const previousRange = {
        startTime: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000),
        endTime: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      };

      const results = await queryManager.trendAnalysis(
        {
          startTime: currentRange.startTime,
          endTime: currentRange.endTime
        },
        previousRange
      );

      expect(results).toBeDefined();
      expect(results.current).toBeDefined();
      expect(results.previous).toBeDefined();
      expect(results.change).toBeDefined();
    });
  });

  describe('AuditReporter', () => {
    let storage: InMemoryAuditStorage;
    let queryManager: AuditQueryManager;
    let reporter: AuditReporter;

    beforeEach(async () => {
      storage = createAuditStorage() as InMemoryAuditStorage;
      queryManager = createAuditQueryManager(storage);
      reporter = createAuditReporter(storage, queryManager);

      // 添加测试数据
      const now = new Date();
      for (let i = 0; i < 20; i++) {
        const event = {
          eventId: `event-${i}`,
          eventType: i % 2 === 0 ? AuditEventType.AUTH_LOGIN : AuditEventType.RBAC_PERMISSION_CHECK,
          category: i % 2 === 0 ? AuditCategory.AUTH : AuditCategory.RBAC,
          actor: {
            userId: `user-${i % 5}`,
            actorType: 'user' as const
          },
          action: i % 2 === 0 ? 'login' : 'check_permission',
          resource: { type: i % 2 === 0 ? 'system' : 'document' },
          result: i % 3 === 0 ? ('failure' as const) : ('success' as const),
          riskLevel: i % 3 === 0 ? ('high' as const) : ('low' as const),
          requiresInvestigation: i % 3 === 0,
          timestamp: new Date(now.getTime() - i * 60 * 1000)
        };
        await storage.save(event);
      }
    });

    afterEach(() => {
      storage.destroy();
    });

    it('should generate summary report', async () => {
      const report = await reporter.generateReport({
        type: ReportType.SUMMARY,
        format: ReportFormat.JSON,
        query: {
          startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
          endTime: new Date()
        }
      });

      expect(report).toBeDefined();
      expect(report.id).toBeDefined();
      expect(report.type).toBe(ReportType.SUMMARY);
      expect(report.format).toBe(ReportFormat.JSON);
      expect(report.content).toBeDefined();
      expect(report.data).toBeDefined();
      expect(report.stats).toBeDefined();
    });

    it('should generate compliance report', async () => {
      const report = await reporter.generateReport({
        type: ReportType.COMPLIANCE,
        format: ReportFormat.JSON,
        query: {
          startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
          endTime: new Date()
        }
      });

      expect(report.type).toBe(ReportType.COMPLIANCE);
      expect(report.data.compliance).toBeDefined();
    });

    it('should generate security report', async () => {
      const report = await reporter.generateReport({
        type: ReportType.SECURITY,
        format: ReportFormat.JSON,
        query: {
          startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
          endTime: new Date()
        }
      });

      expect(report.type).toBe(ReportType.SECURITY);
      expect(report.data.security).toBeDefined();
    });

    it('should generate report in HTML format', async () => {
      const report = await reporter.generateReport({
        type: ReportType.SUMMARY,
        format: ReportFormat.HTML,
        query: {
          startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
          endTime: new Date()
        },
        title: 'Test Audit Report'
      });

      expect(report.format).toBe(ReportFormat.HTML);
      expect(report.content).toContain('<!DOCTYPE html>');
      expect(report.content).toContain('Test Audit Report');
    });

    it('should manage alert rules', () => {
      const rule = {
        id: 'rule-1',
        name: 'High Failure Rate',
        description: 'Alert when failure rate exceeds threshold',
        condition: {
          type: 'threshold' as const,
          config: { threshold: 10 }
        },
        severity: 'warning' as const,
        enabled: true
      };

      reporter.addAlertRule(rule);
      const rules = reporter.getAlertRules();

      expect(rules).toHaveLength(1);
      expect(rules[0].id).toBe('rule-1');
    });
  });

  describe('AuditAnalyzer', () => {
    let storage: InMemoryAuditStorage;
    let queryManager: AuditQueryManager;
    let analyzer: AuditAnalyzer;

    beforeEach(async () => {
      storage = createAuditStorage() as InMemoryAuditStorage;
      queryManager = createAuditQueryManager(storage);
      analyzer = createAuditAnalyzer(storage, queryManager);

      // 添加测试数据
      const now = new Date();
      for (let i = 0; i < 50; i++) {
        const isFailure = i % 5 === 0;
        const event = {
          eventId: `event-${i}`,
          eventType: i % 2 === 0 ? AuditEventType.AUTH_LOGIN : AuditEventType.RBAC_PERMISSION_CHECK,
          category: i % 2 === 0 ? AuditCategory.AUTH : AuditCategory.RBAC,
          actor: {
            userId: `user-${i % 10}`,
            actorType: 'user' as const
          },
          action: i % 2 === 0 ? 'login' : 'check_permission',
          resource: { type: i % 2 === 0 ? 'system' : 'document' },
          result: isFailure ? ('failure' as const) : ('success' as const),
          riskLevel: isFailure ? ('high' as const) : ('low' as const),
          requiresInvestigation: isFailure,
          timestamp: new Date(now.getTime() - i * 60 * 1000)
        };
        await storage.save(event);
      }
    });

    afterEach(() => {
      storage.destroy();
    });

    it('should detect anomalies', async () => {
      const anomalies = await analyzer.detectAnomalies({
        startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
        endTime: new Date()
      });

      expect(Array.isArray(anomalies)).toBeTrue();
    });

    it('should analyze user behavior', async () => {
      const analysis = await analyzer.analyzeBehavior(
        'user-0',
        'user',
        {
          start: new Date(Date.now() - 24 * 60 * 60 * 1000),
          end: new Date()
        }
      );

      expect(analysis).toBeDefined();
      expect(analysis.subjectId).toBe('user-0');
      expect(analysis.behaviorScore).toBeGreaterThanOrEqual(0);
      expect(analysis.behaviorScore).toBeLessThanOrEqual(100);
      expect(analysis.riskAssessment).toBeDefined();
    });

    it('should assess risk', async () => {
      const assessment = await analyzer.assessRisk({
        startTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
        endTime: new Date()
      });

      expect(assessment).toBeDefined();
      expect(assessment.id).toBeDefined();
      expect(assessment.overallRiskLevel).toBeDefined();
      expect(assessment.riskScore).toBeGreaterThanOrEqual(0);
      expect(assessment.riskFactors).toBeDefined();
    });

    it('should predict trends', async () => {
      const prediction = await analyzer.predict(
        {
          startTime: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
          endTime: new Date()
        },
        'trend'
      );

      expect(prediction).toBeDefined();
      expect(prediction.id).toBeDefined();
      expect(prediction.type).toBe('trend');
      expect(prediction.prediction).toBeDefined();
      expect(prediction.confidence).toBeGreaterThanOrEqual(0);
      expect(prediction.confidence).toBeLessThanOrEqual(1);
    });
  });

  describe('Event Enrichers', () => {
    it('should create default enrichers', () => {
      const enrichers = createDefaultEnrichers();

      expect(enrichers.length).toBeGreaterThan(0);
      expect(enrichers.every(e => e.name !== undefined)).toBeTrue();
    });
  });

  describe('Integration Tests', () => {
    it('should handle end-to-end audit workflow', async () => {
      // 创建组件
      const storage = createAuditStorage();
      const queryManager = createAuditQueryManager(storage);
      const reporter = createAuditReporter(storage, queryManager);
      const analyzer = createAuditAnalyzer(storage, queryManager);

      // 收集事件
      const event = {
        eventId: 'integration-test-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: {
          userId: 'test-user',
          actorType: 'user' as const,
          ipAddress: '192.168.1.100'
        },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: new Date()
      };

      await storage.save(event);

      // 查询事件
      const retrieved = await storage.get('integration-test-1');
      expect(retrieved).toBeDefined();

      // 生成报告
      const report = await reporter.generateReport({
        type: ReportType.SUMMARY,
        format: ReportFormat.JSON,
        query: {}
      });
      expect(report.stats.eventCount).toBe(1);

      // 清理
      storage.destroy();
    });
  });
});
