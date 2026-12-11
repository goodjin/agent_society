/**
 * Artifact Service
 * Handles all artifact-related API calls
 */

import { apiClient } from './api';
import type {
  Artifact,
  ArtifactListResponse,
  ArtifactFilter,
  CreateArtifactInput,
  UpdateArtifactInput,
} from '../types';

/**
 * Artifact service endpoints
 */
const ARTIFACT_ENDPOINTS = {
  LIST_ARTIFACTS: '/artifacts',
  GET_ARTIFACT: (id: string) => `/artifacts/${id}`,
  CREATE_ARTIFACT: '/artifacts',
  UPDATE_ARTIFACT: (id: string) => `/artifacts/${id}`,
  DELETE_ARTIFACT: (id: string) => `/artifacts/${id}`,
  GET_ARTIFACT_CONTENT: (id: string) => `/artifacts/${id}/content`,
  DOWNLOAD_ARTIFACT: (id: string) => `/artifacts/${id}/download`,
};

/**
 * List artifacts with optional filtering
 */
export async function listArtifacts(filter?: ArtifactFilter): Promise<ArtifactListResponse> {
  const params = filter ? {
    taskId: filter.taskId,
    type: filter.type,
    status: filter.status,
    accessLevel: filter.accessLevel,
    tags: filter.tags?.join(','),
    createdBy: filter.createdBy,
    startDate: filter.startDate,
    endDate: filter.endDate,
  } : undefined;

  const response = await apiClient.get<ArtifactListResponse>(
    ARTIFACT_ENDPOINTS.LIST_ARTIFACTS,
    { params }
  );
  return response.data as ArtifactListResponse;
}

/**
 * Get a single artifact by ID
 */
export async function getArtifact(artifactId: string): Promise<Artifact> {
  const response = await apiClient.get<Artifact>(ARTIFACT_ENDPOINTS.GET_ARTIFACT(artifactId));
  return response.data as Artifact;
}

/**
 * Create a new artifact
 */
export async function createArtifact(input: CreateArtifactInput): Promise<Artifact> {
  const response = await apiClient.post<Artifact>(
    ARTIFACT_ENDPOINTS.CREATE_ARTIFACT,
    input
  );
  return response.data as Artifact;
}

/**
 * Update an artifact
 */
export async function updateArtifact(
  artifactId: string,
  input: UpdateArtifactInput
): Promise<Artifact> {
  const response = await apiClient.put<Artifact>(
    ARTIFACT_ENDPOINTS.UPDATE_ARTIFACT(artifactId),
    input
  );
  return response.data as Artifact;
}

/**
 * Delete an artifact
 */
export async function deleteArtifact(artifactId: string): Promise<{
  success: boolean;
  message: string;
}> {
  const response = await apiClient.delete<{
    success: boolean;
    message: string;
  }>(ARTIFACT_ENDPOINTS.DELETE_ARTIFACT(artifactId));
  return response.data as {
    success: boolean;
    message: string;
  };
}

/**
 * Get artifact content
 */
export async function getArtifactContent(artifactId: string): Promise<string> {
  const response = await apiClient.get<{ content: string }>(
    ARTIFACT_ENDPOINTS.GET_ARTIFACT_CONTENT(artifactId)
  );
  return (response.data as { content: string }).content;
}

/**
 * Download artifact
 * Returns a blob URL for downloading
 */
export async function downloadArtifact(artifactId: string): Promise<string> {
  const response = await fetch(
    `${apiClient['baseURL']}${ARTIFACT_ENDPOINTS.DOWNLOAD_ARTIFACT(artifactId)}`
  );

  if (!response.ok) {
    throw new Error('Failed to download artifact');
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

/**
 * Get artifacts by task ID
 */
export async function getArtifactsByTask(taskId: string): Promise<Artifact[]> {
  const response = await listArtifacts({ taskId });
  return response.artifacts;
}

/**
 * Artifact service object
 */
export const artifactService = {
  listArtifacts,
  getArtifact,
  createArtifact,
  updateArtifact,
  deleteArtifact,
  getArtifactContent,
  downloadArtifact,
  getArtifactsByTask,
};
