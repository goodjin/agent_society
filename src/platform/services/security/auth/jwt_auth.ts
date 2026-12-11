// @ts-nocheck
/**
 * JWT 认证实现
 * @module security/auth/jwt_auth
 */

import { randomBytes, createSign, createVerify } from 'node:crypto';
import type { JWTPayload, AuthUser, AuthToken, JWTConfig } from './types.js';

/**
 * JWT 黑名单（用于撤销）
 */
class TokenBlacklist {
  private blacklist: Map<string, number> = new Map();

  /**
   * 添加 token 到黑名单
   */
  add(jti: string, expiresAt: number): void {
    this.blacklist.set(jti, expiresAt);
  }

  /**
   * 检查 token 是否在黑名单中
   */
  isRevoked(jti: string): boolean {
    const expiresAt = this.blacklist.get(jti);
    if (!expiresAt) {
      return false;
    }

    // 如果已过期，从黑名单中移除
    if (Date.now() > expiresAt) {
      this.blacklist.delete(jti);
      return false;
    }

    return true;
  }

  /**
   * 清理过期的黑名单条目
   */
  cleanup(): void {
    const now = Date.now();
    for (const [jti, expiresAt] of this.blacklist.entries()) {
      if (now > expiresAt) {
        this.blacklist.delete(jti);
      }
    }
  }

  /**
   * 清空黑名单
   */
  clear(): void {
    this.blacklist.clear();
  }
}

/**
 * JWT 认证器类
 */
export class JWTAuth {
  private config: JWTConfig;
  private blacklist: TokenBlacklist;
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(config: JWTConfig) {
    this.config = config;
    this.blacklist = new TokenBlacklist();

    // 定期清理黑名单
    this.cleanupInterval = setInterval(() => {
      this.blacklist.cleanup();
    }, 3600000); // 每小时清理一次
  }

  /**
   * 生成 JWT ID
   */
  private generateJTI(): string {
    return randomBytes(16).toString('hex');
  }

  /**
   * 创建 JWT 载荷
   */
  private createPayload(user: AuthUser, customClaims?: Record<string, any>): JWTPayload {
    const now = Math.floor(Date.now() / 1000);

    return {
      sub: user.id,
      iss: this.config.issuer,
      aud: this.config.audience,
      exp: now + this.config.accessTokenExpiration,
      iat: now,
      jti: this.generateJTI(),
      scope: user.permissions,
      roles: user.roles,
      data: {
        username: user.username,
        email: user.email,
        ...customClaims
      }
    };
  }

  /**
   * Base64URL 编码
   */
  private base64UrlEncode(data: string): string {
    return Buffer.from(data)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
  }

  /**
   * Base64URL 解码
   */
  private base64UrlDecode(data: string): string {
    let base64 = data.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    return Buffer.from(base64, 'base64').toString('utf-8');
  }

  /**
   * 签名 token
   */
  private sign(header: string, payload: string): string {
    const data = `${header}.${payload}`;

    if (this.config.algorithm.startsWith('HS')) {
      // HMAC 签名
      const crypto = require('node:crypto');
      const hmac = crypto.createHmac(
        this.config.algorithm.replace('HS', 'sha'),
        this.config.secret
      );
      hmac.update(data);
      return hmac.digest('base64url');
    } else {
      // RSA 签名
      const sign = createSign(this.config.algorithm.replace('RS', 'RSA-SHA'));
      sign.update(data);
      sign.end();
      return sign.sign(this.config.secret, 'base64');
    }
  }

  /**
   * 验证签名
   */
  private verifySignature(header: string, payload: string, signature: string): boolean {
    const data = `${header}.${payload}`;

    if (this.config.algorithm.startsWith('HS')) {
      // HMAC 验证
      const crypto = require('node:crypto');
      const hmac = crypto.createHmac(
        this.config.algorithm.replace('HS', 'sha'),
        this.config.secret
      );
      hmac.update(data);
      const expectedSignature = hmac.digest('base64url');
      return signature === expectedSignature;
    } else {
      // RSA 验证
      try {
        const verify = createVerify(this.config.algorithm.replace('RS', 'RSA-SHA'));
        verify.update(data);
        verify.end();
        return verify.verify(this.config.secret, signature, 'base64');
      } catch {
        return false;
      }
    }
  }

  /**
   * 生成 access token
   */
  generateAccessToken(user: AuthUser, customClaims?: Record<string, any>): string {
    const header = {
      alg: this.config.algorithm,
      typ: 'JWT'
    };

    const payload = this.createPayload(user, customClaims);

    const encodedHeader = this.base64UrlEncode(JSON.stringify(header));
    const encodedPayload = this.base64UrlEncode(JSON.stringify(payload));
    const signature = this.sign(encodedHeader, encodedPayload);

    return `${encodedHeader}.${encodedPayload}.${signature}`;
  }

  /**
   * 生成 refresh token
   */
  generateRefreshToken(): string {
    return randomBytes(32).toString('hex');
  }

  /**
   * 生成完整的认证令牌
   */
  generateToken(user: AuthUser, customClaims?: Record<string, any>): AuthToken {
    const accessToken = this.generateAccessToken(user, customClaims);
    const refreshToken = this.generateRefreshToken();

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.config.accessTokenExpiration,
      issuedAt: Math.floor(Date.now() / 1000)
    };
  }

  /**
   * 解析 JWT
   */
  parseJWT(token: string): JWTPayload | null {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) {
        return null;
      }

      const [encodedHeader, encodedPayload, signature] = parts;

      // 验证签名
      if (!this.verifySignature(encodedHeader, encodedPayload, signature)) {
        return null;
      }

      // 解析载荷
      const payloadStr = this.base64UrlDecode(encodedPayload);
      const payload: JWTPayload = JSON.parse(payloadStr);

      return payload;
    } catch {
      return null;
    }
  }

  /**
   * 验证 JWT
   */
  verifyJWT(token: string): {
    valid: boolean;
    payload?: JWTPayload;
    error?: string;
  } {
    try {
      const payload = this.parseJWT(token);

      if (!payload) {
        return { valid: false, error: 'Invalid token format or signature' };
      }

      // 检查过期时间
      const now = Math.floor(Date.now() / 1000);
      if (payload.exp < now) {
        return { valid: false, error: 'Token expired' };
      }

      // 检查签发者
      if (payload.iss !== this.config.issuer) {
        return { valid: false, error: 'Invalid issuer' };
      }

      // 检查受众
      if (payload.aud !== this.config.audience) {
        return { valid: false, error: 'Invalid audience' };
      }

      // 检查是否被撤销
      if (this.blacklist.isRevoked(payload.jti)) {
        return { valid: false, error: 'Token revoked' };
      }

      return { valid: true, payload };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * 刷新 token
   */
  refreshToken(refreshToken: string, user: AuthUser): {
    success: boolean;
    token?: AuthToken;
    error?: string;
  } {
    // 在实际应用中，应该验证 refresh token 是否有效
    // 这里简化处理，直接生成新 token
    try {
      const newToken = this.generateToken(user);
      return { success: true, token: newToken };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to refresh token'
      };
    }
  }

  /**
   * 撤销 token
   */
  revokeToken(token: string): { success: boolean; error?: string } {
    try {
      const payload = this.parseJWT(token);

      if (!payload) {
        return { success: false, error: 'Invalid token' };
      }

      // 将 token 的 JTI 添加到黑名单
      this.blacklist.add(payload.jti, payload.exp * 1000);

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to revoke token'
      };
    }
  }

  /**
   * 解码 token（不验证签名）
   */
  decodeToken(token: string): JWTPayload | null {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) {
        return null;
      }

      const encodedPayload = parts[1];
      const payloadStr = this.base64UrlDecode(encodedPayload);
      return JSON.parse(payloadStr);
    } catch {
      return null;
    }
  }

  /**
   * 获取 token 剩余时间（秒）
   */
  getTokenTimeRemaining(token: string): number | null {
    const payload = this.decodeToken(token);
    if (!payload) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    return Math.max(0, payload.exp - now);
  }

  /**
   * 检查 token 是否即将过期
   */
  isTokenExpiringSoon(token: string, thresholdSeconds: number = 300): boolean {
    const remaining = this.getTokenTimeRemaining(token);
    if (remaining === null) {
      return false;
    }
    return remaining <= thresholdSeconds;
  }

  /**
   * 清理资源
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.blacklist.clear();
  }
}

/**
 * 创建 JWT 认证器实例
 */
export function createJWTAuth(config: JWTConfig): JWTAuth {
  return new JWTAuth(config);
}
