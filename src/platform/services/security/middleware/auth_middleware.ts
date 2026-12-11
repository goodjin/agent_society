// @ts-nocheck
/**
 * 认证中间件
 * @module security/middleware/auth_middleware
 */

import type { AuthUser, AuthMiddlewareOptions } from '../auth/types.js';
import { AuthContext } from '../auth/context.js';

/**
 * 从请求中提取 Token
 */
export function extractToken(req: any): string | null {
  // 从 Authorization header 提取
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  // 从 query 参数提取
  if (req.query?.token) {
    return req.query.token;
  }

  // 从 cookie 提取
  if (req.cookies?.access_token) {
    return req.cookies.access_token;
  }

  return null;
}

/**
 * 认证中间件工厂函数
 */
export function createAuthMiddleware(
  options: AuthMiddlewareOptions = {}
) {
  return async (req: any, res: any, next: any) => {
    // 设置默认选项
    const opts: Required<AuthMiddlewareOptions> = {
      required: true,
      permissions: [],
      roles: [],
      customValidator: undefined,
      ...options
    };

    try {
      // 提取 token
      const token = extractToken(req);

      // 如果没有 token
      if (!token) {
        if (opts.required) {
          return res.status(401).json({
            error: 'Unauthorized',
            message: 'No authentication token provided'
          });
        }
        return next();
      }

      // 从请求中获取用户（假设由 JWT 中间件设置）
      const user: AuthUser | undefined = req.user;

      if (!user) {
        if (opts.required) {
          return res.status(401).json({
            error: 'Unauthorized',
            message: 'Invalid or expired token'
          });
        }
        return next();
      }

      // 设置认证上下文
      const authContext = new AuthContext();
      authContext.setUser(user);

      // 保存到请求对象
      req.authContext = authContext;

      // 检查角色
      if (opts.roles.length > 0) {
        const hasRole = opts.roles.some(role => user.roles.includes(role));
        if (!hasRole) {
          return res.status(403).json({
            error: 'Forbidden',
            message: 'Insufficient role permissions'
          });
        }
      }

      // 检查权限
      if (opts.permissions.length > 0) {
        const hasPermission = opts.permissions.some(permission =>
          user.permissions.includes(permission)
        );
        if (!hasPermission) {
          return res.status(403).json({
            error: 'Forbidden',
            message: 'Insufficient permissions'
          });
        }
      }

      // 自定义验证
      if (opts.customValidator) {
        const isValid = await opts.customValidator(user);
        if (!isValid) {
          return res.status(403).json({
            error: 'Forbidden',
            message: 'Custom authentication validation failed'
          });
        }
      }

      next();
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: 'Authentication middleware error'
      });
    }
  };
}

/**
 * 创建可选认证中间件
 */
export function createOptionalAuthMiddleware(
  options?: Omit<AuthMiddlewareOptions, 'required'>
) {
  return createAuthMiddleware({ ...options, required: false });
}

/**
 * 创建角色检查中间件
 */
export function createRoleMiddleware(...roles: string[]) {
  return createAuthMiddleware({ roles });
}

/**
 * 创建权限检查中间件
 */
export function createPermissionMiddleware(...permissions: string[]) {
  return createAuthMiddleware({ permissions });
}

/**
 * 创建自定义验证中间件
 */
export function createCustomAuthMiddleware(
  validator: (user: AuthUser) => boolean | Promise<boolean>
) {
  return createAuthMiddleware({ customValidator: validator });
}

/**
 * 需要认证的装饰器（用于 TypeScript 类）
 */
export function RequireAuth(
  options?: AuthMiddlewareOptions
): MethodDecorator {
  return function (
    target: any,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      // 在实际框架中，这里会检查认证上下文
      // 这是一个简化的示例
      const [req, res, next] = args;

      if (!req.user) {
        return res.status(401).json({
          error: 'Unauthorized',
          message: 'Authentication required'
        });
      }

      return originalMethod.apply(this, args);
    };

    return descriptor;
  };
}

/**
 * 需要角色的装饰器
 */
export function RequireRole(...roles: string[]): MethodDecorator {
  return function (
    target: any,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const [req, res, next] = args;

      if (!req.user) {
        return res.status(401).json({
          error: 'Unauthorized',
          message: 'Authentication required'
        });
      }

      const hasRole = roles.some(role => req.user.roles.includes(role));
      if (!hasRole) {
        return res.status(403).json({
          error: 'Forbidden',
          message: `Required role: ${roles.join(' or ')}`
        });
      }

      return originalMethod.apply(this, args);
    };

    return descriptor;
  };
}

/**
 * 需要权限的装饰器
 */
export function RequirePermission(...permissions: string[]): MethodDecorator {
  return function (
    target: any,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const [req, res, next] = args;

      if (!req.user) {
        return res.status(401).json({
          error: 'Unauthorized',
          message: 'Authentication required'
        });
      }

      const hasPermission = permissions.some(permission =>
        req.user.permissions.includes(permission)
      );
      if (!hasPermission) {
        return res.status(403).json({
          error: 'Forbidden',
          message: `Required permission: ${permissions.join(' or ')}`
        });
      }

      return originalMethod.apply(this, args);
    };

    return descriptor;
  };
}
