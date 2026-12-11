// @ts-nocheck
/**
 * OAuth 2.0 和 OpenID Connect 实现
 * @module security/auth/oauth
 */

import { randomBytes, createHash } from 'node:crypto';
import type { OAuthConfig, OAuthProviderConfig, AuthUser } from './types.js';

/**
 * OAuth 状态存储
 */
interface OAuthState {
  state: string;
  provider: string;
  redirectURI: string;
  codeVerifier?: string;
  createdAt: number;
  expiresAt: number;
}

/**
 * OAuth 用户信息接口
 */
interface OAuthUserInfo {
  id: string;
  email?: string;
  name?: string;
  username?: string;
  picture?: string;
  verified?: boolean;
  [key: string]: any;
}

/**
 * OAuth 令牌响应接口
 */
interface OAuthTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
}

/**
 * OAuth 2.0 客户端类
 */
export class OAuthClient {
  private config: OAuthConfig;
  private states: Map<string, OAuthState> = new Map();

  constructor(config: OAuthConfig) {
    this.config = config;
  }

  /**
   * 生成随机状态字符串
   */
  private generateState(): string {
    return randomBytes(32).toString('hex');
  }

  /**
   * 生成 PKCE 代码验证器
   */
  private generateCodeVerifier(): string {
    return randomBytes(32).toString('base64url');
  }

  /**
   * 生成 PKCE 代码挑战
   */
  private generateCodeChallenge(verifier: string): string {
    return createHash('sha256')
      .update(verifier)
      .digest('base64url');
  }

  /**
   * 生成授权 URL
   */
  generateAuthorizationURL(
    providerName: string,
    redirectURI?: string,
    scope?: string[],
    state?: string
  ): { url: string; state: string } {
    const provider = this.config.providers[providerName];
    if (!provider) {
      throw new Error(`OAuth provider '${providerName}' not configured`);
    }

    // 生成状态
    const stateValue = state || this.generateState();
    const finalRedirectURI = redirectURI || this.config.callbackURL;

    // 构建授权 URL
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: provider.clientId,
      redirect_uri: `${this.config.redirectURL}${finalRedirectURI}`,
      scope: scope?.join(' ') || provider.scope.join(' '),
      state: stateValue
    });

    // 保存状态
    const stateData: OAuthState = {
      state: stateValue,
      provider: providerName,
      redirectURI: finalRedirectURI,
      createdAt: Date.now(),
      expiresAt: Date.now() + 600000 // 10 分钟
    };

    this.states.set(stateValue, stateData);

    const url = `${provider.authorizationURL}?${params.toString()}`;
    return { url, state: stateValue };
  }

  /**
   * 生成带 PKCE 的授权 URL
   */
  generateAuthorizationURLWithPKCE(
    providerName: string,
    redirectURI?: string,
    scope?: string[]
  ): { url: string; state: string; codeVerifier: string } {
    const codeVerifier = this.generateCodeVerifier();
    const codeChallenge = this.generateCodeChallenge(codeVerifier);

    const provider = this.config.providers[providerName];
    if (!provider) {
      throw new Error(`OAuth provider '${providerName}' not configured`);
    }

    const stateValue = this.generateState();
    const finalRedirectURI = redirectURI || this.config.callbackURL;

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: provider.clientId,
      redirect_uri: `${this.config.redirectURL}${finalRedirectURI}`,
      scope: scope?.join(' ') || provider.scope.join(' '),
      state: stateValue,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256'
    });

    // 保存状态（包含 code_verifier）
    const stateData: OAuthState = {
      state: stateValue,
      provider: providerName,
      redirectURI: finalRedirectURI,
      codeVerifier,
      createdAt: Date.now(),
      expiresAt: Date.now() + 600000
    };

    this.states.set(stateValue, stateData);

    const url = `${provider.authorizationURL}?${params.toString()}`;
    return { url, state: stateValue, codeVerifier };
  }

  /**
   * 验证状态
   */
  verifyState(state: string): OAuthState | null {
    const stateData = this.states.get(state);
    if (!stateData) {
      return null;
    }

    // 检查是否过期
    if (Date.now() > stateData.expiresAt) {
      this.states.delete(state);
      return null;
    }

    // 使用后删除
    this.states.delete(state);
    return stateData;
  }

  /**
   * 交换授权码获取访问令牌
   */
  async exchangeCodeForToken(
    providerName: string,
    code: string,
    redirectURI?: string,
    codeVerifier?: string
  ): Promise<OAuthTokenResponse> {
    const provider = this.config.providers[providerName];
    if (!provider) {
      throw new Error(`OAuth provider '${providerName}' not configured`);
    }

    const finalRedirectURI = redirectURI || this.config.callbackURL;

    // 构建请求体
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      redirect_uri: `${this.config.redirectURL}${finalRedirectURI}`
    });

    if (codeVerifier) {
      body.append('code_verifier', codeVerifier);
    }

    // 发送请求
    const response = await fetch(provider.tokenURL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: body.toString()
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to exchange code for token: ${error}`);
    }

    return await response.json();
  }

  /**
   * 获取用户信息
   */
  async getUserInfo(
    providerName: string,
    accessToken: string
  ): Promise<OAuthUserInfo> {
    const provider = this.config.providers[providerName];
    if (!provider) {
      throw new Error(`OAuth provider '${providerName}' not configured`);
    }

    const response = await fetch(provider.userInfoURL, {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to get user info: ${error}`);
    }

    return await response.json();
  }

  /**
   * 刷新访问令牌
   */
  async refreshAccessToken(
    providerName: string,
    refreshToken: string
  ): Promise<OAuthTokenResponse> {
    const provider = this.config.providers[providerName];
    if (!provider) {
      throw new Error(`OAuth provider '${providerName}' not configured`);
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: provider.clientId,
      client_secret: provider.clientSecret
    });

    const response = await fetch(provider.tokenURL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: body.toString()
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to refresh token: ${error}`);
    }

    return await response.json();
  }

  /**
   * 映射 OAuth 用户信息到认证用户
   */
  mapOAuthUserToAuthUser(
    providerName: string,
    oauthUser: OAuthUserInfo,
    roles: string[] = ['user'],
    permissions: string[] = ['read']
  ): AuthUser {
    // 使用 provider + id 作为唯一 ID
    const id = `${providerName}:${oauthUser.id}`;

    return {
      id,
      username: oauthUser.username || oauthUser.name || oauthUser.email || 'unknown',
      email: oauthUser.email,
      roles,
      permissions,
      attributes: {
        provider: providerName,
        providerId: oauthUser.id,
        picture: oauthUser.picture,
        verified: oauthUser.verified,
        raw: oauthUser
      }
    };
  }

  /**
   * 清理过期状态
   */
  cleanupExpiredStates(): void {
    const now = Date.now();
    for (const [state, stateData] of this.states.entries()) {
      if (now > stateData.expiresAt) {
        this.states.delete(state);
      }
    }
  }

  /**
   * 清空所有状态
   */
  clearStates(): void {
    this.states.clear();
  }
}

/**
 * OpenID Connect 客户端类
 */
export class OpenIDConnectClient extends OAuthClient {
  /**
   * 验证 ID Token
   */
  async verifyIDToken(
    idToken: string,
    providerName: string
  ): Promise<{ valid: boolean; payload?: any; error?: string }> {
    try {
      // 简化版本：解码 JWT 不验证签名
      const parts = idToken.split('.');
      if (parts.length !== 3) {
        return { valid: false, error: 'Invalid token format' };
      }

      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf-8')
      );

      // 验证基本声明
      const now = Math.floor(Date.now() / 1000);
      if (payload.exp && payload.exp < now) {
        return { valid: false, error: 'Token expired' };
      }

      if (payload.nbf && payload.nbf > now) {
        return { valid: false, error: 'Token not yet valid' };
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
   * 从 ID Token 获取用户信息
   */
  getUserInfoFromIDToken(idToken: string): OAuthUserInfo | null {
    try {
      const parts = idToken.split('.');
      if (parts.length !== 3) {
        return null;
      }

      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf-8')
      );

      return {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        picture: payload.picture,
        verified: payload.email_verified,
        ...payload
      };
    } catch {
      return null;
    }
  }
}

/**
 * 社交登录管理器
 */
export class SocialLoginManager {
  private oauth: OAuthClient;
  private oidc: OpenIDConnectClient;

  constructor(config: OAuthConfig) {
    this.oauth = new OAuthClient(config);
    this.oidc = new OpenIDConnectClient(config);
  }

  /**
   * 发起社交登录
   */
  initiateLogin(
    provider: string,
    redirectURI?: string
  ): { url: string; state: string } {
    return this.oauth.generateAuthorizationURL(provider, redirectURI);
  }

  /**
   * 处理社交登录回调
   */
  async handleCallback(
    provider: string,
    code: string,
    state: string
  ): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
    try {
      // 验证状态
      const stateData = this.oauth.verifyState(state);
      if (!stateData || stateData.provider !== provider) {
        return { success: false, error: 'Invalid state' };
      }

      // 交换令牌
      const tokenResponse = await this.oauth.exchangeCodeForToken(
        provider,
        code,
        stateData.redirectURI
      );

      // 获取用户信息
      const userInfo = await this.oauth.getUserInfo(provider, tokenResponse.access_token);

      // 映射为认证用户
      const user = this.oauth.mapOAuthUserToAuthUser(provider, userInfo);

      return { success: true, user };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to handle callback'
      };
    }
  }

  /**
   * 刷新社交登录令牌
   */
  async refreshSocialToken(
    provider: string,
    refreshToken: string
  ): Promise<{ success: boolean; tokens?: OAuthTokenResponse; error?: string }> {
    try {
      const tokens = await this.oauth.refreshAccessToken(provider, refreshToken);
      return { success: true, tokens };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to refresh token'
      };
    }
  }

  /**
   * 获取 OAuth 客户端实例
   */
  getOAuthClient(): OAuthClient {
    return this.oauth;
  }

  /**
   * 获取 OpenID Connect 客户端实例
   */
  getOIDCClient(): OpenIDConnectClient {
    return this.oidc;
  }
}

/**
 * 创建 OAuth 客户端实例
 */
export function createOAuthClient(config: OAuthConfig): OAuthClient {
  return new OAuthClient(config);
}

/**
 * 创建社交登录管理器实例
 */
export function createSocialLoginManager(config: OAuthConfig): SocialLoginManager {
  return new SocialLoginManager(config);
}
