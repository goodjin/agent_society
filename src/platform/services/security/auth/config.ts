// @ts-nocheck
/**
 * 认证配置管理
 * @module security/auth/config
 */

import type { AuthConfig, JWTConfig, SessionConfig, MFAConfig, OAuthConfig, PasswordPolicyConfig } from './types.js';

/**
 * 默认 JWT 配置
 */
const DEFAULT_JWT_CONFIG: JWTConfig = {
  secret: process.env.JWT_SECRET || 'default-secret-key-change-in-production',
  algorithm: 'HS256',
  accessTokenExpiration: 3600, // 1 hour
  refreshTokenExpiration: 604800, // 7 days
  issuer: 'ai-society',
  audience: 'ai-society-api'
};

/**
 * 默认会话配置
 */
const DEFAULT_SESSION_CONFIG: SessionConfig = {
  expiration: 86400, // 24 hours
  refreshThreshold: 3600, // 1 hour before expiration
  maxConcurrentSessions: 5,
  persistent: true,
  storage: 'memory'
};

/**
 * 默认 MFA 配置
 */
const DEFAULT_MFA_CONFIG: MFAConfig = {
  enabled: false,
  totp: {
    window: 1,
    digits: 6
  },
  backupCodesCount: 10
};

/**
 * 默认 OAuth 配置
 */
const DEFAULT_OAUTH_CONFIG: OAuthConfig = {
  providers: {},
  callbackURL: '/auth/oauth/callback',
  redirectURL: '/auth/oauth/redirect'
};

/**
 * 默认密码策略配置
 */
const DEFAULT_PASSWORD_POLICY: PasswordPolicyConfig = {
  minLength: 8,
  maxLength: 128,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: false
};

/**
 * 认证配置管理器类
 */
export class AuthConfigManager {
  private config: AuthConfig;

  constructor(customConfig?: Partial<AuthConfig>) {
    this.config = {
      jwt: { ...DEFAULT_JWT_CONFIG, ...customConfig?.jwt },
      session: { ...DEFAULT_SESSION_CONFIG, ...customConfig?.session },
      mfa: { ...DEFAULT_MFA_CONFIG, ...customConfig?.mfa },
      oauth: { ...DEFAULT_OAUTH_CONFIG, ...customConfig?.oauth },
      passwordPolicy: { ...DEFAULT_PASSWORD_POLICY, ...customConfig?.passwordPolicy }
    };
  }

  /**
   * 获取完整配置
   */
  getConfig(): AuthConfig {
    return { ...this.config };
  }

  /**
   * 获取 JWT 配置
   */
  getJWTConfig(): JWTConfig {
    return { ...this.config.jwt };
  }

  /**
   * 获取会话配置
   */
  getSessionConfig(): SessionConfig {
    return { ...this.config.session };
  }

  /**
   * 获取 MFA 配置
   */
  getMFAConfig(): MFAConfig {
    return { ...this.config.mfa };
  }

  /**
   * 获取 OAuth 配置
   */
  getOAuthConfig(): OAuthConfig {
    return { ...this.config.oauth };
  }

  /**
   * 获取密码策略配置
   */
  getPasswordPolicy(): PasswordPolicyConfig {
    return { ...this.config.passwordPolicy };
  }

  /**
   * 更新配置
   */
  updateConfig(updates: Partial<AuthConfig>): void {
    this.config = {
      jwt: { ...this.config.jwt, ...updates.jwt },
      session: { ...this.config.session, ...updates.session },
      mfa: { ...this.config.mfa, ...updates.mfa },
      oauth: { ...this.config.oauth, ...updates.oauth },
      passwordPolicy: { ...this.config.passwordPolicy, ...updates.passwordPolicy }
    };
  }

  /**
   * 添加 OAuth 提供商
   */
  addOAuthProvider(name: string, config: OAuthConfig['providers'][string]): void {
    this.config.oauth.providers[name] = config;
  }

  /**
   * 移除 OAuth 提供商
   */
  removeOAuthProvider(name: string): void {
    delete this.config.oauth.providers[name];
  }

  /**
   * 验证配置
   */
  validateConfig(): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    // 验证 JWT 配置
    if (!this.config.jwt.secret || this.config.jwt.secret.length < 32) {
      errors.push('JWT secret must be at least 32 characters long');
    }

    if (this.config.jwt.accessTokenExpiration <= 0) {
      errors.push('JWT access token expiration must be positive');
    }

    if (this.config.jwt.refreshTokenExpiration <= this.config.jwt.accessTokenExpiration) {
      errors.push('JWT refresh token expiration must be greater than access token expiration');
    }

    // 验证会话配置
    if (this.config.session.expiration <= 0) {
      errors.push('Session expiration must be positive');
    }

    if (this.config.session.maxConcurrentSessions <= 0) {
      errors.push('Max concurrent sessions must be positive');
    }

    // 验证密码策略
    if (this.config.passwordPolicy.minLength < 8) {
      errors.push('Password minimum length must be at least 8');
    }

    if (this.config.passwordPolicy.maxLength < this.config.passwordPolicy.minLength) {
      errors.push('Password maximum length must be greater than minimum length');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

/**
 * 创建默认认证配置管理器
 */
export function createAuthConfigManager(customConfig?: Partial<AuthConfig>): AuthConfigManager {
  const manager = new AuthConfigManager(customConfig);
  const validation = manager.validateConfig();

  if (!validation.valid) {
    throw new Error(`Invalid auth configuration: ${validation.errors.join(', ')}`);
  }

  return manager;
}
