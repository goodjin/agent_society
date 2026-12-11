/**
 * RBAC 权限检查器
 * @module security/rbac/permission_checker
 */

import {
  Permission,
  Role,
  AccessRequest,
  AccessDecision,
  PolicyEffect,
  ActionType,
  ResourceType,
  PolicyCondition,
  PermissionCacheEntry
} from './types.js';
import { RoleManager } from './role_manager.js';

/**
 * 权限检查器配置接口
 */
export interface PermissionCheckerConfig {
  /** 是否启用缓存 */
  enableCache?: boolean;
  /** 缓存过期时间（秒） */
  cacheExpiration?: number;
  /** 是否记录审计日志 */
  enableAudit?: boolean;
  /** 默认拒绝未授权访问 */
  defaultDeny?: boolean;
}

/**
 * 权限检查器类
 */
export class PermissionChecker {
  /** 角色管理器 */
  private roleManager: RoleManager;
  /** 权限缓存 */
  private cache: Map<string, PermissionCacheEntry>;
  /** 配置 */
  private config: Required<PermissionCheckerConfig>;
  /** 审计日志回调 */
  private auditCallback?: (event: any) => void;

  constructor(roleManager: RoleManager, config: PermissionCheckerConfig = {}) {
    this.roleManager = roleManager;
    this.cache = new Map();
    this.config = {
      enableCache: config.enableCache ?? true,
      cacheExpiration: config.cacheExpiration ?? 300, // 5 分钟
      enableAudit: config.enableAudit ?? true,
      defaultDeny: config.defaultDeny ?? true
    };
  }

  /**
   * 设置审计日志回调
   */
  setAuditCallback(callback: (event: any) => void): void {
    this.auditCallback = callback;
  }

  /**
   * 检查权限
   */
  async checkPermission(
    userId: string,
    resourceType: ResourceType,
    action: ActionType,
    resourceId?: string,
    context?: Record<string, any>
  ): Promise<boolean> {
    const request: AccessRequest = {
      requestId: this.generateRequestId(),
      userId,
      roles: this.roleManager.getUserRoleIds(userId),
      resourceType,
      resourceId: resourceId || '*',
      action,
      context: {
        timestamp: Date.now(),
        ...context
      }
    };

    const decision = await this.makeDecision(request);
    return decision.allowed;
  }

  /**
   * 批量检查权限
   */
  async checkPermissions(
    requests: Array<{
      userId: string;
      resourceType: ResourceType;
      action: ActionType;
      resourceId?: string;
      context?: Record<string, any>;
    }>
  ): Promise<boolean[]> {
    const decisions = await Promise.all(
      requests.map(req => this.checkPermission(
        req.userId,
        req.resourceType,
        req.action,
        req.resourceId,
        req.context
      ))
    );
    return decisions;
  }

  /**
   * 做出访问决策
   */
  async makeDecision(request: AccessRequest): Promise<AccessDecision> {
    const startTime = Date.now();

    // 检查缓存
    const cacheKey = this.generateCacheKey(request);
    if (this.config.enableCache) {
      const cached = this.getFromCache(cacheKey);
      if (cached) {
        return cached.decision;
      }
    }

    // 获取用户的所有角色
    const roles = this.roleManager.getUserRoles(request.userId);

    // 检查是否有任何角色允许访问
    let allowed = false;
    let reason = 'No matching permissions found';
    const matchedPolicies: AccessDecision['matchedPolicies'] = [];

    for (const role of roles) {
      const permissions = this.roleManager.getRolePermissions(role.id);

      for (const permission of permissions) {
        if (!permission.enabled) {
          continue;
        }

        const matchResult = this.matchesPermission(request, permission);
        if (matchResult.matches) {
          matchedPolicies.push({
            policyId: permission.id,
            policyName: permission.description || permission.id,
            effect: PolicyEffect.ALLOW
          });

          allowed = true;
          reason = `Permission granted via role: ${role.name}`;
          break;
        }
      }

      if (allowed) {
        break;
      }
    }

    // 应用默认拒绝策略
    if (!allowed && this.config.defaultDeny) {
      allowed = false;
      reason = 'Access denied by default policy';
    }

    const decision: AccessDecision = {
      allowed,
      reason,
      matchedPolicies,
      decidedAt: Date.now(),
      duration: Date.now() - startTime
    };

    // 缓存决策
    if (this.config.enableCache && allowed) {
      this.addToCache(cacheKey, decision);
    }

    // 记录审计日志
    if (this.config.enableAudit && this.auditCallback) {
      this.auditCallback({
        type: 'permission_check',
        userId: request.userId,
        resource: {
          type: request.resourceType,
          id: request.resourceId
        },
        action: request.action,
        success: allowed,
        timestamp: request.context.timestamp,
        context: request.context
      });
    }

    return decision;
  }

  /**
   * 检查请求是否匹配权限
   */
  private matchesPermission(request: AccessRequest, permission: Permission): {
    matches: boolean;
    reason?: string;
  } {
    // 检查资源类型
    if (permission.resourceType !== request.resourceType) {
      return { matches: false, reason: 'Resource type mismatch' };
    }

    // 检查资源 ID
    if (permission.resourceId && permission.resourceId !== '*') {
      // 特殊处理 'own' 资源
      if (permission.resourceId === 'own') {
        if (request.resourceId !== request.userId && !request.resourceId.startsWith(request.userId)) {
          return { matches: false, reason: 'Resource not owned by user' };
        }
      } else if (permission.resourceId !== request.resourceId) {
        return { matches: false, reason: 'Resource ID mismatch' };
      }
    }

    // 检查操作
    if (!permission.actions.includes(request.action)) {
      return { matches: false, reason: 'Action not allowed' };
    }

    // 检查条件
    if (permission.conditions && permission.conditions.length > 0) {
      const conditionsMatch = this.evaluateConditions(
        permission.conditions,
        request.context
      );

      if (!conditionsMatch) {
        return { matches: false, reason: 'Conditions not met' };
      }
    }

    return { matches: true };
  }

  /**
   * 评估条件
   */
  private evaluateConditions(
    conditions: PolicyCondition[],
    context: Record<string, any>
  ): boolean {
    for (const condition of conditions) {
      const result = this.evaluateCondition(condition, context);
      if (!result) {
        return false;
      }
    }
    return true;
  }

  /**
   * 评估单个条件
   */
  private evaluateCondition(
    condition: PolicyCondition,
    context: Record<string, any>
  ): boolean {
    const fieldValue = condition.field
      ? this.getNestedValue(context, condition.field)
      : context;

    switch (condition.operator) {
      case 'eq':
        return fieldValue == condition.value;
      case 'ne':
        return fieldValue != condition.value;
      case 'gt':
        return fieldValue > condition.value;
      case 'lt':
        return fieldValue < condition.value;
      case 'gte':
        return fieldValue >= condition.value;
      case 'lte':
        return fieldValue <= condition.value;
      case 'in':
        return Array.isArray(condition.value) && condition.value.includes(fieldValue);
      case 'not_in':
        return Array.isArray(condition.value) && !condition.value.includes(fieldValue);
      case 'contains':
        return typeof fieldValue === 'string' && fieldValue.includes(condition.value);
      case 'not_contains':
        return typeof fieldValue === 'string' && !fieldValue.includes(condition.value);
      default:
        return false;
    }
  }

  /**
   * 获取嵌套属性值
   */
  private getNestedValue(obj: any, path: string): any {
    const keys = path.split('.');
    let value = obj;

    for (const key of keys) {
      if (value && typeof value === 'object' && key in value) {
        value = value[key];
      } else {
        return undefined;
      }
    }

    return value;
  }

  /**
   * 生成缓存键
   */
  private generateCacheKey(request: AccessRequest): string {
    return `${request.userId}:${request.resourceType}:${request.resourceId}:${request.action}`;
  }

  /**
   * 生成请求 ID
   */
  private generateRequestId(): string {
    return `req:${Date.now()}:${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * 添加到缓存
   */
  private addToCache(key: string, decision: AccessDecision): void {
    const entry: PermissionCacheEntry = {
      key,
      allowed: decision.allowed,
      expiresAt: Date.now() + this.config.cacheExpiration * 1000,
      decision
    };

    this.cache.set(key, entry);
  }

  /**
   * 从缓存获取
   */
  private getFromCache(key: string): PermissionCacheEntry | undefined {
    const entry = this.cache.get(key);
    if (!entry) {
      return undefined;
    }

    // 检查是否过期
    if (entry.expiresAt < Date.now()) {
      this.cache.delete(key);
      return undefined;
    }

    return entry;
  }

  /**
   * 清除缓存
   */
  clearCache(userId?: string): void {
    if (!userId) {
      this.cache.clear();
      return;
    }

    // 清除特定用户的缓存
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${userId}:`)) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * 清理过期缓存
   */
  cleanupExpiredCache(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [key, entry] of this.cache.entries()) {
      if (entry.expiresAt < now) {
        this.cache.delete(key);
        cleaned++;
      }
    }

    return cleaned;
  }

  /**
   * 获取缓存统计
   */
  getCacheStats(): {
    size: number;
    validEntries: number;
    expiredEntries: number;
  } {
    const now = Date.now();
    let valid = 0;
    let expired = 0;

    for (const entry of this.cache.values()) {
      if (entry.expiresAt < now) {
        expired++;
      } else {
        valid++;
      }
    }

    return {
      size: this.cache.size,
      validEntries: valid,
      expiredEntries: expired
    };
  }
}

/**
 * 创建权限检查器
 */
export function createPermissionChecker(
  roleManager: RoleManager,
  config?: PermissionCheckerConfig
): PermissionChecker {
  return new PermissionChecker(roleManager, config);
}
