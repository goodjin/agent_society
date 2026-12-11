import { ConfigSecurityManager, SENSITIVE_PATTERNS } from '../../utils/config/config_security.js';

export const SENSITIVE_CONFIG_FIELDS = [
  'apiKey',
  'api_key',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'clientSecret',
  'password',
  'privateKey',
] as const;

export interface ProtectedConfigField {
  encrypted: true;
  algorithm: string;
  salt: string;
  iv: string;
  authTag: string;
  data: string;
}

export function isProtectedConfigField(value: unknown): value is ProtectedConfigField {
  return Boolean(
    value &&
    typeof value === 'object' &&
    (value as ProtectedConfigField).encrypted === true &&
    typeof (value as ProtectedConfigField).algorithm === 'string' &&
    typeof (value as ProtectedConfigField).data === 'string'
  );
}

export function isSensitiveConfigKey(key: string): boolean {
  return (
    SENSITIVE_CONFIG_FIELDS.includes(key as (typeof SENSITIVE_CONFIG_FIELDS)[number]) ||
    SENSITIVE_PATTERNS.some((pattern) => pattern.test(key))
  );
}

export async function protectSensitiveConfig(
  config: Record<string, unknown>,
  securityManager: ConfigSecurityManager
): Promise<Record<string, unknown>> {
  if (!securityManager) {
    throw new Error('security_manager_required');
  }

  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(config)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      !isProtectedConfigField(value)
    ) {
      result[key] = await protectSensitiveConfig(value as Record<string, unknown>, securityManager);
    } else if (securityManager.isSensitiveField(key) && value !== undefined && value !== null) {
      const encrypted = await securityManager.encrypt(String(value));
      result[key] = {
        encrypted: true,
        ...encrypted,
      };
    } else {
      result[key] = value;
    }
  }

  return result;
}

export function serializedConfigContainsPlaintext(
  config: Record<string, unknown>,
  sensitiveValues: string[]
): boolean {
  const serialized = JSON.stringify(config);
  return sensitiveValues.some((value) => value.length > 0 && serialized.includes(value));
}
