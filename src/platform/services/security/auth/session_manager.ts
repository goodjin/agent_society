// @ts-nocheck
/**
 * 会话管理实现
 * @module security/auth/session_manager
 */

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import type { SessionData, SessionConfig, AuthUser } from './types.js';

/**
 * 会话存储接口
 */
export interface SessionStore {
  get(sessionId: string): Promise<SessionData | null>;
  set(sessionId: string, session: SessionData): Promise<void>;
  delete(sessionId: string): Promise<void>;
  list(userId?: string): Promise<SessionData[]>;
  clear(): Promise<void>;
}

/**
 * 内存会话存储实现
 */
export class MemorySessionStore implements SessionStore {
  private sessions: Map<string, SessionData> = new Map();

  async get(sessionId: string): Promise<SessionData | null> {
    return this.sessions.get(sessionId) || null;
  }

  async set(sessionId: string, session: SessionData): Promise<void> {
    this.sessions.set(sessionId, session);
  }

  async delete(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
  }

  async list(userId?: string): Promise<SessionData[]> {
    const allSessions = Array.from(this.sessions.values());
    if (userId) {
      return allSessions.filter(s => s.userId === userId);
    }
    return allSessions;
  }

  async clear(): Promise<void> {
    this.sessions.clear();
  }
}

/**
 * 会话管理器类
 */
export class SessionManager {
  private config: SessionConfig;
  private store: SessionStore;
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(config: SessionConfig, store?: SessionStore) {
    this.config = config;
    this.store = store || new MemorySessionStore();

    // 定期清理过期会话
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredSessions();
    }, 300000); // 每 5 分钟清理一次
  }

  /**
   * 生成会话 ID
   */
  private generateSessionId(): string {
    return randomBytes(32).toString('hex');
  }

  /**
   * 生成会话指纹
   */
  private generateFingerprint(ipAddress?: string, userAgent?: string): string {
    const data = `${ipAddress || ''}:${userAgent || ''}`;
    return createHash('sha256').update(data).digest('hex');
  }

  /**
   * 创建会话
   */
  async createSession(
    user: AuthUser,
    ipAddress?: string,
    userAgent?: string,
    customData?: Record<string, any>
  ): Promise<SessionData> {
    const now = Date.now();
    const sessionId = this.generateSessionId();

    // 检查并发会话限制
    const userSessions = await this.store.list(user.id);
    if (userSessions.length >= this.config.maxConcurrentSessions) {
      // 删除最旧的会话
      const oldestSession = userSessions.sort((a, b) => a.createdAt - b.createdAt)[0];
      await this.deleteSession(oldestSession.id);
    }

    const session: SessionData = {
      id: sessionId,
      userId: user.id,
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + this.config.expiration * 1000,
      ipAddress,
      userAgent,
      data: {
        ...customData,
        username: user.username,
        email: user.email,
        roles: user.roles,
        fingerprint: this.generateFingerprint(ipAddress, userAgent)
      }
    };

    await this.store.set(sessionId, session);
    return session;
  }

  /**
   * 获取会话
   */
  async getSession(sessionId: string): Promise<SessionData | null> {
    const session = await this.store.get(sessionId);

    if (!session) {
      return null;
    }

    // 检查是否过期
    if (Date.now() > session.expiresAt) {
      await this.deleteSession(sessionId);
      return null;
    }

    return session;
  }

  /**
   * 更新会话活动时间
   */
  async updateSessionActivity(
    sessionId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SessionData | null> {
    const session = await this.getSession(sessionId);

    if (!session) {
      return null;
    }

    // 检查会话劫持
    if (ipAddress && userAgent && session.data?.fingerprint) {
      const currentFingerprint = this.generateFingerprint(ipAddress, userAgent);
      if (currentFingerprint !== session.data.fingerprint) {
        // 可能的会话劫持，删除会话
        await this.deleteSession(sessionId);
        return null;
      }
    }

    session.lastActivityAt = Date.now();

    // 如果接近过期，自动延期
    const timeRemaining = session.expiresAt - Date.now();
    if (timeRemaining < this.config.refreshThreshold * 1000) {
      session.expiresAt = Date.now() + this.config.expiration * 1000;
    }

    await this.store.set(sessionId, session);
    return session;
  }

  /**
   * 验证会话
   */
  async validateSession(
    sessionId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ valid: boolean; session?: SessionData; error?: string }> {
    try {
      const session = await this.getSession(sessionId);

      if (!session) {
        return { valid: false, error: 'Session not found or expired' };
      }

      // 检查会话指纹（防止会话劫持）
      if (ipAddress && userAgent && session.data?.fingerprint) {
        const currentFingerprint = this.generateFingerprint(ipAddress, userAgent);
        if (currentFingerprint !== session.data.fingerprint) {
          await this.deleteSession(sessionId);
          return { valid: false, error: 'Session fingerprint mismatch' };
        }
      }

      // 更新活动时间
      await this.updateSessionActivity(sessionId, ipAddress, userAgent);

      return { valid: true, session };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : 'Session validation failed'
      };
    }
  }

  /**
   * 删除会话
   */
  async deleteSession(sessionId: string): Promise<void> {
    await this.store.delete(sessionId);
  }

  /**
   * 删除用户的所有会话（登出所有设备）
   */
  async deleteUserSessions(userId: string): Promise<void> {
    const sessions = await this.store.list(userId);
    await Promise.all(sessions.map(s => this.deleteSession(s.id)));
  }

  /**
   * 删除用户的其他会话（保留当前会话）
   */
  async deleteOtherSessions(userId: string, currentSessionId: string): Promise<void> {
    const sessions = await this.store.list(userId);
    await Promise.all(
      sessions
        .filter(s => s.id !== currentSessionId)
        .map(s => this.deleteSession(s.id))
    );
  }

  /**
   * 获取用户的所有会话
   */
  async getUserSessions(userId: string): Promise<SessionData[]> {
    const sessions = await this.store.list(userId);
    return sessions.filter(s => s.expiresAt > Date.now());
  }

  /**
   * 清理过期会话
   */
  async cleanupExpiredSessions(): Promise<void> {
    const allSessions = await this.store.list();
    const now = Date.now();

    for (const session of allSessions) {
      if (session.expiresAt < now) {
        await this.deleteSession(session.id);
      }
    }
  }

  /**
   * 获取会话统计信息
   */
  async getSessionStats(userId?: string): Promise<{
    total: number;
    active: number;
    expired: number;
  }> {
    const sessions = await this.store.list(userId);
    const now = Date.now();

    return {
      total: sessions.length,
      active: sessions.filter(s => s.expiresAt > now).length,
      expired: sessions.filter(s => s.expiresAt <= now).length
    };
  }

  /**
   * 检查会话是否需要刷新
   */
  needsRefresh(session: SessionData): boolean {
    const timeRemaining = session.expiresAt - Date.now();
    return timeRemaining < this.config.refreshThreshold * 1000;
  }

  /**
   * 刷新会话
   */
  async refreshSession(sessionId: string): Promise<SessionData | null> {
    const session = await this.getSession(sessionId);

    if (!session) {
      return null;
    }

    session.expiresAt = Date.now() + this.config.expiration * 1000;
    await this.store.set(sessionId, session);

    return session;
  }

  /**
   * 序列化会话为 cookie 值
   */
  serializeSession(session: SessionData): string {
    return `${session.id}.${session.expiresAt.toString(36)}`;
  }

  /**
   * 从 cookie 值解析会话 ID
   */
  parseSessionCookie(cookieValue: string): string | null {
    const parts = cookieValue.split('.');
    if (parts.length !== 2) {
      return null;
    }

    const [sessionId, expiresAtStr] = parts;
    const expiresAt = parseInt(expiresAtStr, 36);

    if (Date.now() > expiresAt) {
      return null;
    }

    return sessionId;
  }

  /**
   * 清空所有会话
   */
  async clearAllSessions(): Promise<void> {
    await this.store.clear();
  }

  /**
   * 清理资源
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }
}

/**
 * 创建会话管理器实例
 */
export function createSessionManager(
  config: SessionConfig,
  store?: SessionStore
): SessionManager {
  return new SessionManager(config, store);
}

/**
 * 会话中间件
 */
export function createSessionMiddleware(sessionManager: SessionManager) {
  return async (req: any, res: any, next: any) => {
    try {
      // 从 cookie 中提取会话 ID
      const sessionCookie = req.cookies?.session || req.cookies?.sessionId;
      const sessionId = sessionCookie
        ? sessionManager.parseSessionCookie(sessionCookie)
        : null;

      if (sessionId) {
        // 验证会话
        const ipAddress = req.ip || req.connection?.remoteAddress;
        const userAgent = req.headers?.['user-agent'];

        const result = await sessionManager.validateSession(
          sessionId,
          ipAddress,
          userAgent
        );

        if (result.valid && result.session) {
          req.session = result.session;
          req.sessionId = sessionId;
        }
      }

      next();
    } catch (error) {
      next();
    }
  };
}

/**
 * 防止会话固定攻击的中间件
 */
export function createSessionRotationMiddleware(sessionManager: SessionManager) {
  return async (req: any, res: any, next: any) => {
    if (!req.session) {
      return next();
    }

    try {
      // 在认证成功后，轮换会话 ID
      if (req.justAuthenticated || req.forceSessionRotation) {
        const oldSessionId = req.sessionId;
        const userId = req.session.userId;

        // 创建新会话
        const newSession = await sessionManager.createSession(
          {
            id: userId,
            username: req.session.data?.username || 'unknown',
            roles: req.session.data?.roles || [],
            permissions: req.session.data?.permissions || []
          },
          req.ip,
          req.headers?.['user-agent']
        );

        // 删除旧会话
        await sessionManager.deleteSession(oldSessionId);

        // 更新请求对象
        req.session = newSession;
        req.sessionId = newSession.id;

        // 设置新的 cookie
        if (res.cookie) {
          res.cookie(
            'session',
            sessionManager.serializeSession(newSession),
            {
              httpOnly: true,
              secure: process.env.NODE_ENV === 'production',
              sameSite: 'strict',
              maxAge: sessionManager['config'].expiration * 1000
            }
          );
        }
      }

      next();
    } catch (error) {
      next();
    }
  };
}
