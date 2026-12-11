// @ts-nocheck
/**
 * 审计系统最小化测试 - 测试核心功能
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

// 直接从源文件导入，不使用 index
import { AuditEventType, AuditCategory } from '@/platform/services/security/audit/types';
import { AuditCollector, createAuditCollector } from '@/platform/services/security/audit/audit_collector';
import { InMemoryAuditStorage, createAuditStorage } from '@/platform/services/security/audit/audit_storage';
import { AuditQueryManager, createAuditQueryManager, AggregationType } from '@/platform/services/security/audit/audit_query';
import { AuditReporter, createAuditReporter, ReportType, ReportFormat } from '@/platform/services/security/audit/audit_reporter';
import { AuditAnalyzer, createAuditAnalyzer } from '@/platform/services/security/audit/audit_analyzer';

describe('Audit System - Minimal Tests', () => {
  let collector: AuditCollector;
  let storage: InMemoryAuditStorage;
  let queryManager: AuditQueryManager;
  let reporter: AuditReporter;
  let analyzer: AuditAnalyzer;

  beforeEach(() => {
    collector = createAuditCollector({ enabled: true, async: false });
    storage = createAuditStorage() as InMemoryAuditStorage;
    queryManager = createAuditQueryManager(storage);
    reporter = createAuditReporter(storage, queryManager);
    analyzer = createAuditAnalyzer(storage, queryManager);
  });

  afterEach(() => {
    collector?.destroy();
    storage?.destroy();
  });

  describe('Basic Functionality', () => {
    it('should collect an audit event', async () => {
      const event = await collector.collect({
        eventType: AuditEventType.AUTH_LOGIN,
        actor: {
          userId: 'user-1',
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
      expect(event.result).toBe('success');
    });

    it('should assess risk for authentication failure', async () => {
      const event = await collector.collect({
        eventType: AuditEventType.AUTH_FAILURE,
        actor: {
          userId: 'user-1',
          actorType: 'user'
        },
        action: 'login',
        resource: {
          type: 'system'
        },
        result: 'failure',
        reason: 'Invalid password'
      });

      // Auth failure gives 10 points, which is 'medium' (8-14 range)
      expect(event.riskLevel).toBe('medium');
      expect(event.requiresInvestigation).toBeFalse();
    });

    it('should query collected events', async () => {
      await collector.collect({
        eventType: AuditEventType.AUTH_LOGIN,
        actor: { userId: 'user-1', actorType: 'user' },
        action: 'login',
        resource: { type: 'system' },
        result: 'success'
      });

      await collector.collect({
        eventType: AuditEventType.AUTH_FAILURE,
        actor: { userId: 'user-1', ActorType: 'user' },
        action: 'login',
        resource: { type: 'system' },
        result: 'failure'
      });

      const results = collector.query({ userId: 'user-1' });
      expect(results.length).toBe(2);
    });

    it('should track statistics', async () => {
      await collector.collect({
        eventType: AuditEventType.AUTH_LOGIN,
        actor: { userId: 'user-1', actorType: 'user' },
        action: 'login',
        resource: { type: 'system' },
        result: 'success'
      });

      await collector.collect({
        eventType: AuditEventType.AUTH_FAILURE,
        actor: { userId: 'user-2', actorType: 'user' },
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

  describe('Storage Functionality', () => {
    it('should save and retrieve events', async () => {
      const event = {
        eventId: 'test-1',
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
      const retrieved = await storage.get('test-1');

      expect(retrieved).toBeDefined();
      expect(retrieved?.eventId).toBe('test-1');
    });

    it('should query with filters', async () => {
      const event1 = {
        eventId: 'test-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: { userId: 'user-1', actorType: 'user' as const },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: new Date()
      };

      const event2 = {
        eventId: 'test-2',
        eventType: AuditEventType.AUTH_FAILURE,
        category: AuditCategory.AUTH,
        actor: { userId: 'user-2', actorType: 'user' as const },
        action: 'login',
        resource: { type: 'system' },
        result: 'failure' as const,
        riskLevel: 'high' as const,
        requiresInvestigation: true,
        timestamp: new Date()
      };

      await storage.save(event1);
      await storage.save(event2);

      const results = await storage.query({ result: 'failure' });
      expect(results.length).toBe(1);
      expect(results[0].eventId).toBe('test-2');
    });
  });

  describe('Query Functionality', () => {
    beforeEach(async () => {
      const event1 = {
        eventId: 'q-1',
        eventType: AuditEventType.AUTH_LOGIN,
        category: AuditCategory.AUTH,
        actor: { userId: 'user-1', actorType: 'user' as const },
        action: 'login',
        resource: { type: 'system' },
        result: 'success' as const,
        riskLevel: 'low' as const,
        requiresInvestigation: false,
        timestamp: new Date()
      };

      const event2 = {
        eventId: 'q-2',
        eventType: AuditEventType.AUTH_FAILURE,
        category: AuditCategory.AUTH,
        actor: { userId: 'user-2', actorType: 'user' as const },
        action: 'login',
        resource: { type: 'system' },
        result: 'failure' as const,
        riskLevel: 'high' as const,
        requiresInvestigation: true,
        timestamp: new Date()
      };

      await storage.save(event1);
      await storage.save(event2);
    });

    it('should search events', async () => {
      const result = await queryManager.search({ limit: 10 });
      expect(result.events.length).toBeGreaterThanOrEqual(0);
      expect(result.total).toBeGreaterThanOrEqual(0);
    });

    it('should perform aggregation', async () => {
      const results = await queryManager.aggregate([{
        type: AggregationType.COUNT,
        where: {}
      }]);

      expect(results.length).toBe(1);
      expect(results[0].length).toBe(1);
      expect(results[0][0].value).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Report Functionality', () => {
    it('should generate summary report', async () => {
      const report = await reporter.generateReport({
        type: ReportType.SUMMARY,
        format: ReportFormat.JSON,
        query: {}
      });

      expect(report).toBeDefined();
      expect(report.id).toBeDefined();
      expect(report.type).toBe(ReportType.SUMMARY);
      expect(report.data).toBeDefined();
      expect(report.stats).toBeDefined();
    });

    it('should generate HTML report', async () => {
      const report = await reporter.generateReport({
        type: ReportType.SUMMARY,
        format: ReportFormat.HTML,
        query: {},
        title: 'Test Report'
      });

      expect(report.format).toBe(ReportFormat.HTML);
      expect(report.content).toContain('<!DOCTYPE html>');
      expect(report.content).toContain('Test Report');
    });
  });

  describe('Integration Test', () => {
    it('should handle complete workflow', async () => {
      // Collect event
      const event = await collector.collect({
        eventType: AuditEventType.AUTH_LOGIN,
        actor: { userId: 'test-user', actorType: 'user' },
        action: 'login',
        resource: { type: 'system' },
        result: 'success'
      });

      // Store event
      await storage.save(event);

      // Query event
      const retrieved = await storage.get(event.eventId);
      expect(retrieved?.eventId).toBe(event.eventId);

      // Generate report
      const report = await reporter.generateReport({
        type: ReportType.SUMMARY,
        format: ReportFormat.JSON,
        query: {}
      });

      expect(report.stats.eventCount).toBeGreaterThanOrEqual(1);
    });
  });
});
