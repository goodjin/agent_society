import type { ReactNode } from 'react';

interface ResourceCardProps {
  title: string;
  value: number;
  icon: ReactNode;
  unit: string;
  color: 'blue' | 'green' | 'yellow' | 'purple' | 'red' | 'orange';
}

const colorClasses = {
  blue: {
    bg: 'bg-blue-50 dark:bg-blue-900/20',
    text: 'text-blue-600 dark:text-blue-400',
    border: 'border-blue-200 dark:border-blue-800',
    progress: 'bg-blue-600 dark:bg-blue-500',
  },
  green: {
    bg: 'bg-green-50 dark:bg-green-900/20',
    text: 'text-green-600 dark:text-green-400',
    border: 'border-green-200 dark:border-green-800',
    progress: 'bg-green-600 dark:bg-green-500',
  },
  yellow: {
    bg: 'bg-yellow-50 dark:bg-yellow-900/20',
    text: 'text-yellow-600 dark:text-yellow-400',
    border: 'border-yellow-200 dark:border-yellow-800',
    progress: 'bg-yellow-600 dark:bg-yellow-500',
  },
  purple: {
    bg: 'bg-purple-50 dark:bg-purple-900/20',
    text: 'text-purple-600 dark:text-purple-400',
    border: 'border-purple-200 dark:border-purple-800',
    progress: 'bg-purple-600 dark:bg-purple-500',
  },
  red: {
    bg: 'bg-red-50 dark:bg-red-900/20',
    text: 'text-red-600 dark:text-red-400',
    border: 'border-red-200 dark:border-red-800',
    progress: 'bg-red-600 dark:bg-red-500',
  },
  orange: {
    bg: 'bg-orange-50 dark:bg-orange-900/20',
    text: 'text-orange-600 dark:text-orange-400',
    border: 'border-orange-200 dark:border-orange-800',
    progress: 'bg-orange-600 dark:bg-orange-500',
  },
};

export function ResourceCard({ title, value, icon, unit, color }: ResourceCardProps) {
  const classes = colorClasses[color];
  const displayValue = Math.round(value);

  return (
    <div className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border ${classes.border} p-6`}>
      <div className="flex items-center justify-between mb-4">
        <div className={`p-2 rounded-lg ${classes.bg}`}>{icon}</div>
        <span className={`text-2xl font-bold ${classes.text}`}>
          {displayValue}
          <span className="text-sm font-normal text-gray-500 dark:text-gray-400 ml-1">{unit}</span>
        </span>
      </div>
      <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">{title}</h3>
      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
        <div
          className={`h-2 rounded-full transition-all duration-300 ${classes.progress}`}
          style={{ width: `${Math.min(displayValue, 100)}%` }}
        />
      </div>
      {displayValue > 80 && (
        <p className="text-xs text-red-600 dark:text-red-400 mt-2">警告: 使用率过高</p>
      )}
    </div>
  );
}
