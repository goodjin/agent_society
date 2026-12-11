/**
 * RBAC 角色管理器
 * @module security/rbac/role_manager
 */

import {
  Role,
  Permission,
  UserRoleAssignment,
  ResourceType,
  ActionType,
  PolicyCondition
} from './types.js';

/**
 * 角色管理器配置接口
 */
export interface RoleManagerConfig {
  /** 是否启用缓存 */
  enableCache?: boolean;
  /** 最大继承深度 */
  maxInheritanceDepth?: number;
}

/**
 * 角色管理器类
 */
export class RoleManager {
  /** 角色存储 */
  private roles: Map<string, Role>;
  /** 用户角色分配存储 */
  private userRoles: Map<string, Set<string>>;
  /** 角色分配详情存储 */
  private roleAssignments: Map<string, UserRoleAssignment>;
  /** 配置 */
  private config: Required<RoleManagerConfig>;

  constructor(config: RoleManagerConfig = {}) {
    this.roles = new Map();
    this.userRoles = new Map();
    this.roleAssignments = new Map();
    this.config = {
      enableCache: config.enableCache ?? true,
      maxInheritanceDepth: config.maxInheritanceDepth ?? 5
    };

    // 初始化系统角色
    this.initializeSystemRoles();
  }

  /**
   * 初始化系统角色
   */
  private initializeSystemRoles(): void {
    // 超级管理员角色
    this.createRole({
      id: 'role:super_admin',
      name: 'Super Administrator',
      description: '拥有所有权限的超级管理员',
      permissions: this.createSuperAdminPermissions(),
      isSystem: true,
      enabled: true
    });

    // 管理员角色
    this.createRole({
      id: 'role:admin',
      name: 'Administrator',
      description: '系统管理员，拥有大部分管理权限',
      permissions: this.createAdminPermissions(),
      inheritsFrom: ['role:super_admin'],
      isSystem: true,
      enabled: true
    });

    // 用户角色
    this.createRole({
      id: 'role:user',
      name: 'User',
      description: '普通用户，拥有基本权限',
      permissions: this.createUserPermissions(),
      isSystem: true,
      enabled: true
    });

    // 访客角色
    this.createRole({
      id: 'role:guest',
      name: 'Guest',
      description: '访客用户，权限受限',
      permissions: this.createGuestPermissions(),
      isSystem: true,
      enabled: true
    });
  }

  /**
   * 创建超级管理员权限
   */
  private createSuperAdminPermissions(): Permission[] {
    return [
      {
        id: 'perm:super_admin:all',
        resourceType: ResourceType.AGENT,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.EXECUTE,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:conversation:all',
        resourceType: ResourceType.CONVERSATION,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:artifact:all',
        resourceType: ResourceType.ARTIFACT,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:task:all',
        resourceType: ResourceType.TASK,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.EXECUTE,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:workspace:all',
        resourceType: ResourceType.WORKSPACE,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:system_config:all',
        resourceType: ResourceType.SYSTEM_CONFIG,
        resourceId: '*',
        actions: [
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:user:all',
        resourceType: ResourceType.USER,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.MANAGE,
          ActionType.GRANT,
          ActionType.REVOKE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:role:all',
        resourceType: ResourceType.ROLE,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.MANAGE,
          ActionType.GRANT,
          ActionType.REVOKE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:super_admin:policy:all',
        resourceType: ResourceType.POLICY,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.MANAGE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ];
  }

  /**
   * 创建管理员权限
   */
  private createAdminPermissions(): Permission[] {
    return [
      {
        id: 'perm:admin:agent:manage',
        resourceType: ResourceType.AGENT,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.EXECUTE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:admin:conversation:manage',
        resourceType: ResourceType.CONVERSATION,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:admin:artifact:manage',
        resourceType: ResourceType.ARTIFACT,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:admin:task:manage',
        resourceType: ResourceType.TASK,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.EXECUTE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:admin:workspace:manage',
        resourceType: ResourceType.WORKSPACE,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:admin:user:manage',
        resourceType: ResourceType.USER,
        resourceId: '*',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.GRANT,
          ActionType.REVOKE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ];
  }

  /**
   * 创建普通用户权限
   */
  private createUserPermissions(): Permission[] {
    return [
      {
        id: 'perm:user:agent:own',
        resourceType: ResourceType.AGENT,
        resourceId: 'own',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.EXECUTE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:user:conversation:own',
        resourceType: ResourceType.CONVERSATION,
        resourceId: 'own',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:user:artifact:own',
        resourceType: ResourceType.ARTIFACT,
        resourceId: 'own',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:user:task:own',
        resourceType: ResourceType.TASK,
        resourceId: 'own',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST,
          ActionType.EXECUTE
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:user:workspace:own',
        resourceType: ResourceType.WORKSPACE,
        resourceId: 'own',
        actions: [
          ActionType.CREATE,
          ActionType.READ,
          ActionType.UPDATE,
          ActionType.DELETE,
          ActionType.LIST
        ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:user:profile:read',
        resourceType: ResourceType.USER,
        resourceId: 'self',
        actions: [ActionType.READ, ActionType.UPDATE],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ];
  }

  /**
   * 创建访客权限
   */
  private createGuestPermissions(): Permission[] {
    return [
      {
        id: 'perm:guest:agent:read',
        resourceType: ResourceType.AGENT,
        resourceId: 'public',
        actions: [ActionType.READ, ActionType.LIST],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:guest:conversation:read',
        resourceType: ResourceType.CONVERSATION,
        resourceId: 'public',
        actions: [ActionType.READ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'perm:guest:artifact:read',
        resourceType: ResourceType.ARTIFACT,
        resourceId: 'public',
        actions: [ActionType.READ],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ];
  }

  /**
   * 创建角色
   */
  createRole(roleData: Omit<Role, 'createdAt' | 'updatedAt'>): Role {
    const now = Date.now();
    const role: Role = {
      ...roleData,
      createdAt: now,
      updatedAt: now
    };

    this.roles.set(role.id, role);
    return role;
  }

  /**
   * 获取角色
   */
  getRole(roleId: string): Role | undefined {
    return this.roles.get(roleId);
  }

  /**
   * 获取所有角色
   */
  getAllRoles(): Role[] {
    return Array.from(this.roles.values());
  }

  /**
   * 更新角色
   */
  updateRole(roleId: string, updates: Partial<Omit<Role, 'id' | 'createdAt'>>): Role | null {
    const role = this.roles.get(roleId);
    if (!role) {
      return null;
    }

    // 系统角色不能修改核心属性
    if (role.isSystem && updates.isSystem) {
      throw new Error('Cannot modify system role core properties');
    }

    const updatedRole: Role = {
      ...role,
      ...updates,
      updatedAt: Date.now()
    };

    this.roles.set(roleId, updatedRole);
    return updatedRole;
  }

  /**
   * 删除角色
   */
  deleteRole(roleId: string): boolean {
    const role = this.roles.get(roleId);
    if (!role) {
      return false;
    }

    // 系统角色不能删除
    if (role.isSystem) {
      throw new Error('Cannot delete system role');
    }

    // 删除角色的所有用户分配
    for (const [userId, roleIds] of this.userRoles.entries()) {
      if (roleIds.has(roleId)) {
        roleIds.delete(roleId);
      }
    }

    return this.roles.delete(roleId);
  }

  /**
   * 为用户分配角色
   */
  assignRoleToUser(
    userId: string,
    roleId: string,
    assignedBy: string,
    options: {
      expiresAt?: number;
      delegatedBy?: string;
      delegatedExpiresAt?: number;
    } = {}
  ): UserRoleAssignment {
    // 检查角色是否存在
    const role = this.roles.get(roleId);
    if (!role) {
      throw new Error(`Role ${roleId} not found`);
    }

    // 检查角色是否启用
    if (!role.enabled) {
      throw new Error(`Role ${roleId} is disabled`);
    }

    // 获取或创建用户角色集合
    if (!this.userRoles.has(userId)) {
      this.userRoles.set(userId, new Set());
    }

    const userRoleSet = this.userRoles.get(userId)!;

    // 检查是否已分配
    if (userRoleSet.has(roleId)) {
      throw new Error(`User ${userId} already has role ${roleId}`);
    }

    // 创建角色分配
    const assignment: UserRoleAssignment = {
      id: `assignment:${userId}:${roleId}:${Date.now()}`,
      userId,
      roleId,
      assignedAt: Date.now(),
      expiresAt: options.expiresAt,
      assignedBy,
      enabled: true,
      delegatedBy: options.delegatedBy,
      delegatedExpiresAt: options.delegatedExpiresAt
    };

    // 存储分配
    userRoleSet.add(roleId);
    this.roleAssignments.set(assignment.id, assignment);

    return assignment;
  }

  /**
   * 从用户撤销角色
   */
  revokeRoleFromUser(userId: string, roleId: string, revokedBy: string): boolean {
    const userRoleSet = this.userRoles.get(userId);
    if (!userRoleSet || !userRoleSet.has(roleId)) {
      return false;
    }

    userRoleSet.delete(roleId);

    // 删除分配记录
    for (const [assignmentId, assignment] of this.roleAssignments.entries()) {
      if (assignment.userId === userId && assignment.roleId === roleId) {
        this.roleAssignments.delete(assignmentId);
      }
    }

    return true;
  }

  /**
   * 获取用户的角色
   */
  getUserRoles(userId: string): Role[] {
    const userRoleSet = this.userRoles.get(userId);
    if (!userRoleSet) {
      return [];
    }

    const roles: Role[] = [];
    const visited = new Set<string>();
    const visitQueue: string[] = Array.from(userRoleSet);

    while (visitQueue.length > 0) {
      const roleId = visitQueue.shift()!;
      if (visited.has(roleId)) {
        continue;
      }

      visited.add(roleId);
      const role = this.roles.get(roleId);
      if (role && role.enabled) {
        roles.push(role);
        // 添加继承的角色
        if (role.inheritsFrom) {
          visitQueue.push(...role.inheritsFrom);
        }
      }
    }

    return roles;
  }

  /**
   * 获取用户的角色 ID
   */
  getUserRoleIds(userId: string): string[] {
    const userRoleSet = this.userRoles.get(userId);
    return userRoleSet ? Array.from(userRoleSet) : [];
  }

  /**
   * 检查用户是否有指定角色
   */
  userHasRole(userId: string, roleId: string): boolean {
    const userRoleSet = this.userRoles.get(userId);
    return userRoleSet ? userRoleSet.has(roleId) : false;
  }

  /**
   * 添加权限到角色
   */
  addPermissionToRole(roleId: string, permission: Permission): boolean {
    const role = this.roles.get(roleId);
    if (!role) {
      return false;
    }

    // 检查权限是否已存在
    const exists = role.permissions.some(p => p.id === permission.id);
    if (exists) {
      return false;
    }

    role.permissions.push(permission);
    role.updatedAt = Date.now();
    return true;
  }

  /**
   * 从角色移除权限
   */
  removePermissionFromRole(roleId: string, permissionId: string): boolean {
    const role = this.roles.get(roleId);
    if (!role) {
      return false;
    }

    const initialLength = role.permissions.length;
    role.permissions = role.permissions.filter(p => p.id !== permissionId);

    if (role.permissions.length < initialLength) {
      role.updatedAt = Date.now();
      return true;
    }

    return false;
  }

  /**
   * 获取角色的所有权限（包括继承的权限）
   */
  getRolePermissions(roleId: string): Permission[] {
    const permissions: Permission[] = [];
    const visited = new Set<string>();

    const collectPermissions = (currentRoleId: string, depth: number): void => {
      if (visited.has(currentRoleId) || depth > this.config.maxInheritanceDepth) {
        return;
      }

      visited.add(currentRoleId);
      const role = this.roles.get(currentRoleId);
      if (role) {
        permissions.push(...role.permissions);
        if (role.inheritsFrom) {
          for (const inheritedRoleId of role.inheritsFrom) {
            collectPermissions(inheritedRoleId, depth + 1);
          }
        }
      }
    };

    collectPermissions(roleId, 0);
    return permissions;
  }

  /**
   * 获取用户的角色分配详情
   */
  getUserRoleAssignments(userId: string): UserRoleAssignment[] {
    const assignments: UserRoleAssignment[] = [];
    const userRoleSet = this.userRoles.get(userId);

    if (!userRoleSet) {
      return assignments;
    }

    for (const roleId of userRoleSet) {
      for (const assignment of this.roleAssignments.values()) {
        if (assignment.userId === userId && assignment.roleId === roleId) {
          // 检查是否过期
          if (assignment.expiresAt && assignment.expiresAt < Date.now()) {
            continue;
          }
          // 检查委托是否过期
          if (assignment.delegatedExpiresAt && assignment.delegatedExpiresAt < Date.now()) {
            continue;
          }
          assignments.push(assignment);
        }
      }
    }

    return assignments;
  }

  /**
   * 清理过期的角色分配
   */
  cleanupExpiredAssignments(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [assignmentId, assignment] of this.roleAssignments.entries()) {
      const expired = (assignment.expiresAt && assignment.expiresAt < now) ||
                     (assignment.delegatedExpiresAt && assignment.delegatedExpiresAt < now);

      if (expired) {
        const userRoleSet = this.userRoles.get(assignment.userId);
        if (userRoleSet) {
          userRoleSet.delete(assignment.roleId);
        }
        this.roleAssignments.delete(assignmentId);
        cleaned++;
      }
    }

    return cleaned;
  }
}

/**
 * 创建角色管理器
 */
export function createRoleManager(config?: RoleManagerConfig): RoleManager {
  return new RoleManager(config);
}
