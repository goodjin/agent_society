/**
 * RBAC 权限控制系统类型定义
 * @module security/rbac/types
 */

/**
 * 资源类型枚举
 */
export enum ResourceType {
  /** Agent 资源 */
  AGENT = 'agent',
  /** 对话资源 */
  CONVERSATION = 'conversation',
  /** 工件资源 */
  ARTIFACT = 'artifact',
  /** 任务资源 */
  TASK = 'task',
  /** 工作空间资源 */
  WORKSPACE = 'workspace',
  /** 系统配置资源 */
  SYSTEM_CONFIG = 'system_config',
  /** 用户资源 */
  USER = 'user',
  /** 角色资源 */
  ROLE = 'role',
  /** 策略资源 */
  POLICY = 'policy',
  /** 自定义资源 */
  CUSTOM = 'custom'
}

/**
 * 操作类型枚举
 */
export enum ActionType {
  /** 创建操作 */
  CREATE = 'create',
  /** 读取操作 */
  READ = 'read',
  /** 更新操作 */
  UPDATE = 'update',
  /** 删除操作 */
  DELETE = 'delete',
  /** 列表操作 */
  LIST = 'list',
  /** 执行操作 */
  EXECUTE = 'execute',
  /** 管理操作 */
  MANAGE = 'manage',
  /** 授权操作 */
  GRANT = 'grant',
  /** 撤销操作 */
  REVOKE = 'revoke',
  /** 自定义操作 */
  CUSTOM = 'custom'
}

/**
 * 策略条件接口
 */
export interface PolicyCondition {
  /** 条件类型 */
  type: 'time' | 'ip' | 'attribute' | 'custom';
  /** 条件操作符 */
  operator: 'eq' | 'ne' | 'gt' | 'lt' | 'gte' | 'lte' | 'in' | 'not_in' | 'contains' | 'not_contains';
  /** 条件值 */
  value: any;
  /** 条件字段 */
  field?: string;
  /** 条件描述 */
  description?: string;
}

/**
 * 权限接口
 */
export interface Permission {
  /** 权限 ID */
  id: string;
  /** 资源类型 */
  resourceType: ResourceType;
  /** 资源 ID（可选，* 表示所有资源） */
  resourceId?: string;
  /** 允许的操作 */
  actions: ActionType[];
  /** 策略条件 */
  conditions?: PolicyCondition[];
  /** 权限描述 */
  description?: string;
  /** 是否启用 */
  enabled: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 元数据 */
  metadata?: Record<string, any>;
}

/**
 * 角色接口
 */
export interface Role {
  /** 角色 ID */
  id: string;
  /** 角色名称 */
  name: string;
  /** 角色描述 */
  description?: string;
  /** 权限列表 */
  permissions: Permission[];
  /** 继承的角色 ID 列表 */
  inheritsFrom?: string[];
  /** 是否为系统角色 */
  isSystem: boolean;
  /** 是否启用 */
  enabled: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 创建者 ID */
  createdBy?: string;
  /** 元数据 */
  metadata?: Record<string, any>;
}

/**
 * 用户角色分配接口
 */
export interface UserRoleAssignment {
  /** 分配 ID */
  id: string;
  /** 用户 ID */
  userId: string;
  /** 角色 ID */
  roleId: string;
  /** 分配时间 */
  assignedAt: number;
  /** 过期时间（可选） */
  expiresAt?: number;
  /** 分配者 ID */
  assignedBy: string;
  /** 是否启用 */
  enabled: boolean;
  /** 委托信息（如果是由其他用户委托的） */
  delegatedBy?: string;
  /** 委托过期时间 */
  delegatedExpiresAt?: number;
}

/**
 * 策略效果枚举
 */
export enum PolicyEffect {
  /** 允许 */
  ALLOW = 'allow',
  /** 拒绝 */
  DENY = 'deny'
}

/**
 * 策略组合算法枚举
 */
export enum PolicyCombination {
  /** 拒绝优先（任何拒绝都生效） */
  DENY_OVERRIDES = 'deny_overrides',
  /** 允许优先（任何允许都生效） */
  ALLOW_OVERRIDES = 'allow_overrides',
  /** 首个生效（第一个匹配的策略生效） */
  FIRST_APPLICABLE = 'first_applicable',
  /** 全部允许（只有所有策略都允许才生效） */
  PERMIT_OVERRIDES = 'permit_overrides'
}

/**
 * 访问策略接口
 */
export interface AccessPolicy {
  /** 策略 ID */
  id: string;
  /** 策略名称 */
  name: string;
  /** 策略描述 */
  description?: string;
  /** 策略效果 */
  effect: PolicyEffect;
  /** 主体（用户、角色等） */
  principals: {
    /** 用户 ID 列表 */
    users?: string[];
    /** 角色 ID 列表 */
    roles?: string[];
  };
  /** 资源 */
  resources: {
    /** 资源类型 */
    type: ResourceType;
    /** 资源 ID 列表（可选） */
    ids?: string[];
    /** 资源属性过滤 */
    attributes?: Record<string, any>;
  };
  /** 操作 */
  actions: ActionType[];
  /** 策略条件 */
  conditions?: PolicyCondition[];
  /** 策略优先级（数字越大优先级越高） */
  priority: number;
  /** 是否启用 */
  enabled: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 创建者 ID */
  createdBy?: string;
}

/**
 * 访问请求接口
 */
export interface AccessRequest {
  /** 请求 ID */
  requestId: string;
  /** 用户 ID */
  userId: string;
  /** 用户角色 */
  roles: string[];
  /** 资源类型 */
  resourceType: ResourceType;
  /** 资源 ID */
  resourceId: string;
  /** 操作 */
  action: ActionType;
  /** 请求上下文 */
  context: {
    /** IP 地址 */
    ipAddress?: string;
    /** 时间戳 */
    timestamp: number;
    /** 用户代理 */
    userAgent?: string;
    /** 额外上下文 */
    extra?: Record<string, any>;
  };
}

/**
 * 访问决策接口
 */
export interface AccessDecision {
  /** 是否允许 */
  allowed: boolean;
  /** 决策理由 */
  reason: string;
  /** 匹配的策略 */
  matchedPolicies: {
    /** 策略 ID */
    policyId: string;
    /** 策略名称 */
    policyName: string;
    /** 策略效果 */
    effect: PolicyEffect;
  }[];
  /** 决策时间 */
  decidedAt: number;
  /** 决策耗时（毫秒） */
  duration: number;
}

/**
 * 审计事件类型枚举
 */
export enum AuditEventType {
  /** 权限检查 */
  PERMISSION_CHECK = 'permission_check',
  /** 角色分配 */
  ROLE_ASSIGN = 'role_assign',
  /** 角色撤销 */
  ROLE_REVOKE = 'role_revoke',
  /** 权限授予 */
  PERMISSION_GRANT = 'permission_grant',
  /** 权限撤销 */
  PERMISSION_REVOKE = 'permission_revoke',
  /** 策略创建 */
  POLICY_CREATE = 'policy_create',
  /** 策略更新 */
  POLICY_UPDATE = 'policy_update',
  /** 策略删除 */
  POLICY_DELETE = 'policy_delete',
  /** 角色创建 */
  ROLE_CREATE = 'role_create',
  /** 角色更新 */
  ROLE_UPDATE = 'role_update',
  /** 角色删除 */
  ROLE_DELETE = 'role_delete'
}

/**
 * 审计事件接口
 */
export interface AuditEvent {
  /** 事件 ID */
  id: string;
  /** 事件类型 */
  type: AuditEventType;
  /** 用户 ID */
  userId: string;
  /** 目标用户 ID（如果操作针对其他用户） */
  targetUserId?: string;
  /** 操作的资源 */
  resource: {
    /** 资源类型 */
    type: ResourceType;
    /** 资源 ID */
    id: string;
  };
  /** 操作 */
  action: ActionType;
  /** 是否成功 */
  success: boolean;
  /** 错误信息（如果失败） */
  error?: string;
  /** IP 地址 */
  ipAddress?: string;
  /** 时间戳 */
  timestamp: number;
  /** 额外数据 */
  metadata?: Record<string, any>;
}

/**
 * RBAC 配置接口
 */
export interface RBACConfig {
  /** 是否启用权限缓存 */
  enableCache: boolean;
  /** 缓存过期时间（秒） */
  cacheExpiration: number;
  /** 策略组合算法 */
  policyCombination: PolicyCombination;
  /** 是否启用审计日志 */
  enableAudit: boolean;
  /** 审计日志保留时间（天） */
  auditRetentionDays: number;
  /** 是否启用权限委托 */
  enableDelegation: boolean;
  /** 委托最大过期时间（秒） */
  maxDelegationExpiration: number;
  /** 默认拒绝未授权访问 */
  defaultDeny: boolean;
}

/**
 * 权限缓存条目接口
 */
export interface PermissionCacheEntry {
  /** 缓存键 */
  key: string;
  /** 是否允许 */
  allowed: boolean;
  /** 过期时间 */
  expiresAt: number;
  /** 决策信息 */
  decision: AccessDecision;
}

/**
 * 合规报告类型枚举
 */
export enum ComplianceReportType {
  /** 权限概览 */
  PERMISSIONS_OVERVIEW = 'permissions_overview',
  /** 角色分配 */
  ROLE_ASSIGNMENTS = 'role_assignments',
  /** 访问历史 */
  ACCESS_HISTORY = 'access_history',
  /** 策略违规 */
  POLICY_VIOLATIONS = 'policy_violations'
}

/**
 * 合规报告接口
 */
export interface ComplianceReport {
  /** 报告 ID */
  id: string;
  /** 报告类型 */
  type: ComplianceReportType;
  /** 报告标题 */
  title: string;
  /** 报告描述 */
  description?: string;
  /** 报告数据 */
  data: Record<string, any>;
  /** 生成时间 */
  generatedAt: number;
  /** 生成者 ID */
  generatedBy: string;
  /** 时间范围 */
  timeRange: {
    /** 开始时间 */
    start: number;
    /** 结束时间 */
    end: number;
  };
}
