import { memo } from 'react';
import type { Task } from '../../types';
import { TaskProgress } from './TaskProgress';

interface TaskCardProps {
  task: Task;
  onClick: (task: Task) => void;
}

const statusConfig = {
  pending: {
    label: 'Pending',
    icon: '\u23F3',  // ⏳
    bgColor: 'bg-yellow-100 dark:bg-yellow-900/30',
    textColor: 'text-yellow-800 dark:text-yellow-300',
    borderColor: 'border-yellow-300 dark:border-yellow-700',
  },
  running: {
    label: 'Running',
    icon: '\u25B6',  // ▶
    bgColor: 'bg-blue-100 dark:bg-blue-900/30',
    textColor: 'text-blue-800 dark:text-blue-300',
    borderColor: 'border-blue-300 dark:border-blue-700',
  },
  active: {
    label: 'Active',
    icon: '\u25B6',  // ▶
    bgColor: 'bg-blue-100 dark:bg-blue-900/30',
    textColor: 'text-blue-800 dark:text-blue-300',
    borderColor: 'border-blue-300 dark:border-blue-700',
  },
  waiting: {
    label: 'Waiting',
    icon: '\u23F8',  // ⏸
    bgColor: 'bg-purple-100 dark:bg-purple-900/30',
    textColor: 'text-purple-800 dark:text-purple-300',
    borderColor: 'border-purple-300 dark:border-purple-700',
  },
  paused: {
    label: 'Paused',
    icon: '\u23F8',  // ⏸
    bgColor: 'bg-purple-100 dark:bg-purple-900/30',
    textColor: 'text-purple-800 dark:text-purple-300',
    borderColor: 'border-purple-300 dark:border-purple-700',
  },
  completed: {
    label: 'Completed',
    icon: '\u2713',  // ✓
    bgColor: 'bg-green-100 dark:bg-green-900/30',
    textColor: 'text-green-800 dark:text-green-300',
    borderColor: 'border-green-300 dark:border-green-700',
  },
  failed: {
    label: 'Failed',
    icon: '\u2717',  // ✕
    bgColor: 'bg-red-100 dark:bg-red-900/30',
    textColor: 'text-red-800 dark:text-red-300',
    borderColor: 'border-red-300 dark:border-red-700',
  },
  cancelled: {
    label: 'Cancelled',
    icon: '\u25CB',  // ○
    bgColor: 'bg-gray-100 dark:bg-gray-700',
    textColor: 'text-gray-800 dark:text-gray-200',
    borderColor: 'border-gray-300 dark:border-gray-600',
  },
  timeout: {
    label: 'Timeout',
    icon: '\u23F2',  // ⏲
    bgColor: 'bg-orange-100 dark:bg-orange-900/30',
    textColor: 'text-orange-800 dark:text-orange-300',
    borderColor: 'border-orange-300 dark:border-orange-700',
  },
  terminated: {
    label: 'Terminated',
    icon: '\u25A0',  // ■
    bgColor: 'bg-gray-100 dark:bg-gray-700',
    textColor: 'text-gray-800 dark:text-gray-200',
    borderColor: 'border-gray-300 dark:border-gray-600',
  },
};

const TaskCardInner = ({ task, onClick }: TaskCardProps) => {
  const config = statusConfig[task.status as keyof typeof statusConfig] || statusConfig.pending;

  const formatDate = (date: Date | string) => {
    return new Date(date).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div
      onClick={() => onClick(task)}
      className="bg-white dark:bg-gray-800 rounded-lg shadow-md hover:shadow-lg transition-shadow duration-200 cursor-pointer border border-gray-200 dark:border-gray-700 overflow-hidden"
    >
      {/* Status Header */}
      <div className={`${config.bgColor} ${config.textColor} px-4 py-2 border-b ${config.borderColor}`}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">
            <span className="mr-1" aria-hidden="true">{config.icon}</span>
            {config.label}
          </span>
          <span className="text-xs opacity-75">#{task.id.slice(-6)}</span>
        </div>
      </div>

      {/* Content */}
      <div className="p-4">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-2 line-clamp-2">{task.name}</h3>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4 line-clamp-2">{task.description || task.objective || ''}</p>

        {/* Progress Bar */}
        {task.progress?.percentage !== undefined && (
          <div className="mb-4">
            <TaskProgress progress={task.progress.percentage} status={task.status} />
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
          <div className="flex items-center gap-2">
            {task.agentName && (
              <div className="flex items-center gap-1">
                <div
                  className="w-5 h-5 rounded-full flex items-center justify-center"
                  style={{ background: 'var(--gradient-brand)' }}
                >
                  <span className="text-white text-xs font-medium">
                    {task.agentName.slice(-2).toUpperCase()}
                  </span>
                </div>
                <span>{task.agentName}</span>
              </div>
            )}
            {task.artifactsCount !== undefined && task.artifactsCount > 0 && (
              <div className="flex items-center gap-1">
                <span>📎</span>
                <span>{task.artifactsCount}</span>
              </div>
            )}
          </div>
          <div className="text-right">
            <div>Created: {formatDate(task.createdAt)}</div>
            {task.updatedAt !== task.createdAt && (
              <div className="text-gray-400">Updated: {formatDate(task.updatedAt)}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const TaskCard = memo(TaskCardInner, (prevProps, nextProps) => {
  // Custom comparison to optimize re-renders
  return (
    prevProps.task.id === nextProps.task.id &&
    prevProps.task.status === nextProps.task.status &&
    prevProps.task.progress?.percentage === nextProps.task.progress?.percentage &&
    prevProps.task.name === nextProps.task.name
  );
});

TaskCard.displayName = 'TaskCard';
