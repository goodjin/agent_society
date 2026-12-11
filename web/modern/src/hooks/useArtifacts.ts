// React hooks for artifacts using TanStack Query
import { useQuery, useMutation, type UseMutationResult } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import type { Artifact } from '../types';
import {
  artifactsApi,
  type ArtifactFilters,
  type ArtifactWithDetails,
  type ArtifactVersion,
  type ArtifactACL,
  type ArtifactDependency,
  type CreateArtifactData,
  type UpdateArtifactData,
  type CreateVersionData,
  type SearchArtifactsResponse,
} from '../services/artifacts';

interface ArtifactListResponse {
  artifacts: ArtifactWithDetails[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Hook for fetching artifacts with pagination and filtering
 */
export function useArtifacts(page = 1, pageSize = 10, filters?: ArtifactFilters) {
  return useQuery({
    queryKey: ['artifacts', page, pageSize, filters],
    queryFn: async (): Promise<ArtifactListResponse> => {
      const result = await artifactsApi.getAll(filters);
      if (!result.data) {
        throw new Error(result.error || 'Failed to fetch artifacts');
      }
      return result.data;
    },
    staleTime: 30000, // 30 seconds
    gcTime: 300000, // 5 minutes
    retry: 2,
  });
}

/**
 * Hook for fetching a single artifact by ID
 */
export function useArtifact(id: string) {
  return useQuery({
    queryKey: ['artifact', id],
    queryFn: async (): Promise<ArtifactWithDetails> => {
      const result = await artifactsApi.getById(id);
      if (!result.data) {
        throw new Error(result.error || 'Failed to fetch artifact');
      }
      return result.data;
    },
    enabled: !!id,
    staleTime: 300000, // 5 minutes (artifacts don't change often)
  });
}

/**
 * Hook for searching artifacts
 */
export function useArtifactSearch(query: string, enabled = true) {
  return useQuery({
    queryKey: ['artifacts', 'search', query],
    queryFn: async (): Promise<SearchArtifactsResponse> => {
      const result = await artifactsApi.search(query);
      if (!result.data) {
        throw new Error(result.error || 'Failed to search artifacts');
      }
      return result.data;
    },
    enabled: enabled && query.length > 0,
    staleTime: 60000, // 1 minute
  });
}

/**
 * Hook for fetching artifact version history
 */
export function useArtifactVersions(id: string) {
  return useQuery({
    queryKey: ['artifact', id, 'versions'],
    queryFn: async (): Promise<ArtifactVersion[]> => {
      const result = await artifactsApi.getVersions(id);
      if (!result.data) {
        throw new Error(result.error || 'Failed to fetch artifact versions');
      }
      return result.data.versions;
    },
    enabled: !!id,
    staleTime: 300000, // 5 minutes
  });
}

/**
 * Hook for fetching artifact access control list
 */
export function useArtifactACL(id: string) {
  return useQuery({
    queryKey: ['artifact', id, 'acl'],
    queryFn: async (): Promise<ArtifactACL[]> => {
      const result = await artifactsApi.getACL(id);
      if (!result.data) {
        throw new Error(result.error || 'Failed to fetch artifact ACL');
      }
      return result.data.acl;
    },
    enabled: !!id,
    staleTime: 120000, // 2 minutes
  });
}

/**
 * Hook for fetching artifact dependencies
 */
export function useArtifactDependencies(id: string) {
  return useQuery({
    queryKey: ['artifact', id, 'dependencies'],
    queryFn: async (): Promise<ArtifactDependency[]> => {
      const result = await artifactsApi.getDependencies(id);
      if (!result.data) {
        throw new Error(result.error || 'Failed to fetch artifact dependencies');
      }
      return result.data.dependencies;
    },
    enabled: !!id,
    staleTime: 180000, // 3 minutes
  });
}

/**
 * Hook for fetching artifact types
 */
export function useArtifactTypes() {
  return useQuery({
    queryKey: ['artifact-types'],
    queryFn: async (): Promise<string[]> => {
      const response = await fetch('/api/artifacts/types');
      if (!response.ok) {
        throw new Error('Failed to fetch artifact types');
      }
      return response.json();
    },
    staleTime: 600000, // 10 minutes (types rarely change)
  });
}

/**
 * Hook for fetching artifact statistics
 */
export function useArtifactStats() {
  return useQuery({
    queryKey: ['artifact-stats'],
    queryFn: async () => {
      const response = await fetch('/api/artifacts/stats');
      if (!response.ok) {
        throw new Error('Failed to fetch artifact statistics');
      }
      return response.json();
    },
    staleTime: 60000, // 1 minute
  });
}

/**
 * Hook for creating a new artifact
 */
export function useCreateArtifact(): UseMutationResult<
  ArtifactWithDetails,
  Error,
  CreateArtifactData,
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateArtifactData): Promise<ArtifactWithDetails> => {
      const result = await artifactsApi.create(data);
      if (!result.data) {
        throw new Error(result.error || 'Failed to create artifact');
      }
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact-stats'] });
    },
  });
}

/**
 * Hook for updating an artifact
 */
export function useUpdateArtifact(): UseMutationResult<
  ArtifactWithDetails,
  Error,
  { id: string; data: UpdateArtifactData },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: UpdateArtifactData }): Promise<ArtifactWithDetails> => {
      const result = await artifactsApi.update(id, data);
      if (!result.data) {
        throw new Error(result.error || 'Failed to update artifact');
      }
      return result.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['artifact-stats'] });
    },
  });
}

/**
 * Hook for deleting an artifact
 */
export function useDeleteArtifact(): UseMutationResult<void, Error, string, unknown> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const result = await artifactsApi.delete(id);
      if (!result.success) {
        throw new Error(result.error || 'Failed to delete artifact');
      }
    },
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact', id] });
      queryClient.invalidateQueries({ queryKey: ['artifact-stats'] });
    },
  });
}

/**
 * Hook for creating a new artifact version
 */
export function useCreateVersion(): UseMutationResult<
  ArtifactVersion,
  Error,
  { id: string; data: CreateVersionData },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: CreateVersionData }): Promise<ArtifactVersion> => {
      const result = await artifactsApi.createVersion(id, data);
      if (!result.data) {
        throw new Error(result.error || 'Failed to create version');
      }
      return result.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id, 'versions'] });
    },
  });
}

/**
 * Hook for rolling back an artifact to a specific version
 */
export function useRollbackVersion(): UseMutationResult<
  ArtifactWithDetails,
  Error,
  { id: string; version: number },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, version }: { id: string; version: number }): Promise<ArtifactWithDetails> => {
      const result = await artifactsApi.rollback(id, version);
      if (!result.data) {
        throw new Error(result.error || 'Failed to rollback version');
      }
      return result.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id, 'versions'] });
    },
  });
}

/**
 * Hook for updating artifact access control
 */
export function useUpdateACL(): UseMutationResult<
  ArtifactACL[],
  Error,
  { id: string; acl: Omit<ArtifactACL, 'id' | 'artifactId' | 'grantedAt'>[] },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      acl,
    }: {
      id: string;
      acl: Omit<ArtifactACL, 'id' | 'artifactId' | 'grantedAt'>[];
    }): Promise<ArtifactACL[]> => {
      const result = await artifactsApi.updateACL(id, acl);
      if (!result.data) {
        throw new Error(result.error || 'Failed to update ACL');
      }
      return result.data.acl;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id, 'acl'] });
    },
  });
}

/**
 * Hook for adding a dependency to an artifact
 */
export function useAddDependency(): UseMutationResult<
  ArtifactDependency,
  Error,
  { id: string; dep: Omit<ArtifactDependency, 'id' | 'artifactId' | 'createdAt'> },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      dep,
    }: {
      id: string;
      dep: Omit<ArtifactDependency, 'id' | 'artifactId' | 'createdAt'>;
    }): Promise<ArtifactDependency> => {
      const result = await artifactsApi.addDependency(id, dep);
      if (!result.data) {
        throw new Error(result.error || 'Failed to add dependency');
      }
      return result.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id, 'dependencies'] });
    },
  });
}

/**
 * Hook for removing a dependency from an artifact
 */
export function useRemoveDependency(): UseMutationResult<
  void,
  Error,
  { id: string; dependencyId: string },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, dependencyId }: { id: string; dependencyId: string }): Promise<void> => {
      const result = await artifactsApi.removeDependency(id, dependencyId);
      if (!result.success) {
        throw new Error(result.error || 'Failed to remove dependency');
      }
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id, 'dependencies'] });
    },
  });
}

/**
 * Hook for sharing an artifact
 */
export function useShareArtifact(): UseMutationResult<
  { shareUrl: string; expiresAt?: string },
  Error,
  { id: string; expiresIn?: number },
  unknown
> {
  return useMutation({
    mutationFn: async ({
      id,
      expiresIn,
    }: {
      id: string;
      expiresIn?: number;
    }): Promise<{ shareUrl: string; expiresAt?: string }> => {
      const result = await artifactsApi.share(id, expiresIn);
      if (!result.data) {
        throw new Error(result.error || 'Failed to share artifact');
      }
      return result.data;
    },
  });
}

/**
 * Hook for downloading an artifact
 */
export function useDownloadArtifact(): UseMutationResult<string, Error, string, unknown> {
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      return artifactsApi.download(id);
    },
  });
}

/**
 * Hook for uploading a file as an artifact
 */
export function useUploadArtifact(): UseMutationResult<
  ArtifactWithDetails,
  Error,
  { file: File; metadata?: { name?: string; type?: string; description?: string; taskId?: string } },
  unknown
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      file,
      metadata,
    }: {
      file: File;
      metadata?: { name?: string; type?: string; description?: string; taskId?: string };
    }): Promise<ArtifactWithDetails> => {
      return await artifactsApi.upload(file, metadata);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact-stats'] });
    },
  });
}

// Re-export types for convenience
export type {
  ArtifactFilters,
  ArtifactWithDetails,
  ArtifactVersion,
  ArtifactACL,
  ArtifactDependency,
  CreateArtifactData,
  UpdateArtifactData,
  CreateVersionData,
};
