/**
 * RBAC 权限控制模块入口
 * @module security/rbac
 */

// 类型定义
export * from './types.js';

// 角色管理器
export {
  RoleManager,
  createRoleManager
} from './role_manager.js';

// 权限检查器
export {
  PermissionChecker,
  createPermissionChecker
} from './permission_checker.js';

// 策略引擎
export {
  PolicyEngine,
  createPolicyEngine
} from './policy_engine.js';

// 审计日志
export {
  AuditLogger,
  InMemoryAuditEventStorage,
  createAuditLogger
} from './audit_logger.js';
