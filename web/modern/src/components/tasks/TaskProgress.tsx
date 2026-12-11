import { CheckCircle2, Clock, AlertCircle, XCircle } from 'lucide-react';

interface TaskProgressProps {
  progress: number;
  status: string;
  showLabel?: boolean;
}

const statusConfig = {
  pending: {
    color: 'bg-yellow-500',
    icon: Clock,
    label: 'Pending',
  },
  running: {
    color: 'bg-blue-500',
    icon: Clock,
    label: 'Running',
  },
  active: {
    color: 'bg-blue-500',
    icon: Clock,
    label: 'Active',
  },
  waiting: {
    color: 'bg-purple-500',
    icon: Clock,
    label: 'Waiting',
  },
  paused: {
    color: 'bg-purple-500',
    icon: Clock,
    label: 'Paused',
  },
  completed: {
    color: 'bg-green-500',
    icon: CheckCircle2,
    label: 'Completed',
  },
  failed: {
    color: 'bg-red-500',
    icon: AlertCircle,
    label: 'Failed',
  },
  cancelled: {
    color: 'bg-gray-500',
    icon: XCircle,
    label: 'Cancelled',
  },
  timeout: {
    color: 'bg-orange-500',
    icon: AlertCircle,
    label: 'Timeout',
  },
  terminated: {
    color: 'bg-gray-500',
    icon: XCircle,
    label: 'Terminated',
  },
};

export function TaskProgress({ progress, status, showLabel = false }: TaskProgressProps) {
  const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.pending;
  const StatusIcon = config.icon;

  // Clamp progress value to 0-100 range to prevent layout issues
  const clampedProgress = Math.max(0, Math.min(100, progress || 0));

  // Determine progress bar color based on status
  const getProgressColor = () => {
    if (status === 'completed') return 'bg-green-500';
    if (status === 'failed') return 'bg-red-500';
    if (status === 'cancelled' || status === 'terminated') return 'bg-gray-500';
    if (status === 'timeout') return 'bg-orange-500';
    if (status === 'waiting' || status === 'paused') return 'bg-purple-500';
    return 'bg-blue-500';
  };

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          {showLabel && (
            <>
              <StatusIcon className={`w-4 h-4 ${config.color.replace('bg-', 'text-')}`} />
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{config.label}</span>
            </>
          )}
        </div>
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{clampedProgress}%</span>
      </div>
      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3 overflow-hidden">
        <div
          className={`${getProgressColor()} h-3 rounded-full transition-all duration-300 ease-out`}
          style={{ width: `${clampedProgress}%` }}
        >
          {clampedProgress > 0 && clampedProgress < 100 && (
            <div className="h-full w-full animate-pulse bg-white/20"></div>
          )}
        </div>
      </div>
    </div>
  );
}
