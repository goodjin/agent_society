// @ts-nocheck
/**
 * WebSocket 认证授权管理
 * @module services/http/websocket/ws_auth
 */

import type {
  WSConnection,
  WSMessage,
  WSAuthConfig,
  AuthUser,
} from './types.js';
import type { JWTAuth } from '../../security/auth/jwt_auth.js';

/**
 * 认证管理器类
 */
export class AuthManager {
  private config: WSAuthConfig;
  private jwtAuth?: JWTAuth;
  private pendingAuth: Map<string, NodeJS.Timeout> = new Map();
  private authRetries: Map<string, number> = new Map();

  constructor(config: WSAuthConfig, jwtAuth?: JWTAuth) {
    this.config = config;
    this.jwtAuth = jwtAuth;
  }

  /**
   * 认证连接
   */
  async authenticateConnection(connection: WSConnection): Promise<void> {
    if (!this.config.enabled) {
      // 如果未启用认证，直接标记为已认证
      (connection as any).state = 'authenticated';
      return;
    }

    // 设置认证超时
    const timeout = setTimeout(() => {
      if (!connection.isAuthenticated()) {
        connection.close(4008, 'Authentication timeout');
        this.pendingAuth.delete(connection.id);
      }
    }, this.config.timeout);

    this.pendingAuth.set(connection.id, timeout);
  }

  /**
   * 处理认证消息
   */
  async handleAuthMessage(connection: WSConnection, message: WSMessage): Promise<void> {
    try {
      const token = message.payload?.token;

      if (!token) {
        await this.sendAuthError(connection, 'Token is required', 'MISSING_TOKEN');
        return;
      }

      // 验证 token
      let user: AuthUser | undefined;
      if (this.jwtAuth) {
        const result = this.jwtAuth.verifyJWT(token);
        if (result.valid && result.payload) {
          user = {
            id: result.payload.sub,
            username: result.payload.data?.username || '',
            email: result.payload.data?.email,
            roles: result.payload.roles || [],
            permissions: result.payload.scope || [],
          };
        }
      }

      if (!user) {
        await this.sendAuthError(connection, 'Invalid token', 'INVALID_TOKEN');
        return;
      }

      // 设置认证信息
      (connection as any).setAuth(
        token,
        user,
        user.permissions || [],
        user.roles || []
      );

      // 清理超时
      const timeout = this.pendingAuth.get(connection.id);
      if (timeout) {
        clearTimeout(timeout);
        this.pendingAuth.delete(connection.id);
      }

      // 清理重试计数
      this.authRetries.delete(connection.id);

      // 发送认证成功消息
      const successMessage = {
        type: 'auth',
        id: `auth-${Date.now()}`,
        timestamp: Date.now(),
        payload: {
          success: true,
          user: {
            id: user.id,
            username: user.username,
            email: user.email,
          },
        },
      };

      await connection.send(successMessage);
    } catch (error) {
      await this.sendAuthError(connection, 'Authentication failed', 'AUTH_ERROR');
    }
  }

  /**
   * 发送认证错误
   */
  private async sendAuthError(
    connection: WSConnection,
    message: string,
    code: string
  ): Promise<void> {
    const errorMessage = {
      type: 'error',
      id: `error-${Date.now()}`,
      timestamp: Date.now(),
      payload: {
        message,
        code,
      },
    };

    await connection.send(errorMessage);

    // 检查重试次数
    const retries = this.authRetries.get(connection.id) || 0;
    if (retries >= this.config.maxRetries) {
      connection.close(4003, 'Too many authentication failures');
      this.authRetries.delete(connection.id);
      const timeout = this.pendingAuth.get(connection.id);
      if (timeout) {
        clearTimeout(timeout);
        this.pendingAuth.delete(connection.id);
      }
    } else {
      this.authRetries.set(connection.id, retries + 1);
    }
  }

  /**
   * 验证权限
   */
  async checkPermission(
    connection: WSConnection,
    permission: string
  ): Promise<boolean> {
    if (!connection.isAuthenticated()) {
      return false;
    }

    const auth = (connection as any).auth;
    if (!auth) {
      return false;
    }

    // 检查权限列表
    if (auth.permissions && auth.permissions.includes(permission)) {
      return true;
    }

    // 检查角色权限
    if (this.config.permissionChecker) {
      return await this.config.permissionChecker(auth.user, permission);
    }

    return false;
  }

  /**
   * 验证角色
   async checkRole(connection: WSConnection, role: string): Promise<boolean> {
    if (!connection.isAuthenticated()) {
      return false;
    }

    const auth = (connection as any).auth;
    if (!auth) {
      return false;
    }

    return auth.roles && auth.roles.includes(role);
  }

  /**
   * 刷新 Token
   */
  async refreshToken(connection: WSConnection): Promise<void> {
    if (!connection.isAuthenticated() || !this.jwtAuth) {
      return;
    }

    const auth = (connection as any).auth;
    if (!auth) {
      return;
    }

    try {
      // 使用 refresh token 获取新的 access token
      const result = this.jwtAuth.refreshToken(auth.token, auth.user);

      if (result.success && result.token) {
        // 更新连接的 token
        auth.token = result.token.accessToken;

        // 通知客户端 token 已刷新
        const refreshMessage = {
          type: 'auth',
          id: `refresh-${Date.now()}`,
          timestamp: Date.now(),
          payload: {
            type: 'refreshed',
            token: result.token.accessToken,
            expiresIn: result.token.expiresIn,
          },
        };

        await connection.send(refreshMessage);
      }
    } catch (error) {
      console.error('Failed to refresh token:', error);
    }
  }

  /**
   * 检查 Token 是否需要刷新
   */
  shouldRefreshToken(connection: WSConnection): boolean {
    if (!connection.isAuthenticated() || !this.jwtAuth) {
      return false;
    }

    const auth = (connection as any).auth;
    if (!auth || !auth.token) {
      return false;
    }

    return this.jwtAuth.isTokenExpiringSoon(auth.token, this.config.refreshThreshold / 1000);
  }

  /**
   * 撤销 Token
   */
  async revokeToken(connection: WSConnection): Promise<void> {
    if (!connection.isAuthenticated() || !this.jwtAuth) {
      return;
    }

    const auth = (connection as any).auth;
    if (!auth || !auth.token) {
      return;
    }

    try {
      this.jwtAuth.revokeToken(auth.token);

      // 通知客户端 token 已撤销
      const revokeMessage = {
        type: 'auth',
        id: `revoke-${Date.now()}`,
        timestamp: Date.now(),
        payload: {
          type: 'revoked',
        },
      };

      await connection.send(revokeMessage);

      // 关闭连接
      connection.close(4000, 'Token revoked');
    } catch (error) {
      console.error('Failed to revoke token:', error);
    }
  }

  /**
   * 处理权限变更
   */
  async handlePermissionChange(
    userId: string,
    newPermissions: string[],
    newRoles: string[]
  ): Promise<void> {
    // 这里可以遍历所有连接，找到匹配的用户并更新其权限
    // 具体实现需要访问服务器连接列表
    // 这通常需要与 WSServer 配合使用
  }

  /**
   * 清理资源
   */
  destroy(): void {
    // 清理所有超时
    for (const timeout of this.pendingAuth.values()) {
      clearTimeout(timeout);
    }
    this.pendingAuth.clear();
    this.authRetries.clear();
  }
}

/**
 * 创建认证管理器
 */
export function createAuthManager(config: WSAuthConfig, jwtAuth?: JWTAuth): AuthManager {
  return new AuthManager(config, jwtAuth);
}
