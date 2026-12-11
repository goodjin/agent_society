// @ts-nocheck
/**
 * 审计日志简化测试
 */

import { describe, it, expect } from 'bun:test';

// 测试导入是否工作
describe('Audit Module Imports', () => {
  it('should import types', async () => {
    const types = await import('@/platform/services/security/audit/types');
    expect(types).toBeDefined();
    expect(types.AuditEventType).toBeDefined();
  });

  it('should import collector', async () => {
    const collector = await import('@/platform/services/security/audit/audit_collector');
    expect(collector).toBeDefined();
    expect(collector.AuditCollector).toBeDefined();
  });

  it('should import storage', async () => {
    const storage = await import('@/platform/services/security/audit/audit_storage');
    expect(storage).toBeDefined();
    expect(storage.InMemoryAuditStorage).toBeDefined();
    expect(storage.AuditStorageConfig).toBeDefined();
  });

  it('should import query manager', async () => {
    const query = await import('@/platform/services/security/audit/audit_query');
    expect(query).toBeDefined();
    expect(query.AuditQueryManager).toBeDefined();
  });

  it('should import all from index', async () => {
    const audit = await import('@/platform/services/security/audit');
    expect(audit).toBeDefined();
    expect(audit.AuditCollector).toBeDefined();
    expect(audit.AuditStorageConfig).toBeDefined();
    expect(audit.AuditQueryManager).toBeDefined();
  });
});
