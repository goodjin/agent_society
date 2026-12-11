// @ts-nocheck
/**
 * 认证上下文管理
 * @module security/auth/context
 */

import type { AuthUser, SessionData } from './types.js';

/**
 * 认证上下文类
 */
export class AuthContext {
  private currentUser: AuthUser | null = null;
  private currentSession: SessionData | null = null;
  private isAuthenticated: boolean = false;

  /**
   * 设置当前用户
   */
  setUser(user: AuthUser): void {
    this.currentUser = user;
    this.isAuthenticated = true;
  }

  /**
   * 获取当前用户
   */
  getUser(): AuthUser | null {
    return this.currentUser;
  }

  /**
   * 设置当前会话
   */
  setSession(session: SessionData): void {
    this.currentSession = session;
  }

  /**
   * 获取当前会话
   */
  getSession(): SessionData | null {
    return this.currentSession;
  }

  /**
   * 检查是否已认证
   */
  checkAuth(): boolean {
    return this.isAuthenticated;
  }

  /**
   * 检查用户是否拥有指定权限
   */
  hasPermission(permission: string): boolean {
    if (!this.currentUser) {
      return false;
    }
    return this.currentUser.permissions.includes(permission);
  }

  /**
   * 检查用户是否拥有任意一个指定权限
   */
  hasAnyPermission(...permissions: string[]): boolean {
    if (!this.currentUser) {
      return false;
    }
    return permissions.some(permission => this.currentUser.permissions.includes(permission));
  }

  /**
   * 检查用户是否拥有所有指定权限
   */
  hasAllPermissions(...permissions: string[]): boolean {
    if (!this.currentUser) {
      return false;
    }
    return permissions.every(permission => this.currentUser.permissions.includes(permission));
  }

  /**
   * 检查用户是否拥有指定角色
   */
  hasRole(role: string): boolean {
    if (!this.currentUser) {
      return false;
    }
    return this.currentUser.roles.includes(role);
  }

  /**
   * 检查用户是否拥有任意一个指定角色
   */
  hasAnyRole(...roles: string[]): boolean {
    if (!this.currentUser) {
      return false;
    }
    return roles.some(role => this.currentUser.roles.includes(role));
  }

  /**
   * 检查用户是否拥有所有指定角色
   */
  hasAllRoles(...roles: string[]): boolean {
    if (!this.currentUser) {
      return false;
    }
    return roles.every(role => this.currentUser.roles.includes(role));
  }

  /**
   * 清除上下文
   */
  clear(): void {
    this.currentUser = null;
    this.currentSession = null;
    this.isAuthenticated = false;
  }

  /**
   * 获取用户 ID
   */
  getUserId(): string | null {
    return this.currentUser?.id || null;
  }

  /**
   * 获取用户名
   */
  getUsername(): string | null {
    return this.currentUser?.username || null;
  }

  /**
   * 获取用户邮箱
   */
  getEmail(): string | null {
    return this.currentUser?.email || null;
  }

  /**
   * 获取会话 ID
   */
  getSessionId(): string | null {
    return this.currentSession?.id || null;
  }

  /**
   * 检查会话是否过期
   */
  isSessionExpired(): boolean {
    if (!this.currentSession) {
      return true;
    }
    return Date.now() > this.currentSession.expiresAt;
  }

  /**
   * 获取会话剩余时间（毫秒）
   */
  getSessionTimeRemaining(): number | null {
    if (!this.currentSession) {
      return null;
    }
    return Math.max(0, this.currentSession.expiresAt - Date.now());
  }

  /**
   * 序列化上下文
   */
  serialize(): {
    user: AuthUser | null;
    session: SessionData | null;
    isAuthenticated: boolean;
  } {
    return {
      user: this.currentUser,
      session: this.currentSession,
      isAuthenticated: this.isAuthenticated
    };
  }

  /**
   * 从序列化数据恢复上下文
   */
  deserialize(data: {
    user: AuthUser | null;
    session: SessionData | null;
    isAuthenticated: boolean;
  }): void {
    this.currentUser = data.user;
    this.currentSession = data.session;
    this.isAuthenticated = data.isAuthenticated;
  }
}

/**
 * 创建认证上下文实例
 */
export function createAuthContext(): AuthContext {
  return new AuthContext();
}

/**
 * 全局认证上下文存储（异步本地存储模拟）
 */
export class AsyncLocalStorage {
  private static instance: AsyncLocalStorage;
  private storage: Map<any, AuthContext> = new Map();

  private constructor() {}

  static getInstance(): AsyncLocalStorage {
    if (!AsyncLocalStorage.instance) {
      AsyncLocalStorage.instance = new AsyncLocalStorage();
    }
    return AsyncLocalStorage.instance;
  }

  set(key: any, context: AuthContext): void {
    this.storage.set(key, context);
  }

  get(key: any): AuthContext | undefined {
    return this.storage.get(key);
  }

  delete(key: any): void {
    this.storage.delete(key);
  }

  run(key: any, callback: () => void): void {
    const context = new AuthContext();
    this.storage.set(key, context);
    try {
      callback();
    } finally {
      this.storage.delete(key);
    }
  }
}
