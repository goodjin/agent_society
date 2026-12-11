import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Artifact } from '../types';

interface UploadArtifactData {
  file: File;
  name?: string;
  type?: string;
  description?: string;
}

interface UpdateArtifactData {
  id: string;
  name?: string;
  description?: string;
  content?: string;
}

/**
 * Hook for artifact mutations (upload, update, delete)
 */
export function useArtifactMutations() {
  const queryClient = useQueryClient();

  /**
   * Upload a new artifact
   */
  const uploadArtifact = useMutation({
    mutationFn: async (data: UploadArtifactData): Promise<Artifact> => {
      const formData = new FormData();
      formData.append('file', data.file);
      if (data.name) formData.append('name', data.name);
      if (data.type) formData.append('type', data.type);
      if (data.description) formData.append('description', data.description);

      const response = await fetch('/api/artifacts/upload', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to upload artifact');
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact-stats'] });
    },
  });

  /**
   * Update an existing artifact
   */
  const updateArtifact = useMutation({
    mutationFn: async (data: UpdateArtifactData): Promise<Artifact> => {
      const { id, ...updateData } = data;
      const response = await fetch(`/api/artifacts/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updateData),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update artifact');
      }

      return response.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact', variables.id] });
    },
  });

  /**
   * Delete an artifact
   */
  const deleteArtifact = useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const response = await fetch(`/api/artifacts/${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete artifact');
      }
    },
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      queryClient.invalidateQueries({ queryKey: ['artifact', id] });
      queryClient.invalidateQueries({ queryKey: ['artifact-stats'] });
    },
  });

  /**
   * Download an artifact
   */
  const downloadArtifact = useMutation({
    mutationFn: async (id: string): Promise<Blob> => {
      const response = await fetch(`/api/artifacts/${id}/download`);

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to download artifact');
      }

      return response.blob();
    },
  });

  /**
   * Share an artifact (generate share link)
   */
  const shareArtifact = useMutation({
    mutationFn: async ({ id, expiresIn }: { id: string; expiresIn?: number }): Promise<{ shareUrl: string }> => {
      const response = await fetch(`/api/artifacts/${id}/share`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to share artifact');
      }

      return response.json();
    },
  });

  return {
    uploadArtifact,
    updateArtifact,
    deleteArtifact,
    downloadArtifact,
    shareArtifact,
  };
}
