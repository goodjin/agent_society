// Artifacts API service for communicating with backend
import type { Artifact, ArtifactReference } from '../types';
import { request, type ApiResponse } from './api';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';

/**
 * Extended Artifact types for API responses
 */
export interface ArtifactWithDetails extends Artifact {
  versions?: ArtifactVersion[];
  acl?: ArtifactACL[];
  dependencies?: ArtifactDependency[];
  size?: number;
  mimeType?: string;
  checksum?: string;
  reference?: ArtifactReference;
  metadata?: Record<string, unknown>;
  preview?: {
    status: 'available' | 'unsupported' | 'forbidden' | 'missing' | 'conflict';
    reason?: string | null;
    content?: unknown;
    encoding?: string | null;
    dataUrl?: string;
  };
}

export interface ArtifactVersion {
  id: string;
  artifactId: string;
  version: number;
  content?: string;
  size?: number;
  createdAt: string | Date;
  createdBy?: string;
  comment?: string;
}

export interface ArtifactACL {
  id: string;
  artifactId: string;
  entityType: 'user' | 'agent' | 'role';
  entityId: string;
  permission: 'read' | 'write' | 'admin';
  grantedAt: string | Date;
  grantedBy?: string;
}

export interface ArtifactDependency {
  id: string;
  artifactId: string;
  dependsOnArtifactId: string;
  dependencyType?: 'requires' | 'includes' | 'references';
  createdAt: string | Date;
}

export interface ArtifactFilters {
  type?: string;
  search?: string;
  taskId?: string;
  agentId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface ArtifactListResponse {
  artifacts: ArtifactWithDetails[];
  total: number;
  count?: number;
  page: number;
  pageSize: number;
}

export interface CreateArtifactData {
  name: string;
  type: string;
  content?: string;
  description?: string;
  taskId?: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateArtifactData {
  name?: string;
  content?: string;
  description?: string;
  metadata?: Record<string, unknown>;
}

export interface CreateVersionData {
  content?: string;
  comment?: string;
}

export interface SearchArtifactsResponse {
  artifacts: ArtifactWithDetails[];
  total: number;
  query: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' && value.trim() ? value : fallback;

export const normalizeArtifact = (raw: unknown): ArtifactWithDetails => {
  const artifact = isRecord(raw) ? raw : {};
  const reference = isRecord(artifact.reference)
    ? (artifact.reference as unknown as ArtifactReference)
    : undefined;
  const metadata = isRecord(artifact.metadata)
    ? (artifact.metadata as Record<string, unknown>)
    : isRecord(artifact.meta)
      ? (artifact.meta as Record<string, unknown>)
      : {};
  const preview = isRecord(artifact.preview)
    ? (artifact.preview as ArtifactWithDetails['preview'])
    : undefined;
  const id = asString(artifact.id, reference?.id || 'unknown-artifact');
  const type = asString(
    artifact.type,
    reference?.type || 'application/octet-stream'
  );
  const name =
    asString(artifact.name) ||
    asString(metadata.name) ||
    reference?.name ||
    asString(artifact.filename, id);

  return {
    ...(artifact as unknown as ArtifactWithDetails),
    id,
    name,
    type,
    size:
      typeof artifact.size === 'number'
        ? artifact.size
        : typeof reference?.size === 'number'
          ? reference.size
          : 0,
    createdAt:
      (artifact.createdAt as ArtifactWithDetails['createdAt']) ||
      reference?.createdAt ||
      new Date(0).toISOString(),
    taskId:
      asString(artifact.taskId) ||
      asString(metadata.taskId) ||
      reference?.taskId ||
      undefined,
    agentId:
      asString(artifact.agentId) ||
      asString(metadata.ownerId) ||
      reference?.ownerId ||
      undefined,
    reference,
    metadata,
    preview,
    content:
      artifact.content !== undefined
        ? (artifact.content as ArtifactWithDetails['content'])
        : preview?.content !== undefined
          ? (preview.content as ArtifactWithDetails['content'])
          : undefined,
  };
};

const normalizeArtifactListResponse = (raw: unknown): ArtifactListResponse => {
  const payload = isRecord(raw) ? raw : {};
  const rawArtifacts = Array.isArray(payload.artifacts)
    ? payload.artifacts
    : Array.isArray(raw)
      ? raw
      : [];
  const artifacts = rawArtifacts.map(normalizeArtifact);
  const total =
    typeof payload.total === 'number'
      ? payload.total
      : typeof payload.count === 'number'
        ? payload.count
        : artifacts.length;
  return {
    artifacts,
    total,
    count: typeof payload.count === 'number' ? payload.count : artifacts.length,
    page: typeof payload.page === 'number' ? payload.page : 1,
    pageSize:
      typeof payload.pageSize === 'number'
        ? payload.pageSize
        : artifacts.length,
  };
};

/**
 * Artifacts API endpoints
 */
export const artifactsApi = {
  /**
   * Get all artifacts with optional filtering
   */
  getAll: async (
    filter?: ArtifactFilters
  ): Promise<ApiResponse<ArtifactListResponse>> => {
    const params = new URLSearchParams();
    if (filter?.type) params.append('type', filter.type);
    if (filter?.search) params.append('search', filter.search);
    if (filter?.taskId) params.append('taskId', filter.taskId);
    if (filter?.agentId) params.append('agentId', filter.agentId);
    if (filter?.dateFrom) params.append('dateFrom', filter.dateFrom);
    if (filter?.dateTo) params.append('dateTo', filter.dateTo);

    const queryString = params.toString();
    const response = await request<unknown>(
      `/artifacts${queryString ? `?${queryString}` : ''}`
    );
    return response.success
      ? { ...response, data: normalizeArtifactListResponse(response.data) }
      : (response as ApiResponse<ArtifactListResponse>);
  },

  /**
   * Get a single artifact by ID
   */
  getById: async (
    id: string,
    options?: { expectedVersion?: string; principalId?: string }
  ): Promise<ApiResponse<ArtifactWithDetails>> => {
    const params = new URLSearchParams();
    if (options?.expectedVersion)
      params.set('expectedVersion', options.expectedVersion);
    if (options?.principalId) params.set('principalId', options.principalId);
    const query = params.toString();
    const response = await request<unknown>(
      `/artifacts/${id}${query ? `?${query}` : ''}`
    );
    return response.success
      ? { ...response, data: normalizeArtifact(response.data) }
      : (response as ApiResponse<ArtifactWithDetails>);
  },

  /**
   * Create a new artifact
   */
  create: (data: CreateArtifactData) =>
    request<ArtifactWithDetails>('/artifacts', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * Update an existing artifact
   */
  update: (id: string, data: UpdateArtifactData) =>
    request<ArtifactWithDetails>(`/artifacts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  /**
   * Delete an artifact
   */
  delete: (id: string) =>
    request<{ success: boolean; message: string }>(`/artifacts/${id}`, {
      method: 'DELETE',
    }),

  /**
   * Search artifacts by query
   */
  search: (query: string) =>
    request<SearchArtifactsResponse>(
      `/artifacts/search?q=${encodeURIComponent(query)}`
    ),

  /**
   * Get artifact version history
   */
  getVersions: (id: string) =>
    request<{ versions: ArtifactVersion[] }>(`/artifacts/${id}/versions`),

  /**
   * Create a new version of an artifact
   */
  createVersion: (id: string, data: CreateVersionData) =>
    request<ArtifactVersion>(`/artifacts/${id}/versions`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * Rollback an artifact to a specific version
   */
  rollback: (id: string, version: number) =>
    request<ArtifactWithDetails>(`/artifacts/${id}/rollback`, {
      method: 'POST',
      body: JSON.stringify({ version }),
    }),

  /**
   * Get artifact access control list
   */
  getACL: (id: string) =>
    request<{ acl: ArtifactACL[] }>(`/artifacts/${id}/acl`),

  /**
   * Update artifact access control
   */
  updateACL: (
    id: string,
    acl: Omit<ArtifactACL, 'id' | 'artifactId' | 'grantedAt'>[]
  ) =>
    request<{ acl: ArtifactACL[] }>(`/artifacts/${id}/acl`, {
      method: 'PUT',
      body: JSON.stringify({ acl }),
    }),

  /**
   * Get artifact dependencies
   */
  getDependencies: (id: string) =>
    request<{ dependencies: ArtifactDependency[] }>(
      `/artifacts/${id}/dependencies`
    ),

  /**
   * Add a dependency to an artifact
   */
  addDependency: (
    id: string,
    dep: Omit<ArtifactDependency, 'id' | 'artifactId' | 'createdAt'>
  ) =>
    request<ArtifactDependency>(`/artifacts/${id}/dependencies`, {
      method: 'POST',
      body: JSON.stringify(dep),
    }),

  /**
   * Remove a dependency from an artifact
   */
  removeDependency: (id: string, dependencyId: string) =>
    request<{ success: boolean }>(
      `/artifacts/${id}/dependencies/${dependencyId}`,
      {
        method: 'DELETE',
      }
    ),

  /**
   * Download artifact content
   */
  download: (id: string) => {
    // For file downloads, we need to handle it differently
    // This returns a URL that can be used for download
    return `${API_BASE_URL}/artifacts/${id}/download`;
  },

  /**
   * Upload a file as an artifact
   */
  upload: async (
    file: File,
    metadata?: {
      name?: string;
      type?: string;
      description?: string;
      taskId?: string;
    }
  ) => {
    const formData = new FormData();
    formData.append('file', file);
    if (metadata?.name) formData.append('name', metadata.name);
    if (metadata?.type) formData.append('type', metadata.type);
    if (metadata?.description)
      formData.append('description', metadata.description);
    if (metadata?.taskId) formData.append('taskId', metadata.taskId);

    const response = await fetch(`${API_BASE_URL}/artifacts/upload`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to upload artifact');
    }

    return response.json() as Promise<ArtifactWithDetails>;
  },

  /**
   * Share an artifact (generate share link)
   */
  share: (id: string, expiresIn?: number) =>
    request<{ shareUrl: string; expiresAt?: string }>(
      `/artifacts/${id}/share`,
      {
        method: 'POST',
        body: JSON.stringify({ expiresIn }),
      }
    ),
};

/**
 * Re-export artifacts API for convenience
 */
export default artifactsApi;
