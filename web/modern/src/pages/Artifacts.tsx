import { useState, useMemo, useEffect } from 'react';
import { ArtifactList } from '../components/artifacts/ArtifactList';
import { ArtifactFilter } from '../components/artifacts/ArtifactFilter';
import { ArtifactPreview } from '../components/artifacts/ArtifactPreview';
import type { Artifact } from '../types';
import { Search } from 'lucide-react';
import { artifactsApi } from '../services/artifacts';

// Extended Artifact interface with preview support
export interface ExtendedArtifact extends Artifact {
  category?: 'code' | 'document' | 'data' | 'image' | 'other';
  thumbnail?: string;
  previewUrl?: string;
  reference?: Artifact['reference'];
  preview?: {
    status: 'available' | 'unsupported' | 'forbidden' | 'missing' | 'conflict';
    reason?: string | null;
    content?: unknown;
    encoding?: string | null;
    dataUrl?: string;
  };
  metadata?: Record<string, unknown>;
}

type ArtifactCategory =
  | 'all'
  | 'code'
  | 'document'
  | 'data'
  | 'image'
  | 'other';
type ViewMode = 'grid' | 'list';
type SortOption = 'name' | 'size' | 'createdAt' | 'type';
type SortOrder = 'asc' | 'desc';
type PreviewStatus = NonNullable<ExtendedArtifact['preview']>['status'];

const previewStatusByError: Record<string, PreviewStatus> = {
  artifact_forbidden: 'forbidden',
  artifact_not_found: 'missing',
  artifact_version_conflict: 'conflict',
};

const isPreviewStatus = (value: unknown): value is PreviewStatus =>
  value === 'available' ||
  value === 'unsupported' ||
  value === 'forbidden' ||
  value === 'missing' ||
  value === 'conflict';

const readPreviewFailure = (
  data: unknown,
  fallbackReason: string
): NonNullable<ExtendedArtifact['preview']> => {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    const preview =
      record.preview && typeof record.preview === 'object'
        ? (record.preview as Record<string, unknown>)
        : null;
    const previewStatus = preview?.status;
    const errorStatus =
      typeof record.error === 'string'
        ? previewStatusByError[record.error]
        : undefined;

    return {
      status: isPreviewStatus(previewStatus)
        ? previewStatus
        : errorStatus || 'missing',
      reason:
        typeof preview?.reason === 'string'
          ? preview.reason
          : typeof record.error === 'string'
            ? record.error
            : fallbackReason,
    };
  }

  return { status: 'missing', reason: fallbackReason };
};

export const buildArtifactPreviewFailure = (
  artifactId: string,
  existing: ExtendedArtifact | undefined,
  data: unknown,
  fallbackReason: string
): ExtendedArtifact => {
  const preview = readPreviewFailure(data, fallbackReason);
  const category = existing?.category || 'other';
  return {
    ...(existing || {
      id: artifactId,
      name: artifactId,
      type: 'unknown',
      createdAt: new Date(0),
      size: 0,
    }),
    id: existing?.id || artifactId,
    name: existing?.name || artifactId,
    type: existing?.type || 'unknown',
    category,
    thumbnail: existing?.thumbnail || getArtifactThumbnail(category),
    preview,
  };
};

// Helper function to determine category from type
const getArtifactCategory = (
  type: string
): 'code' | 'document' | 'data' | 'image' | 'other' => {
  const lowerType = type.toLowerCase();
  if (
    lowerType.includes('code') ||
    ['ts', 'tsx', 'js', 'jsx', 'py', 'java', 'sql'].some(ext =>
      lowerType.includes(ext)
    )
  ) {
    return 'code';
  }
  if (
    lowerType.includes('document') ||
    ['md', 'txt', 'pdf', 'doc', 'docx'].some(ext => lowerType.includes(ext))
  ) {
    return 'document';
  }
  if (
    lowerType.includes('data') ||
    ['json', 'csv', 'xml', 'yaml', 'yml'].some(ext => lowerType.includes(ext))
  ) {
    return 'data';
  }
  if (
    lowerType.includes('image') ||
    ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].some(ext =>
      lowerType.includes(ext)
    )
  ) {
    return 'image';
  }
  return 'other';
};

// Helper function to get thumbnail emoji
const getArtifactThumbnail = (
  category: 'code' | 'document' | 'data' | 'image' | 'other'
): string => {
  const thumbnails = {
    code: '📝',
    document: '📄',
    data: '📊',
    image: '🖼️',
    other: '📁',
  };
  return thumbnails[category];
};

export function Artifacts() {
  const [artifacts, setArtifacts] = useState<ExtendedArtifact[]>([]);
  const [selectedCategory, setSelectedCategory] =
    useState<ArtifactCategory>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sortBy, setSortBy] = useState<SortOption>('createdAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedArtifact, setSelectedArtifact] =
    useState<ExtendedArtifact | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const toExtendedArtifact = (artifact: Artifact): ExtendedArtifact => {
    const category = getArtifactCategory(
      artifact.type || artifact.reference?.contentType || ''
    );
    return {
      ...artifact,
      category,
      thumbnail: getArtifactThumbnail(category),
      previewUrl: artifact.preview?.dataUrl,
      content:
        artifact.content !== undefined
          ? artifact.content
          : artifact.preview?.content !== undefined
            ? artifact.preview.content
            : undefined,
      createdAt: artifact.createdAt
        ? new Date(artifact.createdAt)
        : new Date(0),
    };
  };

  // Load artifacts from API
  useEffect(() => {
    const loadArtifacts = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await artifactsApi.getAll();
        if (!response.success || !response.data) {
          throw new Error(response.error || '工件数据加载失败');
        }

        const extendedArtifacts =
          response.data.artifacts.map(toExtendedArtifact);
        setArtifacts(extendedArtifacts);
        const params = new URLSearchParams(window.location.search);
        const artifactId = params.get('artifactId');
        if (artifactId) {
          const expectedVersion = params.get('expectedVersion') || undefined;
          await openArtifactPreview(
            artifactId,
            expectedVersion,
            extendedArtifacts
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'An error occurred while loading artifacts'
        );
      } finally {
        setLoading(false);
      }
    };

    loadArtifacts();
  }, []);

  // Filter and sort artifacts
  const filteredAndSortedArtifacts = useMemo(() => {
    let filtered = artifacts;

    // Filter by category
    if (selectedCategory !== 'all') {
      filtered = filtered.filter(
        artifact => artifact.category === selectedCategory
      );
    }

    // Filter by search query
    if (searchQuery) {
      filtered = filtered.filter(artifact =>
        artifact.name.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    // Sort artifacts
    filtered = [...filtered].sort((a, b) => {
      let comparison = 0;

      if (sortBy === 'size') {
        comparison = (a.size || 0) - (b.size || 0);
      } else if (sortBy === 'name') {
        comparison = a.name.localeCompare(b.name);
      } else if (sortBy === 'type') {
        comparison = a.type.localeCompare(b.type);
      } else {
        comparison =
          new Date(a.createdAt || 0).getTime() -
          new Date(b.createdAt || 0).getTime();
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return filtered;
  }, [artifacts, selectedCategory, sortBy, sortOrder, searchQuery]);

  // Count artifacts by category
  const categoryCounts = useMemo(() => {
    return {
      all: artifacts.length,
      code: artifacts.filter(a => a.category === 'code').length,
      document: artifacts.filter(a => a.category === 'document').length,
      data: artifacts.filter(a => a.category === 'data').length,
      image: artifacts.filter(a => a.category === 'image').length,
      other: artifacts.filter(a => a.category === 'other').length,
    };
  }, [artifacts]);

  const openArtifactPreview = async (
    artifactId: string,
    expectedVersion?: string,
    currentArtifacts = artifacts
  ) => {
    setPreviewError(null);
    const existing = currentArtifacts.find(
      artifact => artifact.id === artifactId
    );
    if (existing) {
      setSelectedArtifact(existing);
      setIsPreviewOpen(true);
    }
    const response = await artifactsApi.getById(artifactId, {
      expectedVersion,
    });
    if (!response.success || !response.data) {
      const statusText = response.error || '工件预览加载失败';
      setPreviewError(statusText);
      setSelectedArtifact(
        buildArtifactPreviewFailure(
          artifactId,
          existing,
          response.data,
          statusText
        )
      );
      setIsPreviewOpen(true);
      return;
    }
    setSelectedArtifact(toExtendedArtifact(response.data));
    setIsPreviewOpen(true);
  };

  const handleArtifactClick = (artifact: ExtendedArtifact) => {
    void openArtifactPreview(
      artifact.id,
      artifact.reference?.version || undefined
    );
  };

  const handlePreviewClose = () => {
    setIsPreviewOpen(false);
    setSelectedArtifact(null);
  };

  const handleCategoryChange = (category: ArtifactCategory) => {
    setSelectedCategory(category);
  };

  const handleSortChange = (option: SortOption) => {
    if (sortBy === option) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(option);
      setSortOrder('asc');
    }
  };

  const handleRefresh = async () => {
    const loadArtifacts = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await artifactsApi.getAll();
        if (!response.success || !response.data) {
          throw new Error(response.error || '工件数据加载失败');
        }

        setArtifacts(response.data.artifacts.map(toExtendedArtifact));
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'An error occurred while loading artifacts'
        );
      } finally {
        setLoading(false);
      }
    };
    await loadArtifacts();
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <div className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-gray-900 mb-2">
            Artifact Management
          </h1>
          <p className="text-gray-600">
            Browse, manage, and preview artifacts generated by your AI agents
          </p>
        </div>

        {/* Filter and Controls */}
        <ArtifactFilter
          selectedCategory={selectedCategory}
          onCategoryChange={handleCategoryChange}
          categoryCounts={categoryCounts}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          sortBy={sortBy}
          onSortChange={handleSortChange}
          sortOrder={sortOrder}
          totalArtifacts={artifacts.length}
          totalSize={artifacts.reduce((sum, a) => sum + (a.size || 0), 0)}
          onRefresh={handleRefresh}
        />

        {/* Loading State */}
        {loading ? (
          <div className="text-center py-12">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            <p className="mt-4 text-gray-600">Loading artifacts...</p>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
            Error loading artifacts: {error}
          </div>
        ) : filteredAndSortedArtifacts.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-lg shadow">
            <Search className="w-16 h-16 text-gray-300 mx-auto mb-4" />
            <p className="text-gray-500 text-lg">No artifacts found</p>
            <p className="text-gray-400 mt-2">
              Try adjusting your filters or search query
            </p>
          </div>
        ) : (
          <ArtifactList
            artifacts={filteredAndSortedArtifacts}
            viewMode={viewMode}
            onArtifactClick={handleArtifactClick}
            formatFileSize={formatFileSize}
          />
        )}

        {/* Artifact Preview Modal */}
        {isPreviewOpen && selectedArtifact && (
          <ArtifactPreview
            artifact={selectedArtifact}
            onClose={handlePreviewClose}
            formatFileSize={formatFileSize}
            error={previewError}
          />
        )}
      </div>
    </div>
  );
}
