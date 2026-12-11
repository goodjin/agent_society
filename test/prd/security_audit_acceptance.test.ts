import { describe, expect, test } from 'bun:test';
import {
  protectSensitiveConfig,
  serializedConfigContainsPlaintext,
} from '../../src/platform/services/security/security_contract.ts';
import { createSecurityManager } from '../../src/platform/utils/config/config_security.ts';
import {
  createAuditRecord,
  validateAuditRecord,
} from '../../src/platform/services/security/audit_contract.ts';

describe('PRD NFR-013/NFR-014 安全审计合同验收', () => {
  test('NFR-013 sensitive config is not persisted as plaintext', async () => {
    const protectedConfig = await protectSensitiveConfig(
      {
        llm: {
          apiKey: 'sk-prd-sensitive',
          baseURL: 'https://api.example.com',
        },
        auth: {
          refreshToken: 'refresh-token-sensitive',
        },
      },
      createSecurityManager({ password: 'prd-security-contract-password' })
    );

    expect(
      serializedConfigContainsPlaintext(protectedConfig, [
        'sk-prd-sensitive',
        'refresh-token-sensitive',
      ])
    ).toBe(false);
    expect(JSON.stringify(protectedConfig)).toContain('"encrypted":true');
    expect(JSON.stringify(protectedConfig)).toContain('"baseURL":"https://api.example.com"');
  });

  test('NFR-014 critical operations produce standard audit fields', () => {
    const record = createAuditRecord({
      actor: 'agent-root',
      action: 'config.update',
      target: 'config/llmservices.local.json',
      result: 'success',
      reason: 'rotate local llm key',
      metadata: {
        sensitiveFields: ['apiKey'],
      },
      time: '2026-07-03T12:00:00.000Z',
    });

    expect(validateAuditRecord(record)).toBe(true);
    expect(Object.keys(record)).toEqual([
      'actor',
      'action',
      'target',
      'time',
      'result',
      'reason',
      'metadata',
    ]);
    expect(record.actor).toBe('agent-root');
    expect(record.action).toBe('config.update');
    expect(record.target).toBe('config/llmservices.local.json');
    expect(record.result).toBe('success');
    expect(record.reason).toBe('rotate local llm key');
  });
});
