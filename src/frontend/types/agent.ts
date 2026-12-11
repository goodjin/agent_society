/**
 * Agent-related type definitions for frontend
 */

import type { AgentStatus, AgentComputeStatus } from '../../types';

/**
 * Role definition
 */
export interface Role {
  id: string;
  name: string;
  roleType?: RoleType;
  rolePrompt: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt?: string;
  status: 'active' | 'deleted';
  llmServiceId: string | null;
  toolGroups: string[] | null;
  effectiveToolGroups?: string[];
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
 * Agent metadata
 */
export interface Agent {
  id: string;
  roleId: string;
  parentAgentId: string;
  taskId?: string | null;
  createdAt: string;
  lastActiveAt: string;
  terminatedAt?: string;
  status: AgentStatus;
}

/**
 * Agent runtime state
 */
export interface AgentRuntimeState {
  agentId: string;
  computeStatus: AgentComputeStatus;
  queueDepth: number;
  conversationLength: number;
  lastActivityTime: number;
}

/**
 * Agent status information
 */
export interface AgentStatusInfo {
  id: string;
  roleId: string;
  roleName: string;
  parentAgentId: string | null;
  status: AgentStatus;
  queueDepth: number;
  conversationLength: number;
}

/**
 * Contact entry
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
 * Task brief
 */
export interface TaskBrief {
  taskId: string;
  objective: string;
  context?: string;
  constraints?: string[];
  deliverables?: string[];
}

/**
 * Role creation input
 */
export interface CreateRoleInput {
  name: string;
  roleType?: RoleType;
  rolePrompt: string;
  createdBy?: string;
  llmServiceId?: string;
  toolGroups?: string[];
}

/**
 * Role update input
 */
export interface UpdateRoleInput {
  roleType?: RoleType;
  rolePrompt?: string;
  llmServiceId?: string | null;
  toolGroups?: string[] | null;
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
