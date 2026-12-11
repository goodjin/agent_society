import type { ExtendedArtifact } from '../../pages/Artifacts';

interface ArtifactCardProps {
  artifact: ExtendedArtifact;
  onClick: (artifact: ExtendedArtifact) => void;
  formatFileSize: (bytes: number) => string;
}

const categoryConfig = {
  code: {
    label: 'Code',
    bgColor: 'bg-blue-100',
    textColor: 'text-blue-800',
    icon: '💻',
  },
  document: {
    label: 'Document',
    bgColor: 'bg-green-100',
    textColor: 'text-green-800',
    icon: '📄',
  },
  data: {
    label: 'Data',
    bgColor: 'bg-yellow-100',
    textColor: 'text-yellow-800',
    icon: '📊',
  },
  image: {
    label: 'Image',
    bgColor: 'bg-purple-100',
    textColor: 'text-purple-800',
    icon: '🖼️',
  },
  other: {
    label: 'Other',
    bgColor: 'bg-gray-100',
    textColor: 'text-gray-800',
    icon: '📦',
  },
};

export function ArtifactCard({ artifact, onClick, formatFileSize }: ArtifactCardProps) {
  const category = artifact.category || 'other';
  const config = categoryConfig[category as keyof typeof categoryConfig] || categoryConfig.other;

  const formatDate = (date: Date) => {
    return new Date(date).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <div
      onClick={() => onClick(artifact)}
      className="bg-white rounded-md shadow-md hover:shadow-xl transition-all duration-200 cursor-pointer overflow-hidden group"
    >
      {/* Thumbnail/Preview Area */}
      <div className="aspect-square bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center text-7xl group-hover:scale-105 transition-transform duration-200 relative">
        {artifact.thumbnail}
        {/* Overlay on hover */}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-200 flex items-center justify-center">
          <span className="text-white opacity-0 group-hover:opacity-100 font-medium transition-opacity duration-200">
            Click to preview
          </span>
        </div>
      </div>

      {/* Category Badge */}
      <div className={`${config.bgColor} ${config.textColor} px-3 py-1 text-xs font-semibold`}>
        {config.label}
      </div>

      {/* Content */}
      <div className="p-4">
        {/* Title */}
        <h3 className="font-semibold text-gray-900 mb-2 truncate" title={artifact.name}>
          {artifact.name}
        </h3>

        {/* Type Badge */}
        <div className="mb-3">
          <span className="inline-block px-2 py-1 text-xs font-medium rounded bg-gray-100 text-gray-700">
            {artifact.type}
          </span>
        </div>

        {/* Metadata */}
        <div className="space-y-1 text-xs text-gray-500">
          <div className="flex items-center justify-between">
            <span>Size:</span>
            <span className="font-medium text-gray-700">{formatFileSize(artifact.size || 0)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Created:</span>
            <span className="font-medium text-gray-700">{formatDate(new Date(artifact.createdAt || 0))}</span>
          </div>
        </div>

        {/* ID */}
        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="text-xs text-gray-400 font-mono">ID: {artifact.id}</p>
        </div>
      </div>
    </div>
  );
}
