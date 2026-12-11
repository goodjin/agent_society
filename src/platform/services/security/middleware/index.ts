// @ts-nocheck
/**
 * 安全中间件模块入口
 * @module security/middleware
 */

export * from './auth_middleware.js';
export * from './rbac_middleware.js';

// 重新导出常用函数
export {
  createAuthMiddleware,
  createOptionalAuthMiddleware,
  createRoleMiddleware,
  createPermissionMiddleware,
  createCustomAuthMiddleware,
  extractToken
} from './auth_middleware.js';

export {
  RBACMiddleware,
  createRBACMiddleware
} from './rbac_middleware.js';
