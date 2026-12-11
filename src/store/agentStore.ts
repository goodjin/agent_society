/**
 * Agent Store - Manages agent-related state
 */

import { create } from 'zustand';
import type { Agent, Role, AgentRuntimeState } from '../frontend/types/agent';

interface AgentState {
  // State
  agents: Agent[];
  roles: Role[];
  selectedAgentId: string | null;
  selectedRoleId: string | null;
  agentRuntimeStates: Map<string, AgentRuntimeState>;
  loading: boolean;
  error: string | null;

  // Actions
  setAgents: (agents: Agent[]) => void;
  setRoles: (roles: Role[]) => void;
  addAgent: (agent: Agent) => void;
  updateAgent: (agentId: string, updates: Partial<Agent>) => void;
  removeAgent: (agentId: string) => void;
  addRole: (role: Role) => void;
  updateRole: (roleId: string, updates: Partial<Role>) => void;
  removeRole: (roleId: string) => void;
  setSelectedAgent: (agentId: string | null) => void;
  setSelectedRole: (roleId: string | null) => void;
  setAgentRuntimeState: (agentId: string, state: AgentRuntimeState) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  clearError: () => void;
}

export const useAgentStore = create<AgentState>((set) => ({
  // Initial state
  agents: [],
  roles: [],
  selectedAgentId: null,
  selectedRoleId: null,
  agentRuntimeStates: new Map(),
  loading: false,
  error: null,

  // Actions
  setAgents: (agents) => set({ agents }),

  setRoles: (roles) => set({ roles }),

  addAgent: (agent) => set((state) => ({ agents: [...state.agents, agent] })),

  updateAgent: (agentId, updates) =>
    set((state) => ({
      agents: state.agents.map((agent) =>
        agent.id === agentId ? { ...agent, ...updates } : agent
      ),
    })),

  removeAgent: (agentId) =>
    set((state) => ({
      agents: state.agents.filter((agent) => agent.id !== agentId),
      selectedAgentId: state.selectedAgentId === agentId ? null : state.selectedAgentId,
    })),

  addRole: (role) => set((state) => ({ roles: [...state.roles, role] })),

  updateRole: (roleId, updates) =>
    set((state) => ({
      roles: state.roles.map((role) =>
        role.id === roleId ? { ...role, ...updates } : role
      ),
    })),

  removeRole: (roleId) =>
    set((state) => ({
      roles: state.roles.filter((role) => role.id !== roleId),
      selectedRoleId: state.selectedRoleId === roleId ? null : state.selectedRoleId,
    })),

  setSelectedAgent: (agentId) => set({ selectedAgentId: agentId }),

  setSelectedRole: (roleId) => set({ selectedRoleId: roleId }),

  setAgentRuntimeState: (agentId, runtimeState) =>
    set((state) => ({
      agentRuntimeStates: new Map(state.agentRuntimeStates).set(agentId, runtimeState),
    })),

  setLoading: (loading) => set({ loading }),

  setError: (error) => set({ error }),

  clearError: () => set({ error: null }),
}));
