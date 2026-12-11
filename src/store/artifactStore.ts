/**
 * Artifact Store - Manages artifact-related state
 */

import { create } from 'zustand';
import type {
  Artifact,
  ArtifactFilter,
  ArtifactListResponse,
  ArtifactType,
  ArtifactStatus,
} from '../frontend/types/artifact';

interface ArtifactState {
  // State
  artifacts: Artifact[];
  selectedArtifactId: string | null;
  filteredArtifacts: Artifact[];
  currentFilter: ArtifactFilter;
  loading: boolean;
  error: string | null;

  // Actions
  setArtifacts: (artifacts: Artifact[]) => void;
  setArtifactListResponse: (response: ArtifactListResponse) => void;
  setSelectedArtifact: (artifactId: string | null) => void;
  addArtifact: (artifact: Artifact) => void;
  updateArtifact: (artifactId: string, updates: Partial<Artifact>) => void;
  removeArtifact: (artifactId: string) => void;
  setFilter: (filter: ArtifactFilter) => void;
  clearFilter: () => void;
  filterByType: (type: ArtifactType) => void;
  filterByStatus: (status: ArtifactStatus) => void;
  filterByTask: (taskId: string) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  clearError: () => void;
}

export const useArtifactStore = create<ArtifactState>((set, get) => ({
  // Initial state
  artifacts: [],
  selectedArtifactId: null,
  filteredArtifacts: [],
  currentFilter: {},
  loading: false,
  error: null,

  // Actions
  setArtifacts: (artifacts) =>
    set({
      artifacts,
      filteredArtifacts: artifacts,
    }),

  setArtifactListResponse: (response) =>
    set({
      artifacts: response.artifacts,
      filteredArtifacts: response.artifacts,
    }),

  setSelectedArtifact: (artifactId) => set({ selectedArtifactId: artifactId }),

  addArtifact: (artifact) =>
    set((state) => ({
      artifacts: [...state.artifacts, artifact],
      filteredArtifacts: [...state.filteredArtifacts, artifact],
    })),

  updateArtifact: (artifactId, updates) =>
    set((state) => ({
      artifacts: state.artifacts.map((artifact) =>
        artifact.id === artifactId ? { ...artifact, ...updates } : artifact
      ),
      filteredArtifacts: state.filteredArtifacts.map((artifact) =>
        artifact.id === artifactId ? { ...artifact, ...updates } : artifact
      ),
    })),

  removeArtifact: (artifactId) =>
    set((state) => ({
      artifacts: state.artifacts.filter((artifact) => artifact.id !== artifactId),
      filteredArtifacts: state.filteredArtifacts.filter(
        (artifact) => artifact.id !== artifactId
      ),
      selectedArtifactId:
        state.selectedArtifactId === artifactId ? null : state.selectedArtifactId,
    })),

  setFilter: (filter) => {
    const state = get();
    const currentFilter = { ...state.currentFilter, ...filter };
    const filteredArtifacts = state.artifacts.filter((artifact) => {
      if (currentFilter.taskId && artifact.taskId !== currentFilter.taskId) return false;
      if (currentFilter.type && artifact.type !== currentFilter.type) return false;
      if (currentFilter.status && artifact.status !== currentFilter.status) return false;
      if (currentFilter.accessLevel && artifact.accessLevel !== currentFilter.accessLevel)
        return false;
      if (currentFilter.tags && currentFilter.tags.length > 0) {
        const hasAllTags = currentFilter.tags.every((tag) =>
          artifact.tags?.includes(tag)
        );
        if (!hasAllTags) return false;
      }
      return true;
    });
    set({ currentFilter, filteredArtifacts });
  },

  clearFilter: () =>
    set((state) => ({
      currentFilter: {},
      filteredArtifacts: state.artifacts,
    })),

  filterByType: (type) =>
    set((state) => {
      const filteredArtifacts = state.artifacts.filter(
        (artifact) => artifact.type === type
      );
      return {
        filteredArtifacts,
        currentFilter: { ...state.currentFilter, type },
      };
    }),

  filterByStatus: (status) =>
    set((state) => {
      const filteredArtifacts = state.artifacts.filter(
        (artifact) => artifact.status === status
      );
      return {
        filteredArtifacts,
        currentFilter: { ...state.currentFilter, status },
      };
    }),

  filterByTask: (taskId) =>
    set((state) => {
      const filteredArtifacts = state.artifacts.filter(
        (artifact) => artifact.taskId === taskId
      );
      return {
        filteredArtifacts,
        currentFilter: { ...state.currentFilter, taskId },
      };
    }),

  setLoading: (loading) => set({ loading }),

  setError: (error) => set({ error }),

  clearError: () => set({ error: null }),
}));
