/**
 * RBAC 权限中间件
 * @module security/middleware/rbac_middleware
 */

import { PermissionChecker } from '../rbac/permission_checker.js';
import { ResourceType, ActionType, AccessRequest } from '../rbac/types.js';

/**
 * 中间件上下文接口
 */
export interface MiddlewareContext {
  /** 用户 ID */
  userId: string;
  /** 用户角色 */
  roles: string[];
  /** IP 地址 */
  ipAddress?: string;
  /** User Agent */
  userAgent?: string;
  /** 额外上下文 */
  extra?: Record<string, any>;
}

/**
 * 中间件请求接口
 */
export interface MiddlewareRequest {
  /** 资源类型 */
  resourceType: ResourceType;
  /** 资源 ID */
  resourceId?: string;
  /** 操作 */
  action: ActionType;
  /** 额外上下文 */
  context?: Record<string, any>;
}

/**
 * 中间件响应接口
 */
export interface MiddlewareResponse {
  /** 是否允许 */
  allowed: boolean;
  /** 错误信息 */
  error?: string;
  /** 错误代码 */
  errorCode?: string;
  /** HTTP 状态码 */
  statusCode?: number;
}

/**
 * 中间件配置接口
 */
export interface RBACMiddlewareConfig {
  /** 是否必需认证 */
  requireAuth?: boolean;
  /** 权限检查失败时是否抛出异常 */
  throwOnError?: boolean;
  /** 默认错误消息 */
  defaultErrorMessage?: string;
  /** 自定义权限拒绝处理器 */
  onDenied?: (request: MiddlewareRequest, context: MiddlewareContext) => MiddlewareResponse;
}

/**
 * RBAC 中间件类
 */
export class RBACMiddleware {
  /** 权限检查器 */
  private permissionChecker: PermissionChecker;
  /** 配置 */
  private config: Required<RBACMiddlewareConfig>;

  constructor(
    permissionChecker: PermissionChecker,
    config: RBACMiddlewareConfig = {}
  ) {
    this.permissionChecker = permissionChecker;
    this.config = {
      requireAuth: config.requireAuth ?? true,
      throwOnError: config.throwOnError ?? true,
      defaultErrorMessage: config.defaultErrorMessage ?? 'Access denied',
      onDenied: config.onDenied ?? ((request: MiddlewareRequest, context: MiddlewareContext) => {
        return this.createDenialResponse({
          error: this.config.defaultErrorMessage,
          errorCode: 'PERMISSION_DENIED',
          statusCode: 403
        });
      })
    };
  }

  /**
   * 创建中间件处理函数
   */
  createMiddleware(
    resourceType: ResourceType,
    action: ActionType,
    options?: {
      /** 资源 ID 获取函数（从请求中提取） */
      getResourceId?: (request: any) => string | undefined;
      /** 自定义上下文获取函数 */
      getContext?: (request: any) => Record<string, any>;
    }
  ) {
    return async (request: any, context: MiddlewareContext): Promise<MiddlewareResponse> => {
      try {
        // 检查认证
        if (this.config.requireAuth && !context.userId) {
          return this.createDenialResponse({
            error: 'Authentication required',
            errorCode: 'AUTH_REQUIRED',
            statusCode: 401
          });
        }

        // 构建中间件请求
        const middlewareRequest: MiddlewareRequest = {
          resourceType,
          resourceId: options?.getResourceId?.(request),
          action,
          context: {
            ...options?.getContext?.(request),
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
            ...context.extra
          }
        };

        // 检查权限
        const allowed = await this.permissionChecker.checkPermission(
          context.userId,
          middlewareRequest.resourceType,
          middlewareRequest.action,
          middlewareRequest.resourceId,
          middlewareRequest.context
        );

        if (!allowed) {
          return this.config.onDenied(middlewareRequest, context);
        }

        return { allowed: true };

      } catch (error) {
        if (this.config.throwOnError) {
          throw error;
        }
        return this.createDenialResponse({
          error: `Permission check failed: ${error instanceof Error ? error.message : String(error)}`,
          errorCode: 'PERMISSION_CHECK_ERROR',
          statusCode: 500
        });
      }
    };
  }

  /**
   * 创建需要特定权限的中间件
   */
  requirePermission(
    resourceType: ResourceType,
    action: ActionType,
    resourceId?: string
  ) {
    return this.createMiddleware(resourceType, action, {
      getResourceId: () => resourceId
    });
  }

  /**
   * 创建需要特定角色的中间件
   */
  requireRole(roleId: string) {
    return async (request: any, context: MiddlewareContext): Promise<MiddlewareResponse> => {
      if (!context.userId) {
        return this.createDenialResponse({
          error: 'Authentication required',
          errorCode: 'AUTH_REQUIRED',
          statusCode: 401
        });
      }

      if (!context.roles.includes(roleId)) {
        return this.createDenialResponse({
          error: `Role ${roleId} required`,
          errorCode: 'ROLE_REQUIRED',
          statusCode: 403
        });
      }

      return { allowed: true };
    };
  }

  /**
   * 创建需要任意一个角色的中间件
   */
  requireAnyRole(...roleIds: string[]) {
    return async (request: any, context: MiddlewareContext): Promise<MiddlewareResponse> => {
      if (!context.userId) {
        return this.createDenialResponse({
          error: 'Authentication required',
          errorCode: 'AUTH_REQUIRED',
          statusCode: 401
        });
      }

      const hasRole = roleIds.some(roleId => context.roles.includes(roleId));
      if (!hasRole) {
        return this.createDenialResponse({
          error: `One of roles ${roleIds.join(', ')} required`,
          errorCode: 'ROLE_REQUIRED',
          statusCode: 403
        });
      }

      return { allowed: true };
    };
  }

  /**
   * 创建需要所有指定角色的中间件
   */
  requireAllRoles(...roleIds: string[]) {
    return async (request: any, context: MiddlewareContext): Promise<MiddlewareResponse> => {
      if (!context.userId) {
        return this.createDenialResponse({
          error: 'Authentication required',
          errorCode: 'AUTH_REQUIRED',
          statusCode: 401
        });
      }

      const hasAllRoles = roleIds.every(roleId => context.roles.includes(roleId));
      if (!hasAllRoles) {
        return this.createDenialResponse({
          error: `All roles ${roleIds.join(', ')} required`,
          errorCode: 'ROLE_REQUIRED',
          statusCode: 403
        });
      }

      return { allowed: true };
    };
  }

  /**
   * 创建资源所有权检查中间件
   */
  requireOwnership(
    resourceType: ResourceType,
    action: ActionType,
    getOwnerId: (request: any) => string | Promise<string>
  ) {
    return async (request: any, context: MiddlewareContext): Promise<MiddlewareResponse> => {
      if (!context.userId) {
        return this.createDenialResponse({
          error: 'Authentication required',
          errorCode: 'AUTH_REQUIRED',
          statusCode: 401
        });
      }

      const ownerId = await getOwnerId(request);

      // 检查是否是资源所有者
      if (ownerId !== context.userId) {
        // 尝试检查是否有管理权限
        const hasManagePermission = await this.permissionChecker.checkPermission(
          context.userId,
          resourceType,
          ActionType.MANAGE
        );

        if (!hasManagePermission) {
          return this.createDenialResponse({
            error: 'Resource ownership or manage permission required',
            errorCode: 'OWNERSHIP_REQUIRED',
            statusCode: 403
          });
        }
      } else {
        // 检查是否有对自有资源的操作权限
        const allowed = await this.permissionChecker.checkPermission(
          context.userId,
          resourceType,
          action,
          'own'
        );

        if (!allowed) {
          return this.createDenialResponse({
            error: `Permission ${action} on own resource required`,
            errorCode: 'PERMISSION_DENIED',
            statusCode: 403
          });
        }
      }

      return { allowed: true };
    };
  }

  /**
   * 创建拒绝响应
   */
  private createDenialResponse(options: {
    error: string;
    errorCode: string;
    statusCode: number;
  }): MiddlewareResponse {
    return {
      allowed: false,
      error: options.error,
      errorCode: options.errorCode,
      statusCode: options.statusCode
    };
  }

  /**
   * 将中间件转换为 HTTP 中间件
   */
  toHTTPMiddleware(
    middleware: (request: any, context: MiddlewareContext) => Promise<MiddlewareResponse>,
    contextExtractor: (req: any) => MiddlewareContext
  ) {
    return async (req: any, res: any, next: any) => {
      const context = contextExtractor(req);
      const result = await middleware(req, context);

      if (result.allowed) {
        next();
      } else {
        res.status(result.statusCode || 403).json({
          error: result.error || 'Access denied',
          errorCode: result.errorCode || 'PERMISSION_DENIED'
        });
      }
    };
  }

  /**
   * 将中间件转换为 WebSocket 中间件
   */
  toWebSocketMiddleware(
    middleware: (request: any, context: MiddlewareContext) => Promise<MiddlewareResponse>,
    contextExtractor: (socket: any) => MiddlewareContext
  ) {
    return async (socket: any, next: any) => {
      const context = contextExtractor(socket);
      const result = await middleware(socket, context);

      if (result.allowed) {
        next();
      } else {
        socket.emit('error', {
          error: result.error || 'Access denied',
          errorCode: result.errorCode || 'PERMISSION_DENIED'
        });
        socket.disconnect();
      }
    };
  }
}

/**
 * 创建 RBAC 中间件
 */
export function createRBACMiddleware(
  permissionChecker: PermissionChecker,
  config?: RBACMiddlewareConfig
): RBACMiddleware {
  return new RBACMiddleware(permissionChecker, config);
}
