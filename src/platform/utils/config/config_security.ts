/**
 * Configuration Security
 *
 * This module provides security features for configuration management including
 * encryption, sensitive data protection, access control, and audit logging.
 *
 * @module config_security
 */

import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'crypto';
import { readFile, writeFile } from 'node:fs/promises';

/**
 * Encryption algorithm
 */
const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32;
const IV_LENGTH = 16;
const SALT_LENGTH = 32;
const AUTH_TAG_LENGTH = 16;

/**
 * Encrypted data structure
 */
export interface EncryptedData {
  /** Encryption algorithm used */
  algorithm: string;
  /** Salt for key derivation */
  salt: string;
  /** Initialization vector */
  iv: string;
  /** Authentication tag */
  authTag: string;
  /** Encrypted data (base64) */
  data: string;
}

/**
 * Sensitive field patterns
 */
export const SENSITIVE_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /apikey/i,
  /api_key/i,
  /private[_\s]?key/i,
  /credential/i,
  /auth/i,
  /session/i,
  /cookie/i
];

/**
 * Configuration for security settings
 */
export interface SecurityConfig {
  /** Encryption key (derived from password if not provided) */
  encryptionKey?: Buffer;
  /** Password for key derivation */
  password?: string;
  /** Fields that should be encrypted */
  encryptedFields?: string[];
  /** Whether to enable audit logging */
  enableAudit?: boolean;
  /** Access control rules */
  accessRules?: AccessRule[];
}

/**
 * Access control rule
 */
export interface AccessRule {
  /** Rule identifier */
  id: string;
  /** Pattern for keys this rule applies to */
  keyPattern: RegExp;
  /** Allowed operations */
  operations: AccessOperation[];
  /** Roles or users that can access */
  allowedRoles?: string[];
  /** Denied roles or users */
  deniedRoles?: string[];
}

/**
 * Access operation types
 */
export enum AccessOperation {
  READ = 'read',
  WRITE = 'write',
  DELETE = 'delete'
}

/**
 * Audit log entry
 */
export interface AuditLogEntry {
  /** Timestamp */
  timestamp: Date;
  /** Operation performed */
  operation: AccessOperation;
  /** User/role performing the operation */
  principal: string;
  /** Configuration key accessed */
  key: string;
  /** Old value (for write/delete operations) */
  oldValue?: any;
  /** New value (for write operations) */
  newValue?: any;
  /** Whether the operation was allowed */
  allowed: boolean;
  /** Reason if denied */
  reason?: string;
  /** IP address or source */
  source?: string;
}

/**
 * Configuration security manager
 */
export class ConfigSecurityManager {
  private encryptionKey?: Buffer;
  private password?: string;
  private encryptedFields: Set<string> = new Set();
  private auditLog: AuditLogEntry[] = [];
  private accessRules: Map<string, AccessRule> = new Map();
  private enableAudit: boolean = false;

  constructor(config: SecurityConfig = {}) {
    this.encryptionKey = config.encryptionKey;
    this.password = config.password;
    this.enableAudit = config.enableAudit ?? false;

    if (config.encryptedFields) {
      config.encryptedFields.forEach(field => this.encryptedFields.add(field));
    }

    if (config.accessRules) {
      config.accessRules.forEach(rule => {
        this.accessRules.set(rule.id, rule);
      });
    }
  }

  /**
   * Encrypt a sensitive value
   */
  async encrypt(value: string): Promise<EncryptedData> {
    const iv = randomBytes(IV_LENGTH);
    const salt = randomBytes(SALT_LENGTH);

    // Derive key from password with salt
    const key = await this.deriveKey(salt);

    const cipher = createCipheriv(ENCRYPTION_ALGORITHM, key, iv);

    let encrypted = cipher.update(value, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag();

    return {
      algorithm: ENCRYPTION_ALGORITHM,
      salt: salt.toString('hex'),
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      data: encrypted
    };
  }

  /**
   * Decrypt an encrypted value
   */
  async decrypt(encryptedData: EncryptedData): Promise<string> {
    const salt = Buffer.from(encryptedData.salt, 'hex');
    const iv = Buffer.from(encryptedData.iv, 'hex');
    const authTag = Buffer.from(encryptedData.authTag, 'hex');

    // Derive key from password with the same salt
    const key = await this.deriveKey(salt);

    const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedData.data, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }

  /**
   * Derive encryption key from password and salt
   */
  private async deriveKey(salt: Buffer): Promise<Buffer> {
    if (this.encryptionKey) {
      return this.encryptionKey;
    }

    if (!this.password) {
      throw new Error('No encryption key or password provided');
    }

    return new Promise((resolve, reject) => {
      scrypt(this.password!, salt, KEY_LENGTH, (err, derivedKey) => {
        if (err) {
          reject(err);
        } else {
          resolve(derivedKey);
        }
      });
    });
  }

  /**
   * Check if a field should be encrypted
   */
  isSensitiveField(key: string): boolean {
    // Check explicit list
    if (this.encryptedFields.has(key)) {
      return true;
    }

    // Check patterns
    for (const pattern of SENSITIVE_PATTERNS) {
      if (pattern.test(key)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Mask a sensitive value for display
   */
  maskValue(value: any): string {
    if (typeof value !== 'string') {
      return '****';
    }

    if (value.length <= 8) {
      return '****';
    }

    return value.slice(0, 4) + '****' + value.slice(-4);
  }

  /**
   * Sanitize configuration for display (mask sensitive fields)
   */
  sanitizeConfig(config: Record<string, any>): Record<string, any> {
    const result: Record<string, any> = {};

    for (const [key, value] of Object.entries(config)) {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        // Recursively sanitize nested objects
        result[key] = this.sanitizeConfig(value);
      } else if (this.isSensitiveField(key)) {
        // Mask sensitive fields
        result[key] = this.maskValue(value);
      } else {
        result[key] = value;
      }
    }

    return result;
  }

  /**
   * Add an access control rule
   */
  addAccessRule(rule: AccessRule): void {
    this.accessRules.set(rule.id, rule);
  }

  /**
   * Remove an access control rule
   */
  removeAccessRule(ruleId: string): boolean {
    return this.accessRules.delete(ruleId);
  }

  /**
   * Check if an operation is allowed
   */
  checkAccess(
    key: string,
    operation: AccessOperation,
    principal: string
  ): { allowed: boolean; reason?: string } {
    let allowed = true;
    let reason: string | undefined;

    for (const rule of Array.from(this.accessRules.values())) {
      if (rule.keyPattern.test(key)) {
        // Check if operation is allowed
        if (!rule.operations.includes(operation)) {
          allowed = false;
          reason = `Operation "${operation}" not allowed for key "${key}"`;
          break;
        }

        // Check denied roles
        if (rule.deniedRoles && rule.deniedRoles.some(r => principal.includes(r))) {
          allowed = false;
          reason = `Principal "${principal}" is denied access to key "${key}"`;
          break;
        }

        // Check allowed roles (if specified)
        if (rule.allowedRoles && rule.allowedRoles.length > 0) {
          if (!rule.allowedRoles.some(r => principal.includes(r))) {
            allowed = false;
            reason = `Principal "${principal}" is not in allowed roles for key "${key}"`;
            break;
          }
        }
      }
    }

    return { allowed, reason };
  }

  /**
   * Log an audit entry
   */
  logAudit(entry: Omit<AuditLogEntry, 'timestamp'>): void {
    if (!this.enableAudit) {
      return;
    }

    const auditEntry: AuditLogEntry = {
      timestamp: new Date(),
      ...entry
    };

    this.auditLog.push(auditEntry);

    // Trim log if it gets too large
    if (this.auditLog.length > 10000) {
      this.auditLog = this.auditLog.slice(-5000);
    }
  }

  /**
   * Get audit log entries
   */
  getAuditLog(filter?: {
    operation?: AccessOperation;
    principal?: string;
    key?: string;
    startDate?: Date;
    endDate?: Date;
  }): AuditLogEntry[] {
    let entries = [...this.auditLog];

    if (filter) {
      if (filter.operation) {
        entries = entries.filter(e => e.operation === filter.operation);
      }
      if (filter.principal) {
        entries = entries.filter(e => e.principal === filter.principal);
      }
      if (filter.key) {
        entries = entries.filter(e => e.key === filter.key);
      }
      if (filter.startDate) {
        entries = entries.filter(e => e.timestamp >= filter.startDate!);
      }
      if (filter.endDate) {
        entries = entries.filter(e => e.timestamp <= filter.endDate!);
      }
    }

    return entries;
  }

  /**
   * Clear audit log
   */
  clearAuditLog(): void {
    this.auditLog = [];
  }

  /**
   * Export audit log to a file
   */
  async exportAuditLog(filePath: string): Promise<void> {
    const data = JSON.stringify(this.auditLog, null, 2);
    await writeFile(filePath, data, 'utf8');
  }

  /**
   * Add a field to the encrypted fields list
   */
  addEncryptedField(field: string): void {
    this.encryptedFields.add(field);
  }

  /**
   * Remove a field from the encrypted fields list
   */
  removeEncryptedField(field: string): boolean {
    return this.encryptedFields.delete(field);
  }

  /**
   * Get the encryption key (derive from password if needed)
   */
  private async getEncryptionKey(): Promise<Buffer> {
    if (this.encryptionKey) {
      return this.encryptionKey;
    }

    if (!this.password) {
      throw new Error('No encryption key or password provided');
    }

    // Derive key from password
    return new Promise((resolve, reject) => {
      const salt = randomBytes(SALT_LENGTH);
      scrypt(this.password!, salt, KEY_LENGTH, (err, derivedKey) => {
        if (err) {
          reject(err);
        } else {
          resolve(derivedKey);
        }
      });
    });
  }

  /**
   * Enable or disable audit logging
   */
  setAuditLogging(enabled: boolean): void {
    this.enableAudit = enabled;
  }

  /**
   * Check if audit logging is enabled
   */
  isAuditLoggingEnabled(): boolean {
    return this.enableAudit;
  }
}

/**
 * Create a security manager with default settings
 */
export function createSecurityManager(config?: SecurityConfig): ConfigSecurityManager {
  return new ConfigSecurityManager(config);
}

/**
 * Middleware function to sanitize configuration before logging
 */
export function createSanitizeMiddleware(securityManager: ConfigSecurityManager) {
  return (config: Record<string, any>): Record<string, any> => {
    return securityManager.sanitizeConfig(config);
  };
}

/**
 * Middleware function to check access before operations
 */
export function createAccessControlMiddleware(
  securityManager: ConfigSecurityManager,
  principal: string
) {
  return (key: string, operation: AccessOperation): void => {
    const { allowed, reason } = securityManager.checkAccess(key, operation, principal);

    if (!allowed) {
      const error = new Error(`Access denied: ${reason}`);
      securityManager.logAudit({
        operation,
        principal,
        key,
        allowed: false,
        reason
      });
      throw error;
    }

    // Log successful access
    securityManager.logAudit({
      operation,
      principal,
      key,
      allowed: true
    });
  };
}

/**
 * Default access control rules for common scenarios
 */
export const DEFAULT_ACCESS_RULES: AccessRule[] = [
  {
    id: 'protect-sensitive-data',
    keyPattern: /(password|secret|token|apikey|api_key|private_key)/i,
    operations: [AccessOperation.READ, AccessOperation.WRITE],
    allowedRoles: ['admin', 'config-admin']
  },
  {
    id: 'allow-read-all',
    keyPattern: /.*/,
    operations: [AccessOperation.READ],
    allowedRoles: []
  },
  {
    id: 'allow-write-admin',
    keyPattern: /.*/,
    operations: [AccessOperation.WRITE, AccessOperation.DELETE],
    allowedRoles: ['admin', 'config-admin']
  }
];
