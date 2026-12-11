import type { ExtendedArtifact } from '../../pages/Artifacts';

interface ArtifactListProps {
  artifacts: ExtendedArtifact[];
  viewMode: 'grid' | 'list';
  onArtifactClick: (artifact: ExtendedArtifact) => void;
  formatFileSize: (bytes: number) => string;
}

export function ArtifactList({
  artifacts,
  viewMode,
  onArtifactClick,
  formatFileSize,
}: ArtifactListProps) {
  if (viewMode === 'list') {
    return (
      <div className="bg-white rounded-md shadow-md overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Name
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Type
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Size
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Created
              </th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {artifacts.map((artifact) => (
              <tr
                key={artifact.id}
                onClick={() => onArtifactClick(artifact)}
                className="hover:bg-gray-50 cursor-pointer transition-colors"
              >
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="flex items-center">
                    <div className="flex-shrink-0 h-10 w-10 flex items-center justify-center bg-gray-100 rounded-lg text-2xl">
                      {artifact.thumbnail}
                    </div>
                    <div className="ml-4">
                      <div className="text-sm font-medium text-gray-900">{artifact.name}</div>
                      <div className="text-sm text-gray-500">{artifact.id}</div>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800">
                    {artifact.type}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {formatFileSize(artifact.size || 0)}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {new Date(artifact.createdAt || 0).toLocaleDateString()}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                  <button className="text-blue-600 hover:text-blue-900">View</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // Grid view
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
      {artifacts.map((artifact) => (
        <div
          key={artifact.id}
          onClick={() => onArtifactClick(artifact)}
          className="bg-white rounded-md shadow-md hover:shadow-lg transition-shadow duration-200 cursor-pointer overflow-hidden group"
        >
          {/* Thumbnail */}
          <div className="aspect-square bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center text-6xl group-hover:scale-105 transition-transform duration-200">
            {artifact.thumbnail}
          </div>

          {/* Content */}
          <div className="p-4">
            <h3 className="font-semibold text-gray-900 mb-1 truncate">{artifact.name}</h3>
            <p className="text-sm text-gray-500 mb-2">{artifact.type}</p>
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span>{formatFileSize(artifact.size || 0)}</span>
              <span>{new Date(artifact.createdAt || 0).toLocaleDateString()}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
