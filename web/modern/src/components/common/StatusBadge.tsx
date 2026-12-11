import React from 'react';

interface StatusBadgeProps {
  status: 'active' | 'idle' | 'error' | 'offline';
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className = '' }) => {
  const statusConfig = {
    active: {
      label: '活跃',
      icon: '\u25CF',  // ●
      bgColor: 'bg-green-100 dark:bg-green-900/30',
      textColor: 'text-green-800 dark:text-green-300',
      dotColor: 'bg-green-500',
      animate: true
    },
    idle: {
      label: '空闲',
      icon: '\u25D0',  // ◐
      bgColor: 'bg-yellow-100 dark:bg-yellow-900/30',
      textColor: 'text-yellow-800 dark:text-yellow-300',
      dotColor: 'bg-yellow-500',
      animate: true
    },
    error: {
      label: '错误',
      icon: '\u2717',  // ✕
      bgColor: 'bg-red-100 dark:bg-red-900/30',
      textColor: 'text-red-800 dark:text-red-300',
      dotColor: 'bg-red-500',
      animate: true
    },
    offline: {
      label: '离线',
      icon: '\u25CB',  // ○
      bgColor: 'bg-gray-100 dark:bg-gray-700',
      textColor: 'text-gray-800 dark:text-gray-200',
      dotColor: 'bg-gray-500',
      animate: false  // Offline shouldn't pulse
    }
  };

  const config = statusConfig[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${config.bgColor} ${config.textColor} ${className}`}
      role="status"
      aria-label={`${config.label} 状态`}
    >
      <span className={`w-2 h-2 rounded-full ${config.dotColor} ${config.animate ? 'animate-pulse' : ''}`} />
      <span className="text-sm" aria-hidden="true">{config.icon}</span>
      {config.label}
    </span>
  );
};
