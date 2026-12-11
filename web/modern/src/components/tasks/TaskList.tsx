import React, { useMemo, useCallback } from 'react';
import type { Task } from '../../types';
import { TaskCard } from './TaskCard';

interface TaskListProps {
  tasks: Task[];
  onTaskClick: (task: Task) => void;
}

export const TaskList: React.FC<TaskListProps> = React.memo(({ tasks, onTaskClick }) => {
  // Group tasks by status for better organization
  const groupedTasks = useMemo(() => ({
    running: tasks.filter((t) => t.status === 'running' || t.status === 'active'),
    pending: tasks.filter((t) => t.status === 'pending'),
    waiting: tasks.filter((t) => t.status === 'waiting'),
    paused: tasks.filter((t) => t.status === 'paused'),
    completed: tasks.filter((t) => t.status === 'completed'),
    failed: tasks.filter((t) => t.status === 'failed'),
    cancelled: tasks.filter((t) => t.status === 'cancelled'),
    timeout: tasks.filter((t) => t.status === 'timeout'),
  }), [tasks]);

  const groupLabels: Record<keyof typeof groupedTasks, string> = useMemo(() => ({
    running: 'Running',
    pending: 'Pending',
    waiting: 'Waiting',
    paused: 'Paused',
    completed: 'Completed',
    failed: 'Failed',
    cancelled: 'Cancelled',
    timeout: 'Timeout',
  }), []);

  const groupColors: Record<keyof typeof groupedTasks, string> = useMemo(() => ({
    running: 'bg-blue-50 border-blue-200',
    pending: 'bg-yellow-50 border-yellow-200',
    waiting: 'bg-purple-50 border-purple-200',
    paused: 'bg-purple-50 border-purple-200',
    completed: 'bg-green-50 border-green-200',
    failed: 'bg-red-50 border-red-200',
    cancelled: 'bg-gray-50 border-gray-200',
    timeout: 'bg-orange-50 border-orange-200',
  }), []);

  const handleTaskClick = useCallback((task: Task) => {
    onTaskClick(task);
  }, [onTaskClick]);

  return (
    <div className="space-y-8">
      {Object.entries(groupedTasks).map(([status, statusTasks]) => {
        if (statusTasks.length === 0) return null;

        return (
          <div key={status} className={`${groupColors[status as keyof typeof groupedTasks]} rounded-lg border p-6`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-semibold text-gray-900">
                {groupLabels[status as keyof typeof groupedTasks]}
              </h2>
              <span className="bg-white px-3 py-1 rounded-full text-sm font-medium text-gray-700">
                {statusTasks.length}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {statusTasks.map((task) => (
                <TaskCard key={task.id} task={task} onClick={handleTaskClick} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
});

TaskList.displayName = 'TaskList';
