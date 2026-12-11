import { AlertCircle, AlertTriangle, Info, CheckCircle, X } from 'lucide-react';
import { formatRelativeTime } from '../../utils/format';

interface Alert {
  id: string;
  type: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  timestamp: Date;
}

interface AlertListProps {
  alerts: Alert[];
  onDismiss?: (id: string) => void;
  onResolve?: (id: string) => void;
}

const alertConfig = {
  critical: {
    icon: <AlertCircle className="w-5 h-5" />,
    bgColor: 'bg-red-50',
    textColor: 'text-red-900',
    borderColor: 'border-red-300',
    iconColor: 'text-red-600',
    buttonBg: 'bg-red-100 hover:bg-red-200 text-red-800',
  },
  warning: {
    icon: <AlertTriangle className="w-5 h-5" />,
    bgColor: 'bg-yellow-50',
    textColor: 'text-yellow-900',
    borderColor: 'border-yellow-300',
    iconColor: 'text-yellow-600',
    buttonBg: 'bg-yellow-100 hover:bg-yellow-200 text-yellow-800',
  },
  info: {
    icon: <Info className="w-5 h-5" />,
    bgColor: 'bg-blue-50',
    textColor: 'text-blue-900',
    borderColor: 'border-blue-300',
    iconColor: 'text-blue-600',
    buttonBg: 'bg-blue-100 hover:bg-blue-200 text-blue-800',
  },
};

const alertLabels = {
  critical: '严重',
  warning: '警告',
  info: '信息',
};

export function AlertList({ alerts, onDismiss, onResolve }: AlertListProps) {
  if (alerts.length === 0) {
    return (
      <div className="bg-white rounded-md shadow-sm border border-gray-200 p-8 text-center">
        <CheckCircle className="w-12 h-12 text-green-400 mx-auto mb-3" />
        <p className="text-gray-500">暂无告警</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {alerts.map((alert) => {
        const config = alertConfig[alert.type];
        return (
          <div
            key={alert.id}
            className={`${config.bgColor} ${config.borderColor} border rounded-lg p-4`}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-start space-x-3 flex-1">
                <div className={config.iconColor}>{config.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center space-x-2 mb-1">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded ${config.buttonBg}`}
                    >
                      {alertLabels[alert.type]}
                    </span>
                    <span className="text-xs text-gray-600">
                      {formatRelativeTime(alert.timestamp)}
                    </span>
                  </div>
                  <h4 className={`text-sm font-semibold ${config.textColor} mb-1`}>
                    {alert.title}
                  </h4>
                  <p className="text-sm text-gray-700">{alert.message}</p>
                </div>
              </div>
              <div className="flex items-center space-x-2 ml-4">
                {onResolve && (
                  <button
                    onClick={() => onResolve(alert.id)}
                    className={`px-3 py-1 text-xs font-medium rounded ${config.buttonBg} transition-colors`}
                  >
                    处理
                  </button>
                )}
                {onDismiss && (
                  <button
                    onClick={() => onDismiss(alert.id)}
                    className="text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
