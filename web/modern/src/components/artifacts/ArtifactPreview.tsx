import {
  X,
  Download,
  Share2,
  FileText,
  Code,
  Database,
  Image as ImageIcon,
} from 'lucide-react';
import type { ExtendedArtifact } from '../../pages/Artifacts';

interface ArtifactPreviewProps {
  artifact: ExtendedArtifact;
  onClose: () => void;
  formatFileSize: (bytes: number) => string;
  error?: string | null;
}

const typeIcons = {
  code: Code,
  document: FileText,
  data: Database,
  image: ImageIcon,
  other: FileText,
};

export function ArtifactPreview({
  artifact,
  onClose,
  formatFileSize,
  error,
}: ArtifactPreviewProps) {
  const TypeIcon =
    typeIcons[artifact.category as keyof typeof typeIcons] || FileText;

  const formatDate = (date: Date) => {
    return new Date(date).toLocaleString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleDownload = () => {
    // Create a blob from the content
    const content = artifact.content || '';
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = artifact.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: artifact.name,
          text: `Check out this ${artifact.type} artifact`,
          url: window.location.href,
        });
      } catch (error) {
        console.error('Error sharing:', error);
      }
    }
  };

  const renderPreview = () => {
    if (artifact.preview?.status === 'missing') {
      return (
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-red-700">
          <p className="font-semibold">工件缺失</p>
          <p className="mt-2 text-sm">引用仍存在，但后端没有找到对应文件。</p>
        </div>
      );
    }

    if (artifact.preview?.status === 'conflict') {
      return (
        <div className="rounded-lg border border-orange-200 bg-orange-50 p-6 text-orange-800">
          <p className="font-semibold">版本冲突</p>
          <p className="mt-2 text-sm">当前工件版本与引用中的期望版本不一致。</p>
        </div>
      );
    }

    if (error || artifact.preview?.status === 'forbidden') {
      return (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-amber-800">
          <p className="font-semibold">无法预览该工件</p>
          <p className="mt-2 text-sm">{error || '当前主体没有读取权限。'}</p>
        </div>
      );
    }

    if (artifact.preview?.status === 'unsupported') {
      return (
        <div className="bg-gray-50 rounded-lg p-8 text-center">
          <TypeIcon className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <p className="text-gray-600">当前类型不支持在线预览</p>
          <p className="text-sm text-gray-500 mt-2">
            仍可查看引用元数据并下载文件。
          </p>
        </div>
      );
    }

    if (artifact.category === 'image' && artifact.previewUrl) {
      return (
        <div className="flex items-center justify-center bg-gray-50 rounded-lg p-8">
          <img
            src={artifact.previewUrl}
            alt={artifact.name}
            className="max-w-full max-h-96 object-contain rounded-lg shadow-md"
          />
        </div>
      );
    }

    if (artifact.category === 'code') {
      return (
        <div className="bg-gray-900 rounded-lg p-4 overflow-x-auto">
          <pre className="text-sm text-gray-100 font-mono">
            <code>
              {typeof artifact.content === 'string'
                ? artifact.content
                : JSON.stringify(artifact.content, null, 2)}
            </code>
          </pre>
        </div>
      );
    }

    if (artifact.category === 'document') {
      return (
        <div className="bg-white border border-gray-200 rounded-lg p-6 max-h-96 overflow-y-auto">
          <div className="prose prose-sm max-w-none">
            <p className="whitespace-pre-wrap text-gray-700">
              {typeof artifact.content === 'string'
                ? artifact.content
                : JSON.stringify(artifact.content, null, 2)}
            </p>
          </div>
        </div>
      );
    }

    if (artifact.category === 'data') {
      return (
        <div className="bg-gray-50 rounded-lg p-4 overflow-x-auto max-h-96">
          <pre className="text-xs text-gray-800 font-mono whitespace-pre-wrap">
            {typeof artifact.content === 'string'
              ? artifact.content
              : JSON.stringify(artifact.content, null, 2)}
          </pre>
        </div>
      );
    }

    // Default preview for other types
    return (
      <div className="bg-gray-50 rounded-lg p-8 text-center">
        <TypeIcon className="w-16 h-16 text-gray-400 mx-auto mb-4" />
        <p className="text-gray-600">
          Preview not available for this file type
        </p>
        <p className="text-sm text-gray-500 mt-2">
          Download the file to view its contents
        </p>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-600 to-purple-600 px-6 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-white/20 rounded-lg flex items-center justify-center text-2xl">
              {artifact.thumbnail}
            </div>
            <div>
              <h2 className="text-xl font-bold truncate">{artifact.name}</h2>
              <p className="text-sm opacity-90">{artifact.type}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-white/20 rounded-lg transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* Metadata */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="text-xs text-gray-500 mb-1">Size</p>
              <p className="font-semibold text-gray-900">
                {formatFileSize(artifact.size || 0)}
              </p>
            </div>
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="text-xs text-gray-500 mb-1">Type</p>
              <p className="font-semibold text-gray-900">{artifact.category}</p>
            </div>
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="text-xs text-gray-500 mb-1">Created</p>
              <p className="font-semibold text-gray-900 text-sm">
                {formatDate(new Date(artifact.createdAt || new Date()))}
              </p>
            </div>
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="text-xs text-gray-500 mb-1">ID</p>
              <p className="font-semibold text-gray-900 text-xs font-mono">
                {artifact.id}
              </p>
            </div>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-white p-4 text-sm md:grid-cols-2">
            <div>
              <p className="text-xs text-gray-500">Reference</p>
              <p className="font-mono text-xs text-gray-800">
                {artifact.reference?.ref || `artifact:${artifact.id}`}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Version</p>
              <p className="text-gray-800">
                {artifact.reference?.version ||
                  artifact.metadata?.version ||
                  'unknown'}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Task</p>
              <p className="font-mono text-xs text-gray-800">
                {artifact.reference?.taskId || artifact.taskId || 'unlinked'}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Message</p>
              <p className="font-mono text-xs text-gray-800">
                {String(
                  artifact.reference?.metadata?.messageId ||
                    artifact.metadata?.messageId ||
                    'unlinked'
                )}
              </p>
            </div>
          </div>

          {/* Preview */}
          <div className="mb-6">{renderPreview()}</div>
        </div>

        {/* Footer Actions */}
        <div className="bg-gray-50 px-6 py-4 flex gap-3 border-t">
          <button
            onClick={handleDownload}
            className="flex-1 flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors font-medium"
          >
            <Download className="w-4 h-4" />
            Download
          </button>
          <button
            onClick={handleShare}
            className="flex-1 flex items-center justify-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition-colors font-medium"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>
          <button
            onClick={onClose}
            className="px-6 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
