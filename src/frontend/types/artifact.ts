/**
 * Artifact-related type definitions for frontend
 */

/**
 * Artifact type
 */
export type ArtifactType =
  | 'text'
  | 'image'
  | 'code'
  | 'document'
  | 'data'
  | 'model'
  | 'binary'
  | 'other';

/**
 * Artifact status
 */
export type ArtifactStatus = 'draft' | 'final' | 'archived' | 'deleted';

/**
 * Artifact access level
 */
export type ArtifactAccessLevel = 'private' | 'role' | 'public';

/**
 * Artifact metadata
 */
export interface Artifact {
  id: string;
  taskId: string;
  type: ArtifactType;
  filename?: string;
  title?: string;
  description?: string;
  content?: string;
  size?: number;
  status: ArtifactStatus;
  accessLevel: ArtifactAccessLevel;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  version?: number;
  dependencies?: string[];
  tags?: string[];
}

/**
 * Artifact creation input
 */
export interface CreateArtifactInput {
  taskId: string;
  type: ArtifactType;
  filename?: string;
  title?: string;
  description?: string;
  content?: string;
  accessLevel?: ArtifactAccessLevel;
  tags?: string[];
}

/**
 * Artifact update input
 */
export interface UpdateArtifactInput {
  title?: string;
  description?: string;
  content?: string;
  status?: ArtifactStatus;
  accessLevel?: ArtifactAccessLevel;
  tags?: string[];
}

/**
 * Artifact filter options
 */
export interface ArtifactFilter {
  taskId?: string;
  type?: ArtifactType;
  status?: ArtifactStatus;
  accessLevel?: ArtifactAccessLevel;
  tags?: string[];
  createdBy?: string;
  startDate?: string;
  endDate?: string;
}

/**
 * Artifact list response
 */
export interface ArtifactListResponse {
  artifacts: Artifact[];
  total: number;
  page: number;
  pageSize: number;
}
