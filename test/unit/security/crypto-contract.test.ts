import { describe, expect, test } from 'bun:test';
import {
  isProtectedConfigField,
  isSensitiveConfigKey,
  protectSensitiveConfig,
  serializedConfigContainsPlaintext,
} from '../../../src/platform/services/security/security_contract.ts';
import { createSecurityManager } from '../../../src/platform/utils/config/config_security.ts';

describe('Security contract - sensitive config protection', () => {
  test('classifies sensitive configuration fields', () => {
    expect(isSensitiveConfigKey('apiKey')).toBe(true);
    expect(isSensitiveConfigKey('clientSecret')).toBe(true);
    expect(isSensitiveConfigKey('runtimeDir')).toBe(false);
  });

  test('encrypts sensitive config values before persistence', async () => {
    const protectedConfig = await protectSensitiveConfig(
      {
        llm: {
          apiKey: 'sk-sensitive-value',
          model: 'safe-model',
        },
        oauth: {
          clientSecret: 'client-secret-value',
        },
      },
      createSecurityManager({ password: 'unit-test-password' })
    );

    const llm = protectedConfig.llm as Record<string, unknown>;
    const oauth = protectedConfig.oauth as Record<string, unknown>;

    expect(isProtectedConfigField(llm.apiKey)).toBe(true);
    expect(isProtectedConfigField(oauth.clientSecret)).toBe(true);
    expect(llm.model).toBe('safe-model');
    expect(
      serializedConfigContainsPlaintext(protectedConfig, [
        'sk-sensitive-value',
        'client-secret-value',
      ])
    ).toBe(false);
  });
});
