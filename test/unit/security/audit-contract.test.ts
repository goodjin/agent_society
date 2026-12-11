import { describe, expect, test } from 'bun:test';
import {
  createAuditRecord,
  InMemoryStandardAuditLog,
  validateAuditRecord,
} from '../../../src/platform/services/security/audit_contract.ts';

describe('Security contract - standard audit record', () => {
  test('creates records with actor action target time result and reason', () => {
    const record = createAuditRecord({
      actor: 'agent-1',
      action: 'config.update',
      target: 'config/llmservices.local.json',
      result: 'success',
      reason: 'rotate key',
      time: '2026-07-03T12:00:00.000Z',
    });

    expect(record.actor).toBe('agent-1');
    expect(record.action).toBe('config.update');
    expect(record.target).toBe('config/llmservices.local.json');
    expect(record.time).toBe('2026-07-03T12:00:00.000Z');
    expect(record.result).toBe('success');
    expect(record.reason).toBe('rotate key');
    expect(validateAuditRecord(record)).toBe(true);
  });

  test('rejects missing required audit fields', () => {
    expect(() =>
      createAuditRecord({
        actor: '',
        action: 'config.update',
        target: 'config/app.local.json',
        result: 'failure',
      })
    ).toThrow('audit_record_missing_required_field');
  });

  test('stores queryable audit records in memory', () => {
    const log = new InMemoryStandardAuditLog();

    log.record({
      actor: 'root',
      action: 'artifact.read',
      target: 'artifact-1',
      result: 'denied',
      reason: 'missing permission',
    });

    const [record] = log.list();
    expect(validateAuditRecord(record)).toBe(true);
    expect(record.result).toBe('denied');
    expect(record.reason).toBe('missing permission');
  });
});
