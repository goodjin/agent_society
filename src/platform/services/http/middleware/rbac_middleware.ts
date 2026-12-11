/**
 * API Gateway RBAC Authorization Middleware
 * @module http/middleware/rbac_middleware
 *
 * Provides Role-Based Access Control for API Gateway:
 * - Role-based authorization
 * - Resource-level authorization
 * - Operation-level authorization
 * - Permission checking
 */

import type { AuthUser } from '../../security/auth/types.js';

/**
 * Resource type enum
 */
export enum ResourceType {
  USER = 'user',
  AGENT = 'agent',
  TASK = 'task',
  MESSAGE = 'message',
  FILE = 'file',
  WORKSPACE = 'workspace',
  SYSTEM = 'system',
  API = 'api',
  ANY = '*'
}

/**
 * Action type enum
 */
export enum ActionType {
  CREATE = 'create',
  READ = 'read',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  EXECUTE = 'execute',
  MANAGE = 'manage',
  ADMIN = 'admin',
  ANY = '*'
}

/**
 * Permission definition
 */
export interface Permission {
  /** Resource type */
  resource: ResourceType;
  /** Action */
  action: ActionType;
  /** Resource ID (optional, for specific resource access) */
  resourceId?: string;
  /** Conditions for access */
  conditions?: PermissionCondition[];
}

/**
 * Permission condition
 */
export interface PermissionCondition {
  /** Condition type */
  type: 'owner' | 'role' | 'attribute' | 'custom';
  /** Condition value */
  value: any;
  /** Condition operator */
  operator?: 'equals' | 'contains' | 'matches' | 'in';
}

/**
 * Role definition
 */
export interface Role {
  /** Role ID */
  id: string;
  /** Role name */
  name: string;
  /** Role description */
  description?: string;
  /** Permissions assigned to this role */
  permissions: Permission[];
  /** Is this a system role */
  system?: boolean;
}

/**
 * Authorization request context
 */
export interface AuthContext {
  /** User ID */
  userId: string;
  /** User roles */
  roles: string[];
  /** User permissions */
  permissions: Permission[];
  /** Resource type */
  resourceType: ResourceType;
  /** Resource ID */
  resourceId?: string;
  /** Action being performed */
  action: ActionType;
  /** Request IP */
  ip?: string;
  /** Additional context */
  extra?: Record<string, any>;
}

/**
 * Authorization result
 */
export interface AuthzResult {
  /** Whether access is granted */
  granted: boolean;
  /** Error message if denied */
  error?: string;
  /** Error code */
  errorCode?: string;
  /** Required permissions */
  requiredPermissions?: Permission[];
}

/**
 * Gateway request with user
 */
export interface GatewayRequest {
  /** Authenticated user */
  user?: AuthUser;
  /** Request path */
  path?: string;
  /** Request method */
  method?: string;
  /** Request headers */
  headers?: Record<string, string>;
  /** Request body */
  body?: any;
  /** Query parameters */
  query?: Record<string, string>;
  /** Client IP */
  ip?: string;
}

/**
 * Gateway response
 */
export interface GatewayResponse {
  /** Status code */
  statusCode: number;
  /** Response body */
  body: any;
  /** Response headers */
  headers?: Record<string, string>;
}

/**
 * Next function type
 */
export type NextFunction = () => Promise<GatewayResponse>;

/**
 * Middleware function type
 */
export type MiddlewareFunction = (
  req: GatewayRequest,
  next: NextFunction
) => Promise<GatewayResponse>;

/**
 * Role store interface
 */
interface IRoleStore {
  /** Get role by ID */
  getRole(roleId: string): Promise<Role | undefined>;
  /** Get all roles */
  getAllRoles(): Promise<Role[]>;
  /** Add role */
  addRole(role: Role): Promise<void>;
  /** Remove role */
  removeRole(roleId: string): Promise<boolean>;
}

/**
 * In-memory role store implementation
 */
class InMemoryRoleStore implements IRoleStore {
  private roles: Map<string, Role> = new Map();

  async getRole(roleId: string): Promise<Role | undefined> {
    return this.roles.get(roleId);
  }

  async getAllRoles(): Promise<Role[]> {
    return Array.from(this.roles.values());
  }

  async addRole(role: Role): Promise<void> {
    this.roles.set(role.id, role);
  }

  async removeRole(roleId: string): Promise<boolean> {
    return this.roles.delete(roleId);
  }

  /**
   * Initialize with default roles
   */
  initializeDefaultRoles(): void {
    const adminRole: Role = {
      id: 'admin',
      name: 'Administrator',
      description: 'Full system access',
      system: true,
      permissions: [
        { resource: ResourceType.ANY, action: ActionType.ANY }
      ]
    };

    const userRole: Role = {
      id: 'user',
      name: 'User',
      description: 'Standard user access',
      system: true,
      permissions: [
        { resource: ResourceType.USER, action: ActionType.READ, conditions: [{ type: 'owner', value: 'userId' }] },
        { resource: ResourceType.AGENT, action: ActionType.READ },
        { resource: ResourceType.AGENT, action: ActionType.CREATE },
        { resource: ResourceType.TASK, action: ActionType.READ },
        { resource: ResourceType.TASK, action: ActionType.CREATE },
        { resource: ResourceType.MESSAGE, action: ActionType.CREATE },
        { resource: ResourceType.MESSAGE, action: ActionType.READ },
        { resource: ResourceType.FILE, action: ActionType.READ },
        { resource: ResourceType.FILE, action: ActionType.CREATE }
      ]
    };

    const guestRole: Role = {
      id: 'guest',
      name: 'Guest',
      description: 'Read-only guest access',
      system: true,
      permissions: [
        { resource: ResourceType.AGENT, action: ActionType.READ },
        { resource: ResourceType.TASK, action: ActionType.READ },
        { resource: ResourceType.MESSAGE, action: ActionType.READ }
      ]
    };

    this.roles.set('admin', adminRole);
    this.roles.set('user', userRole);
    this.roles.set('guest', guestRole);
  }
}

/**
 * Permission checker
 */
class PermissionChecker {
  private roleStore: IRoleStore;

  constructor(roleStore: IRoleStore) {
    this.roleStore = roleStore;
  }

  /**
   * Check if user has permission
   */
  async checkPermission(context: AuthContext): Promise<AuthzResult> {
    try {
      // Check for wildcard permission (admin access)
      const hasWildcard = await this.checkWildcardPermission(context);
      if (hasWildcard) {
        return { granted: true };
      }

      // Get user's roles and collect permissions
      const userPermissions = await this.collectUserPermissions(context);

      // Check each permission
      for (const permission of userPermissions) {
        if (await this.matchesPermission(permission, context)) {
          return { granted: true };
        }
      }

      // No matching permission found
      return {
        granted: false,
        error: 'Access denied: insufficient permissions',
        errorCode: 'PERMISSION_DENIED',
        requiredPermissions: userPermissions
      };
    } catch (error) {
      return {
        granted: false,
        error: error instanceof Error ? error.message : 'Authorization check failed',
        errorCode: 'AUTHZ_ERROR'
      };
    }
  }

  /**
   * Check for wildcard (admin) permission
   */
  private async checkWildcardPermission(context: AuthContext): Promise<boolean> {
    for (const roleId of context.roles) {
      const role = await this.roleStore.getRole(roleId);
      if (role) {
        for (const permission of role.permissions) {
          if (
            permission.resource === ResourceType.ANY &&
            permission.action === ActionType.ANY
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Collect all permissions from user's roles
   */
  private async collectUserPermissions(context: AuthContext): Promise<Permission[]> {
    const permissions: Permission[] = [];

    for (const roleId of context.roles) {
      const role = await this.roleStore.getRole(roleId);
      if (role) {
        permissions.push(...role.permissions);
      }
    }

    return permissions;
  }

  /**
   * Check if permission matches the context
   */
  private async matchesPermission(permission: Permission, context: AuthContext): Promise<boolean> {
    // Check resource type
    if (permission.resource !== ResourceType.ANY && permission.resource !== context.resourceType) {
      return false;
    }

    // Check action
    if (permission.action !== ActionType.ANY && permission.action !== context.action) {
      return false;
    }

    // Check resource ID if specified
    if (permission.resourceId && permission.resourceId !== context.resourceId) {
      return false;
    }

    // Check conditions
    if (permission.conditions && permission.conditions.length > 0) {
      return await this.checkConditions(permission.conditions, context);
    }

    return true;
  }

  /**
   * Check permission conditions
   */
  private async checkConditions(conditions: PermissionCondition[], context: AuthContext): Promise<boolean> {
    for (const condition of conditions) {
      let satisfied = false;

      switch (condition.type) {
        case 'owner':
          // Check if user is the owner
          satisfied = context.userId === String(condition.value);
          break;

        case 'role':
          // Check if user has the required role
          satisfied = context.roles.includes(String(condition.value));
          break;

        case 'attribute':
          // Check user attributes
          const attrValue = context.extra?.[condition.value];
          satisfied = attrValue !== undefined;
          break;

        case 'custom':
          // Custom condition (should be evaluated by caller)
          satisfied = true; // Placeholder
          break;
      }

      if (!satisfied) {
        return false;
      }
    }

    return true;
  }
}

/**
 * RBAC Middleware configuration
 */
export interface RBACMiddlewareConfig {
  /** Role store */
  roleStore?: IRoleStore;
  /** Whether to initialize default roles */
  initializeDefaultRoles?: boolean;
  /** Custom permission checker */
  permissionChecker?: PermissionChecker;
  /** Resource type extractor */
  resourceTypeExtractor?: (req: GatewayRequest) => ResourceType;
  /** Resource ID extractor */
  resourceIdExtractor?: (req: GatewayRequest) => string | undefined;
  /** Action extractor */
  actionExtractor?: (req: GatewayRequest) => ActionType;
}

/**
 * Default resource type extractor
 */
function defaultResourceTypeExtractor(req: GatewayRequest): ResourceType {
  const path = req.path || '';

  if (path.startsWith('/api/users')) return ResourceType.USER;
  if (path.startsWith('/api/agents')) return ResourceType.AGENT;
  if (path.startsWith('/api/tasks')) return ResourceType.TASK;
  if (path.startsWith('/api/messages')) return ResourceType.MESSAGE;
  if (path.startsWith('/api/files')) return ResourceType.FILE;
  if (path.startsWith('/api/workspaces')) return ResourceType.WORKSPACE;
  if (path.startsWith('/api/system')) return ResourceType.SYSTEM;

  return ResourceType.API;
}

/**
 * Default action extractor
 */
function defaultActionExtractor(req: GatewayRequest): ActionType {
  const method = req.method?.toUpperCase() || 'GET';

  switch (method) {
    case 'POST':
      return ActionType.CREATE;
    case 'GET':
      return ActionType.READ;
    case 'PUT':
    case 'PATCH':
      return ActionType.UPDATE;
    case 'DELETE':
      return ActionType.DELETE;
    default:
      return ActionType.READ;
  }
}

/**
 * Default resource ID extractor
 */
function defaultResourceIdExtractor(req: GatewayRequest): string | undefined {
  // Extract ID from URL path (e.g., /api/users/123)
  const path = req.path || '';
  const parts = path.split('/').filter(Boolean);

  if (parts.length >= 4) {
    // /api/resource/id
    return parts[3];
  }

  return undefined;
}

/**
 * API Gateway RBAC Middleware
 */
export class RBACMiddleware {
  private roleStore: IRoleStore;
  private permissionChecker: PermissionChecker;
  private resourceTypeExtractor: (req: GatewayRequest) => ResourceType;
  private resourceIdExtractor: (req: GatewayRequest) => string | undefined;
  private actionExtractor: (req: GatewayRequest) => ActionType;

  constructor(config: RBACMiddlewareConfig = {}) {
    // Initialize role store
    this.roleStore = config.roleStore || new InMemoryRoleStore();

    // Initialize default roles if requested
    if (config.initializeDefaultRoles !== false && this.roleStore instanceof InMemoryRoleStore) {
      (this.roleStore as InMemoryRoleStore).initializeDefaultRoles();
    }

    // Initialize permission checker
    this.permissionChecker = config.permissionChecker || new PermissionChecker(this.roleStore);

    // Set extractors
    this.resourceTypeExtractor = config.resourceTypeExtractor || defaultResourceTypeExtractor;
    this.resourceIdExtractor = config.resourceIdExtractor || defaultResourceIdExtractor;
    this.actionExtractor = config.actionExtractor || defaultActionExtractor;
  }

  /**
   * Create middleware function
   */
  createMiddleware(): MiddlewareFunction {
    return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
      try {
        // Check if user is authenticated
        if (!req.user) {
          return this.createErrorResponse(401, 'Authentication required', 'AUTH_REQUIRED');
        }

        // Extract authorization context
        const context = this.extractContext(req);

        // Check permission
        const result = await this.permissionChecker.checkPermission(context);

        if (!result.granted) {
          return this.createErrorResponse(
            403,
            result.error || 'Access denied',
            result.errorCode || 'ACCESS_DENIED'
          );
        }

        // Authorization successful, proceed
        return await next();
      } catch (error) {
        return this.createErrorResponse(
          500,
          error instanceof Error ? error.message : 'Authorization error',
          'AUTHZ_INTERNAL_ERROR'
        );
      }
    };
  }

  /**
   * Extract authorization context from request
   */
  private extractContext(req: GatewayRequest): AuthContext {
    return {
      userId: req.user!.id,
      roles: req.user!.roles,
      permissions: [], // Permissions are loaded from roles
      resourceType: this.resourceTypeExtractor(req),
      resourceId: this.resourceIdExtractor(req),
      action: this.actionExtractor(req),
      ip: req.ip,
      extra: req.user!.attributes
    };
  }

  /**
   * Create error response
   */
  private createErrorResponse(
    statusCode: number,
    message: string,
    errorCode: string
  ): GatewayResponse {
    return {
      statusCode,
      body: {
        error: message,
        errorCode,
        timestamp: new Date().toISOString()
      },
      headers: {
        'Content-Type': 'application/json'
      }
    };
  }

  /**
   * Get role store
   */
  getRoleStore(): IRoleStore {
    return this.roleStore;
  }

  /**
   * Add role
   */
  async addRole(role: Role): Promise<void> {
    await this.roleStore.addRole(role);
  }

  /**
   * Remove role
   */
  async removeRole(roleId: string): Promise<boolean> {
    return await this.roleStore.removeRole(roleId);
  }

  /**
   * Get all roles
   */
  async getAllRoles(): Promise<Role[]> {
    return await this.roleStore.getAllRoles();
  }
}

/**
 * Factory function to create RBAC middleware
 */
export function createRBACMiddleware(config?: RBACMiddlewareConfig): RBACMiddleware {
  return new RBACMiddleware(config);
}

/**
 * Create middleware that requires specific role
 */
export function requireRole(...roleIds: string[]): MiddlewareFunction {
  const middleware = new RBACMiddleware();

  return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
    if (!req.user) {
      return middleware['createErrorResponse'](401, 'Authentication required', 'AUTH_REQUIRED');
    }

    const hasRole = roleIds.some(roleId => req.user!.roles.includes(roleId));
    if (!hasRole) {
      return middleware['createErrorResponse'](
        403,
        `Required role: ${roleIds.join(' or ')}`,
        'ROLE_REQUIRED'
      );
    }

    return await next();
  };
}

/**
 * Create middleware that requires specific permission
 */
export function requirePermission(
  resource: ResourceType,
  action: ActionType
): MiddlewareFunction {
  const middleware = new RBACMiddleware();

  return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
    if (!req.user) {
      return middleware['createErrorResponse'](401, 'Authentication required', 'AUTH_REQUIRED');
    }

    const context: AuthContext = {
      userId: req.user.id,
      roles: req.user.roles,
      permissions: [],
      resourceType: resource,
      action: action,
      extra: req.user.attributes
    };

    const result = await middleware['permissionChecker'].checkPermission(context);

    if (!result.granted) {
      return middleware['createErrorResponse'](
        403,
        `Required permission: ${action}:${resource}`,
        'PERMISSION_REQUIRED'
      );
    }

    return await next();
  };
}
