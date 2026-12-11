// @ts-nocheck

/**
 * Agent-related type definitions
 */

/**
 * Role definition in the organization
 */
export interface Role {
  id: string;
  name: string;
  roleType?: RoleType;
  rolePrompt: string;
  promptTemplateId?: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt?: string;
  status: import('./global.js').RoleStatus;
  agentLoopId: import('../platform/services/llm/agent_loops/agent_loop.js').AgentLoopId;
  /** 角色绑定的 Agent（= 背后的模型服务 id）；为空时按旧的 loop 设置解析。 */
  agentId?: string | null;
  llmServiceId: string | null;
  toolGroups: string[] | null;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string | null;
}

export type RoleType =
  | 'coordinator'
  | 'worker'
  | 'researcher'
  | 'developer'
  | 'multimodal_worker'
  | 'reviewer'
  | 'assistant';

/**
 * Agent metadata stored in organization primitives
 */
export interface AgentMetadata {
  id: string;
  agentName?: string;
  roleId: string;
  parentAgentId: string;
  taskId?: string | null;
  createdAt: string;
  lastActiveAt: string;
  terminatedAt?: string;
  status: import('./global.js').AgentStatus;
  agentLoopId: import('../platform/services/llm/agent_loops/agent_loop.js').AgentLoopId;
  agentLoopServiceId: string | null;
}

/**
 * Termination record
 */
export interface TerminationRecord {
  agentId: string;
  terminatedBy: string;
  terminatedAt: string;
  reason: string | null;
}

/**
 * Contact entry for agent registry
 */
export interface ContactEntry {
  id: string;
  role?: string;
  source: string;
  addedAt?: string;
  description?: string;
  interfaceSpec?: Record<string, unknown>;
  introducedBy?: string;
}

/**
 * Contact registry type
 */
export type ContactRegistry = Record<string, ContactEntry[]>;

/**
 * Task brief for agent context
 */
export interface TaskBrief {
  taskId: string;
  objective: string;
  context?: string;
  constraints?: string[];
  deliverables?: string[];
}

/**
 * Agent runtime state
 */
export interface AgentRuntimeState {
  agentId: string;
  computeStatus: import('./global.js').AgentComputeStatus;
  queueDepth: number;
  conversationLength: number;
  lastActivityTime: number;
}

/**
 * Agent context for tool execution
 */
export interface AgentContext {
  agent: {
    id: string;
    roleId: string;
    roleName: string;
    parentAgentId: string | null;
    taskId?: string | null;
  } | null;
  runtime: RuntimeContext;
  currentMessage?: {
    from: string;
    payload: unknown;
    taskId?: string | null;
  } | null;
}

/**
 * Runtime context injected into agents
 */
export interface RuntimeContext {
  send: (to: string, payload: unknown, taskId?: string | null) => void;
  spawnAgent: (roleId: string, taskBrief?: TaskBrief) => Promise<string>;
  terminateAgent: (agentId: string, reason?: string) => Promise<boolean>;
  getToolDefinitions: () => ToolDefinition[];
  executeTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  getWorkspacePath: () => string | null;
  getDataDir: (dataDirId?: string) => string | null;
  getAllDataDirs: () => Array<{ id: string; name: string; path: string; description: string }>;
}

/**
 * Tool definition for LLM function calling
 */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters?: {
    type: 'object';
    properties: Record<
      string,
      {
        type: string;
        description?: string;
        enum?: string[];
        items?: unknown;
      }
    >;
    required?: string[];
  };
}

/**
 * Agent spawn input
 */
export interface SpawnAgentInput {
  roleId: string;
  parentAgentId?: string;
  taskId?: string;
  taskBrief?: TaskBrief;
}

/**
 * Agent status information
 */
export interface AgentStatusInfo {
  id: string;
  roleId: string;
  roleName: string;
  parentAgentId: string | null;
  status: import('./global.js').AgentStatus;
  queueDepth: number;
  conversationLength: number;
}

/**
 * Queue depth information
 */
export interface QueueDepthInfo {
  agentId: string;
  queueDepth: number;
}

/**
 * Organization state validation result
 */
export interface OrgStateValidationResult {
  valid: boolean;
  errors: string[];
  validRoles: Role[];
  validAgents: AgentMetadata[];
  validTerminations: TerminationRecord[];
  validContactRegistries: ContactRegistry;
  validRootTaskAgents: Array<[string, { id: string; roleId: string; roleName: string }]>;
  validRootTaskRoles: Array<[string, string]>;
  validAgentTaskBriefs: Array<{ agentId: string; brief: TaskBrief }>;
  validTaskWorkspaces: Array<[string, string]>;
  validAgentLastActivityTime: Array<[string, number]>;
  validAgentMetaById: Array<{ agentId: string; meta: AgentMetadata }>;
  validCrossTaskPermissions: CrossTaskPermission[];
  validCrossTaskPermissionRequests: CrossTaskPermissionRequest[];
}

/**
 * Organization state for persistence
 */
export interface OrgState {
  roles: Role[];
  agents: AgentMetadata[];
  terminations: TerminationRecord[];
  contactRegistries: ContactRegistry;
  rootTaskAgents: Array<[string, { id: string; roleId: string; roleName: string }]>;
  rootTaskRoles: Array<[string, string]>;
  agentTaskBriefs: Array<{ agentId: string; brief: TaskBrief }>;
  taskWorkspaces: Array<[string, string]>;
  agentLastActivityTime: Array<[string, number]>;
  agentMetaById: Array<{ agentId: string; meta: AgentMetadata }>;
  crossTaskPermissions: CrossTaskPermission[];
  crossTaskPermissionRequests: CrossTaskPermissionRequest[];
}

/**
 * Role creation input
 */
export interface CreateRoleInput {
  name: string;
  roleType?: RoleType;
  rolePrompt: string;
  promptTemplateId?: string;
  createdBy?: string;
  agentLoopId: import('../platform/services/llm/agent_loops/agent_loop.js').AgentLoopId;
  llmServiceId?: string;
  toolGroups?: string[];
}

/**
 * Role update input
 */
export interface UpdateRoleInput {
  roleType?: RoleType;
  rolePrompt?: string;
  promptTemplateId?: string | null;
  agentLoopId?: import('../platform/services/llm/agent_loops/agent_loop.js').AgentLoopId;
  llmServiceId?: string | null;
  toolGroups?: string[] | null;
}

/**
 * Role creation result
 */
export type RoleCreationResult = Role;

/**
 * Agent creation result
 */
export type AgentCreationResult = AgentMetadata;

/**
 * Role deletion result
 */
export interface RoleDeletionResult {
  roleId: string;
  deletedBy: string;
  deletedAt: string;
  reason: string | null;
  affectedAgents: string[];
  affectedRoles: string[];
}

/**
 * Termination result
 */
export type TerminationResult = TerminationRecord;

/**
 * 跨任务通信权限请求
 */
export interface CrossTaskPermissionRequest {
  /** 请求 ID */
  requestId: string;
  /** 请求者智能体 ID */
  requesterAgentId: string;
  /** 请求者任务 ID */
  requesterTaskId: string;
  /** 目标智能体 ID */
  targetAgentId: string;
  /** 目标任务 ID */
  targetTaskId: string;
  /** 请求原因 */
  reason: string;
  /** 期望的消息类型 */
  expectedMessageTypes?: string[];
  /** 请求状态 */
  status: 'pending' | 'approved' | 'denied' | 'expired';
  /** 请求时间 */
  requestedAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** 审批者 */
  approvedBy?: string;
  /** 审批时间 */
  approvedAt?: number;
  /** 拒绝原因 */
  denialReason?: string;
  /** 元数据 */
  metadata?: Record<string, unknown>;
}

/**
 * 跨任务通信权限
 */
export interface CrossTaskPermission {
  /** 权限 ID */
  permissionId: string;
  /** 授权者智能体 ID（目标任务中的智能体或 root） */
  grantorAgentId: string;
  /** 被授权者智能体 ID */
  grantedAgentId: string;
  /** 授权任务 ID（被授权者可以通信的任务） */
  targetTaskId: string;
  /** 允许的消息类型（空数组表示所有类型） */
  allowedMessageTypes: string[];
  /** 权限状态 */
  status: 'active' | 'revoked' | 'expired';
  /** 创建时间 */
  createdAt: number;
  /** 过期时间（0 表示永不过期） */
  expiresAt: number;
  /** 权限范围（单向或双向） */
  scope: 'unilateral' | 'bidirectional';
  /** 相关的请求 ID */
  relatedRequestId?: string;
  /** 元数据 */
  metadata?: Record<string, unknown>;
}

/**
 * 跨任务权限配置
 */
export interface CrossTaskPermissionConfig {
  /** 默认请求过期时间（秒） */
  defaultRequestExpiration: number;
  /** 每个智能体最大权限数量 */
  maxPermissionsPerAgent: number;
  /** 最大待审批请求数量 */
  maxPendingRequests: number;
  /** 清理间隔（毫秒） */
  cleanupInterval: number;
}

/**
 * 任务负责人信息
 */
export interface TaskOwnerInfo {
  /** 负责人智能体 ID */
  ownerAgentId: string;
  /** 负责人角色 ID */
  ownerRoleId: string;
  /** 负责人策略 */
  ownerStrategy: 'auto' | 'manual' | 'delegate';
}
