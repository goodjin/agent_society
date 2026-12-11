/**
 * Agent Service
 * Handles all agent-related API calls
 */

import { apiClient } from './api';
import type {
  Agent,
  Role,
  AgentStatusInfo,
  CreateRoleInput,
  UpdateRoleInput,
  SpawnAgentInput,
} from '../types';

/**
 * Agent service endpoints
 */
const AGENT_ENDPOINTS = {
  // Roles
  LIST_ROLES: '/roles',
  CREATE_ROLE: '/roles',
  GET_ROLE: (id: string) => `/roles/${id}`,
  UPDATE_ROLE: (id: string) => `/roles/${id}`,
  DELETE_ROLE: (id: string) => `/roles/${id}`,

  // Agents
  LIST_AGENTS: '/agents',
  GET_AGENT: (id: string) => `/agents/${id}`,
  SPAWN_AGENT: '/agents/spawn',
  TERMINATE_AGENT: (id: string) => `/agents/${id}/terminate`,
  GET_AGENT_STATUS: (id: string) => `/agents/${id}/status`,
};

/**
 * Get all roles
 */
export async function listRoles(): Promise<Role[]> {
  const response = await apiClient.get<{ roles: Role[] }>(AGENT_ENDPOINTS.LIST_ROLES);
  // Handle both wrapped response { roles: [...] } and direct array response
  if (!response.data) return [];
  if (Array.isArray(response.data)) return response.data as unknown as Role[];
  return response.data.roles || [];
}

/**
 * Get a single role by ID
 */
export async function getRole(roleId: string): Promise<Role> {
  const response = await apiClient.get<Role>(AGENT_ENDPOINTS.GET_ROLE(roleId));
  return response.data as Role;
}

/**
 * Create a new role
 */
export async function createRole(input: CreateRoleInput): Promise<Role> {
  const response = await apiClient.post<Role>(AGENT_ENDPOINTS.CREATE_ROLE, input);
  return response.data as Role;
}

/**
 * Update a role
 */
export async function updateRole(roleId: string, input: UpdateRoleInput): Promise<Role> {
  const response = await apiClient.put<Role>(AGENT_ENDPOINTS.UPDATE_ROLE(roleId), input);
  return response.data as Role;
}

/**
 * Delete a role
 */
export async function deleteRole(roleId: string): Promise<{ success: boolean }> {
  const response = await apiClient.delete<{ success: boolean }>(
    AGENT_ENDPOINTS.DELETE_ROLE(roleId)
  );
  return response.data as { success: boolean };
}

/**
 * Get all agents
 */
export async function listAgents(): Promise<Agent[]> {
  const response = await apiClient.get<{ agents: Agent[] }>(AGENT_ENDPOINTS.LIST_AGENTS);
  // Handle both wrapped response { agents: [...] } and direct array response
  if (!response.data) return [];
  if (Array.isArray(response.data)) return response.data as unknown as Agent[];
  return response.data.agents || [];
}

/**
 * Get a single agent by ID
 */
export async function getAgent(agentId: string): Promise<Agent> {
  const response = await apiClient.get<Agent>(AGENT_ENDPOINTS.GET_AGENT(agentId));
  return response.data as Agent;
}

/**
 * Spawn a new agent
 */
export async function spawnAgent(input: SpawnAgentInput): Promise<Agent> {
  const response = await apiClient.post<Agent>(AGENT_ENDPOINTS.SPAWN_AGENT, input);
  return response.data as Agent;
}

/**
 * Terminate an agent
 */
export async function terminateAgent(
  agentId: string,
  reason?: string
): Promise<{ success: boolean }> {
  const response = await apiClient.post<{ success: boolean }>(
    AGENT_ENDPOINTS.TERMINATE_AGENT(agentId),
    { reason }
  );
  return response.data as { success: boolean };
}

/**
 * Get agent status information
 */
export async function getAgentStatus(agentId: string): Promise<AgentStatusInfo> {
  const response = await apiClient.get<AgentStatusInfo>(
    AGENT_ENDPOINTS.GET_AGENT_STATUS(agentId)
  );
  return response.data as AgentStatusInfo;
}

/**
 * Agent service object
 */
export const agentService = {
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  listAgents,
  getAgent,
  spawnAgent,
  terminateAgent,
  getAgentStatus,
};
