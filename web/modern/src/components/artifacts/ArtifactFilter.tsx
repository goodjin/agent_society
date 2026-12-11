import {
  Search,
  Grid3X3,
  List,
  ArrowUpDown,
  HardDrive,
  RefreshCw,
} from 'lucide-react';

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

interface ArtifactFilterProps {
  selectedCategory: ArtifactCategory;
  onCategoryChange: (category: ArtifactCategory) => void;
  categoryCounts: Record<ArtifactCategory, number>;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  sortBy: SortOption;
  onSortChange: (option: SortOption) => void;
  sortOrder: SortOrder;
  totalArtifacts: number;
  totalSize: number;
  onRefresh?: () => void;
}

const categoryLabels: Record<ArtifactCategory, string> = {
  all: 'All',
  code: 'Code',
  document: 'Documents',
  data: 'Data',
  image: 'Images',
  other: 'Other',
};

const categoryIcons: Record<ArtifactCategory, string> = {
  all: '📁',
  code: '💻',
  document: '📄',
  data: '📊',
  image: '🖼️',
  other: '📦',
};

const sortLabels: Record<SortOption, string> = {
  name: 'Name',
  size: 'Size',
  createdAt: 'Date',
  type: 'Type',
};

export function ArtifactFilter({
  selectedCategory,
  onCategoryChange,
  categoryCounts,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  sortBy,
  onSortChange,
  sortOrder,
  totalArtifacts,
  totalSize,
  onRefresh,
}: ArtifactFilterProps) {
  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  return (
    <div className="bg-white rounded-md shadow-md p-6 mb-6">
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Category Filters */}
        <div className="lg:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Category
          </label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(categoryLabels) as ArtifactCategory[]).map(
              category => (
                <button
                  key={category}
                  onClick={() => onCategoryChange(category)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                    selectedCategory === category
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  <span>{categoryIcons[category]}</span>
                  <span>{categoryLabels[category]}</span>
                  <span className="px-2 py-0.5 rounded-full text-xs bg-white/20">
                    {categoryCounts[category]}
                  </span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Search and View Toggle */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Search
          </label>
          <div className="space-y-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => onSearchChange(e.target.value)}
                placeholder="Search artifacts..."
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onViewModeChange('grid')}
                className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                  viewMode === 'grid'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <Grid3X3 className="w-4 h-4" />
                Grid
              </button>
              <button
                onClick={() => onViewModeChange('list')}
                className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                  viewMode === 'list'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <List className="w-4 h-4" />
                List
              </button>
            </div>
          </div>
        </div>

        {/* Sort and Stats */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Sort By
          </label>
          <div className="space-y-2">
            <div className="flex gap-1">
              {(Object.keys(sortLabels) as SortOption[]).map(option => (
                <button
                  key={option}
                  onClick={() => onSortChange(option)}
                  className={`flex-1 px-2 py-2 rounded-lg text-xs font-medium transition-all ${
                    sortBy === option
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  <div className="flex flex-col items-center gap-1">
                    <span>{sortLabels[option]}</span>
                    {sortBy === option && (
                      <ArrowUpDown
                        className={`w-3 h-3 ${sortOrder === 'asc' ? 'rotate-180' : ''}`}
                      />
                    )}
                  </div>
                </button>
              ))}
            </div>
            <div className="bg-blue-50 rounded-lg p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-blue-600" />
                <div className="text-xs">
                  <p className="font-semibold text-blue-900">
                    {totalArtifacts}{' '}
                    {totalArtifacts === 1 ? 'artifact' : 'artifacts'}
                  </p>
                  <p className="text-blue-700">
                    {formatFileSize(totalSize)} total
                  </p>
                </div>
              </div>
              {onRefresh && (
                <button
                  onClick={onRefresh}
                  className="p-1.5 rounded-lg bg-white/50 hover:bg-white/80 transition-colors"
                  title="Refresh artifacts"
                >
                  <RefreshCw className="w-4 h-4 text-blue-600" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
