import { useQuery } from '@tanstack/react-query';

export interface SystemConfig {
  apiBaseUrl: string;
  wsUrl: string;
  version: string;
  features: {
    websocket: boolean;
    monitoring: boolean;
    analytics: boolean;
  };
  limits: {
    maxAgents: number;
    maxTasks: number;
    maxArtifacts: number;
  };
}

export interface LLMConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface SecurityConfig {
  enableAuth: boolean;
  enableRBAC: boolean;
  enableEncryption: boolean;
  sessionTimeout: number;
}

/**
 * Hook for fetching system configuration
 */
export function useSystemConfig() {
  return useQuery({
    queryKey: ['system-config'],
    queryFn: async (): Promise<SystemConfig> => {
      const response = await fetch('/api/config/system');
      if (!response.ok) {
        throw new Error('Failed to fetch system configuration');
      }
      return response.json();
    },
    staleTime: 300000, // 5 minutes (config rarely changes)
  });
}

/**
 * Hook for fetching LLM configuration
 */
export function useLLMConfig() {
  return useQuery({
    queryKey: ['llm-config'],
    queryFn: async (): Promise<LLMConfig> => {
      const response = await fetch('/api/config/llm');
      if (!response.ok) {
        throw new Error('Failed to fetch LLM configuration');
      }
      return response.json();
    },
    staleTime: 300000, // 5 minutes
  });
}

/**
 * Hook for fetching security configuration
 */
export function useSecurityConfig() {
  return useQuery({
    queryKey: ['security-config'],
    queryFn: async (): Promise<SecurityConfig> => {
      const response = await fetch('/api/config/security');
      if (!response.ok) {
        throw new Error('Failed to fetch security configuration');
      }
      return response.json();
    },
    staleTime: 300000, // 5 minutes
  });
}

/**
 * Hook for fetching all configuration
 */
export function useConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: async () => {
      const response = await fetch('/api/config');
      if (!response.ok) {
        throw new Error('Failed to fetch configuration');
      }
      return response.json();
    },
    staleTime: 300000, // 5 minutes
  });
}
