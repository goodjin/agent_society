/**
 * 审计日志系统类型定义
 * @module security/audit/types
 */

/**
 * 审计事件类别枚举
 */
export enum AuditCategory {
  /** 认证事件 */
  AUTH = 'auth',
  /** 授权事件 */
  RBAC = 'rbac',
  /** 数据访问事件 */
  DATA = 'data',
  /** 系统事件 */
  SYSTEM = 'system',
  /** 网络事件 */
  NETWORK = 'network',
  /** 配置变更事件 */
  CONFIG = 'config',
  /** 性能事件 */
  PERFORMANCE = 'performance'
}

/**
 * 审计事件类型枚举
 */
export enum AuditEventType {
  // ========== 认证事件 ==========
  /** 用户登录 */
  AUTH_LOGIN = 'auth.login',
  /** 用户登出 */
  AUTH_LOGOUT = 'auth.logout',
  /** 认证失败 */
  AUTH_FAILURE = 'auth.failure',
  /** Token 刷新 */
  AUTH_TOKEN_REFRESH = 'auth.token_refresh',
  /** Token 撤销 */
  AUTH_TOKEN_REVOKE = 'auth.token_revoke',
  /** 多因素认证启用 */
  AUTH_MFA_ENABLED = 'auth.mfa_enabled',
  /** 多因素认证禁用 */
  AUTH_MFA_DISABLED = 'auth.mfa_disabled',
  /** 会话创建 */
  AUTH_SESSION_CREATE = 'auth.session_create',
  /** 会话销毁 */
  AUTH_SESSION_DESTROY = 'auth.session_destroy',
  /** 会话劫持检测 */
  AUTH_SESSION_HIJACK = 'auth.session_hijack',

  // ========== 授权事件 ==========
  /** 权限检查 */
  RBAC_PERMISSION_CHECK = 'rbac.permission_check',
  /** 权限授予 */
  RBAC_PERMISSION_GRANT = 'rbac.permission_grant',
  /** 权限撤销 */
  RBAC_PERMISSION_REVOKE = 'rbac.permission_revoke',
  /** 角色分配 */
  RBAC_ROLE_ASSIGN = 'rbac.role_assign',
  /** 角色撤销 */
  RBAC_ROLE_REVOKE = 'rbac.role_revoke',
  /** 角色创建 */
  RBAC_ROLE_CREATE = 'rbac.role_create',
  /** 角色更新 */
  RBAC_ROLE_UPDATE = 'rbac.role_update',
  /** 角色删除 */
  RBAC_ROLE_DELETE = 'rbac.role_delete',
  /** 策略创建 */
  RBAC_POLICY_CREATE = 'rbac.policy_create',
  /** 策略更新 */
  RBAC_POLICY_UPDATE = 'rbac.policy_update',
  /** 策略删除 */
  RBAC_POLICY_DELETE = 'rbac.policy_delete',
  /** 策略违规 */
  RBAC_POLICY_VIOLATION = 'rbac.policy_violation',

  // ========== 数据访问事件 ==========
  /** 数据读取 */
  DATA_READ = 'data.read',
  /** 数据写入 */
  DATA_WRITE = 'data.write',
  /** 数据删除 */
  DATA_DELETE = 'data.delete',
  /** 数据导出 */
  DATA_EXPORT = 'data.export',
  /** 数据导入 */
  DATA_IMPORT = 'data.import',
  /** 敏感数据访问 */
  DATA_SENSITIVE_ACCESS = 'data.sensitive_access',
  /** 批量数据访问 */
  DATA_BULK_ACCESS = 'data.bulk_access',

  // ========== 系统事件 ==========
  /** 系统启动 */
  SYSTEM_STARTUP = 'system.startup',
  /** 系统关闭 */
  SYSTEM_SHUTDOWN = 'system.shutdown',
  /** 配置变更 */
  SYSTEM_CONFIG_CHANGE = 'system.config_change',
  /** 服务启动 */
  SYSTEM_SERVICE_START = 'system.service_start',
  /** 服务停止 */
  SYSTEM_SERVICE_STOP = 'system.service_stop',
  /** 服务重启 */
  SYSTEM_SERVICE_RESTART = 'system.service_restart',
  /** 系统错误 */
  SYSTEM_ERROR = 'system.error',
  /** 系统警告 */
  SYSTEM_WARNING = 'system.warning',

  // ========== 网络事件 ==========
  /** API 调用 */
  NETWORK_API_CALL = 'network.api_call',
  /** 网络请求被拒绝 */
  NETWORK_REQUEST_DENIED = 'network.request_denied',
  /** 速率限制触发 */
  NETWORK_RATE_LIMIT = 'network.rate_limit',
  /** 可疑 IP 检测 */
  NETWORK_SUSPICIOUS_IP = 'network.suspicious_ip',
  /** DDoS 攻击检测 */
  NETWORK_DDoS_DETECTED = 'network.ddos_detected',

  // ========== 配置变更事件 ==========
  /** 全局配置变更 */
  CONFIG_GLOBAL_CHANGE = 'config.global_change',
  /** 用户配置变更 */
  CONFIG_USER_CHANGE = 'config.user_change',
  /** 服务配置变更 */
  CONFIG_SERVICE_CHANGE = 'config.service_change',

  // ========== 性能事件 ==========
  /** 性能下降检测 */
  PERFORMANCE_DEGRADATION = 'performance.degradation',
  /** 资源耗尽 */
  PERFORMANCE_RESOURCE_EXHAUSTION = 'performance.resource_exhaustion',
  /** 慢查询检测 */
  PERFORMANCE_SLOW_QUERY = 'performance.slow_query'
}

/**
 * 审计事件接口
 */
export interface AuditEvent {
  /** 事件唯一 ID */
  eventId: string;
  /** 事件类型 */
  eventType: AuditEventType;
  /** 事件类别 */
  category: AuditCategory;

  // ========== 操作者信息 ==========
  /** 操作者信息 */
  actor: {
    /** 用户 ID（如果适用） */
    userId?: string;
    /** Agent ID（如果适用） */
    agentId?: string;
    /** 服务 ID（如果适用） */
    serviceId?: string;
    /** 操作者类型 */
    actorType: 'user' | 'agent' | 'service' | 'system';
    /** IP 地址 */
    ipAddress?: string;
    /** User Agent */
    userAgent?: string;
    /** 会话 ID */
    sessionId?: string;
    /** 请求 ID */
    requestId?: string;
  };

  // ========== 操作详情 ==========
  /** 操作动作 */
  action: string;
  /** 目标资源 */
  resource: {
    /** 资源类型 */
    type: string;
    /** 资源 ID */
    id?: string;
    /** 资源名称（可选） */
    name?: string;
    /** 资源路径（可选） */
    path?: string;
  };
  /** 操作结果 */
  result: 'success' | 'failure';
  /** 失败原因（如果失败） */
  reason?: string;
  /** 错误代码（如果失败） */
  errorCode?: string;
  /** 错误堆栈（如果失败） */
  errorStack?: string;

  // ========== 时间信息 ==========
  /** 事件时间戳 */
  timestamp: Date;
  /** 事件开始时间（用于耗时计算） */
  startTime?: Date;
  /** 事件结束时间（用于耗时计算） */
  endTime?: Date;
  /** 事件耗时（毫秒） */
  duration?: number;

  // ========== 上下文信息 ==========
  /** 额外上下文 */
  context?: Record<string, any>;

  // ========== 风险评估 ==========
  /** 风险级别 */
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  /** 是否需要进一步调查 */
  requiresInvestigation: boolean;
  /** 相关事件 ID（关联事件） */
  relatedEventIds?: string[];
}

/**
 * 审计事件丰富器接口
 */
export interface AuditEventEnricher {
  /** 丰富器名称 */
  name: string;
  /** 丰富事件 */
  enrich(event: AuditEvent): Promise<Partial<AuditEvent>>;
}

/**
 * 审计事件规范化器接口
 */
export interface AuditEventNormalizer {
  /** 规范化器名称 */
  name: string;
  /** 规范化事件 */
  normalize(event: Partial<AuditEvent>): AuditEvent;
}

/**
 * 审计事件收集器配置
 */
export interface AuditCollectorConfig {
  /** 是否启用 */
  enabled?: boolean;
  /** 是否异步收集 */
  async?: boolean;
  /** 批量大小（异步模式） */
  batchSize?: number;
  /** 批量超时（毫秒） */
  batchTimeout?: number;
  /** 是否启用事件丰富 */
  enableEnrichment?: boolean;
  /** 是否启用事件规范化 */
  enableNormalization?: boolean;
  /** 是否启用风险评分 */
  enableRiskScoring?: boolean;
  /** 事件保留天数 */
  retentionDays?: number;
}

/**
 * 风险评分配置
 */
export interface RiskScoreConfig {
  /** 基础分数（默认为 0） */
  baseScore?: number;
  /** 认证失败权重 */
  authFailureWeight?: number;
  /** 权限拒绝权重 */
  permissionDeniedWeight?: number;
  /** 敏感资源访问权重 */
  sensitiveResourceWeight?: number;
  /** 异常位置权重 */
  unusualLocationWeight?: number;
  /** 异常时间权重 */
  unusualTimeWeight?: number;
  /** 批量操作权重 */
  bulkOperationWeight?: number;
}

/**
 * 审计统计信息
 */
export interface AuditStatistics {
  /** 总事件数 */
  totalEvents: number;
  /** 成功事件数 */
  successEvents: number;
  /** 失败事件数 */
  failureEvents: number;
  /** 按类别统计 */
  byCategory: Record<AuditCategory, number>;
  /** 按类型统计 */
  byType: Record<string, number>;
  /** 按风险级别统计 */
  byRiskLevel: Record<string, number>;
  /** 按操作者统计 */
  byActor: Record<string, number>;
  /** 按资源统计 */
  byResource: Record<string, number>;
}

/**
 * 事件查询条件接口
 */
export interface EventQuery {
  /** 事件类型列表 */
  eventTypes?: AuditEventType[];
  /** 事件类别 */
  category?: AuditCategory;
  /** 用户 ID */
  userId?: string;
  /** Agent ID */
  agentId?: string;
  /** 服务 ID */
  serviceId?: string;
  /** 操作者类型 */
  actorType?: string;
  /** IP 地址 */
  ipAddress?: string;
  /** 资源类型 */
  resourceType?: string;
  /** 资源 ID */
  resourceId?: string;
  /** 操作结果 */
  result?: 'success' | 'failure';
  /** 风险级别 */
  riskLevel?: string;
  /** 开始时间 */
  startTime?: Date;
  /** 结束时间 */
  endTime?: Date;
  /** 关键词搜索 */
  keyword?: string;
  /** 是否需要调查 */
  requiresInvestigation?: boolean;
  /** 限制数量 */
  limit?: number;
  /** 偏移量 */
  offset?: number;
  /** 排序字段 */
  sortBy?: 'timestamp' | 'duration' | 'riskLevel';
  /** 排序顺序 */
  sortOrder?: 'asc' | 'desc';
}
