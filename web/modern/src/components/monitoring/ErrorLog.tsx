import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { formatDateTime } from '../../utils/format';

interface ErrorEntry {
  id: string;
  timestamp: Date;
  level: 'error' | 'warning' | 'info';
  message: string;
  source: string;
}

interface ErrorLogProps {
  errors: ErrorEntry[];
  onClear?: (id: string) => void;
  onClearAll?: () => void;
}

const levelConfig = {
  error: {
    icon: <AlertCircle className="w-5 h-5" />,
    bgColor: 'bg-red-50',
    textColor: 'text-red-800',
    borderColor: 'border-red-200',
    iconColor: 'text-red-600',
  },
  warning: {
    icon: <AlertTriangle className="w-5 h-5" />,
    bgColor: 'bg-yellow-50',
    textColor: 'text-yellow-800',
    borderColor: 'border-yellow-200',
    iconColor: 'text-yellow-600',
  },
  info: {
    icon: <Info className="w-5 h-5" />,
    bgColor: 'bg-blue-50',
    textColor: 'text-blue-800',
    borderColor: 'border-blue-200',
    iconColor: 'text-blue-600',
  },
};

const levelLabels = {
  error: '错误',
  warning: '警告',
  info: '信息',
};

export function ErrorLog({ errors, onClear, onClearAll }: ErrorLogProps) {
  if (errors.length === 0) {
    return (
      <div className="bg-white rounded-md shadow-sm border border-gray-200 p-8 text-center">
        <Info className="w-12 h-12 text-gray-400 mx-auto mb-3" />
        <p className="text-gray-500">暂无错误日志</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-md shadow-sm border border-gray-200">
      <div className="p-4 border-b border-gray-200 flex items-center justify-between">
        <h3 className="text-sm font-medium text-gray-900">
          共 {errors.length} 条记录
        </h3>
        {onClearAll && (
          <button
            onClick={onClearAll}
            className="text-sm text-gray-600 hover:text-gray-900 transition-colors"
          >
            清空全部
          </button>
        )}
      </div>
      <div className="divide-y divide-gray-200">
        {errors.map((error) => {
          const config = levelConfig[error.level];
          return (
            <div
              key={error.id}
              className={`p-4 ${config.bgColor} ${config.borderColor} border-l-4`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-start space-x-3 flex-1">
                  <div className={config.iconColor}>{config.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center space-x-2 mb-1">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded ${config.bgColor} ${config.textColor}`}
                      >
                        {levelLabels[error.level]}
                      </span>
                      <span className="text-xs text-gray-500">
                        {formatDateTime(error.timestamp)}
                      </span>
                    </div>
                    <p className={`text-sm font-medium ${config.textColor} mb-1`}>
                      {error.message}
                    </p>
                    <p className="text-xs text-gray-600">
                      来源: <span className="font-mono">{error.source}</span>
                    </p>
                  </div>
                </div>
                {onClear && (
                  <button
                    onClick={() => onClear(error.id)}
                    className="ml-2 text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
