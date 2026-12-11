import { useState, useMemo, useEffect } from 'react';
import type { FormEvent } from 'react';
import { TaskList } from '../components/tasks/TaskList';
import { TaskFilter } from '../components/tasks/TaskFilter';
import { TaskDetailModal } from '../components/tasks/TaskDetailModal';
import type { Task } from '../types';
import { taskMatchesStatus, tasksApi } from '../services/api';
import { getCollectionViewState } from './pageState';

type TaskStatus =
  | 'all'
  | 'pending'
  | 'running'
  | 'waiting'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timeout';
type SortOption = 'createdAt' | 'updatedAt' | 'progress' | 'title';
type SortOrder = 'asc' | 'desc';

export function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<TaskStatus>('all');
  const [sortBy, setSortBy] = useState<SortOption>('createdAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requirementText, setRequirementText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const loadTasks = async (options: { showLoading?: boolean } = {}) => {
    if (options.showLoading !== false) {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await tasksApi.getAll();
      if (response.success && response.data) {
        setTasks(response.data.tasks);
        return response.data.tasks;
      } else {
        setError(response.error || 'Failed to load tasks');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      if (options.showLoading !== false) {
        setLoading(false);
      }
    }
    return [];
  };

  // Load tasks from API
  useEffect(() => {
    loadTasks();
  }, []);

  // Reload tasks when modal closes (in case task was updated)
  useEffect(() => {
    if (!isModalOpen) {
      const loadTasks = async () => {
        try {
          const response = await tasksApi.getAll();
          if (response.success && response.data) {
            setTasks(response.data.tasks);
          }
        } catch (err) {
          console.error('Failed to reload tasks:', err);
        }
      };
      loadTasks();
    }
  }, [isModalOpen]);

  const handleSubmitRequirement = async (event: FormEvent) => {
    event.preventDefault();
    const text = requirementText.trim();
    if (!text) {
      setSubmitError('请输入任务需求。');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    try {
      const response = await tasksApi.create({ text });
      if (!response.success || !response.data?.taskId) {
        setSubmitError(response.error || '任务提交失败');
        return;
      }

      setRequirementText('');
      setSubmitMessage(`任务已提交：${response.data.taskId}`);
      const refreshedTasks = await loadTasks({ showLoading: false });
      const createdTask =
        refreshedTasks.find(task => task.id === response.data?.taskId) ||
        response.data.task;
      if (createdTask) {
        setSelectedTask(createdTask);
        setIsModalOpen(true);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '任务提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  // Filter and sort tasks
  const filteredAndSortedTasks = useMemo(() => {
    let filtered = tasks;

    // Filter by status
    if (selectedStatus !== 'all') {
      filtered = filtered.filter(task =>
        taskMatchesStatus(task, selectedStatus)
      );
    }

    // Filter by search query
    if (searchQuery) {
      filtered = filtered.filter(
        task =>
          task.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          task.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (task.objective &&
            task.objective.toLowerCase().includes(searchQuery.toLowerCase()))
      );
    }

    // Sort tasks
    filtered = [...filtered].sort((a, b) => {
      let comparison = 0;

      if (sortBy === 'progress') {
        const aProgress = a.progress?.percentage || 0;
        const bProgress = b.progress?.percentage || 0;
        comparison = aProgress - bProgress;
      } else if (sortBy === 'title') {
        comparison = a.name.localeCompare(b.name);
      } else {
        comparison =
          new Date(a[sortBy] || a.createdAt).getTime() -
          new Date(b[sortBy] || b.createdAt).getTime();
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return filtered;
  }, [tasks, selectedStatus, sortBy, sortOrder, searchQuery]);

  // Count tasks by status
  const taskCounts = useMemo(() => {
    return {
      all: tasks.length,
      pending: tasks.filter(t => t.status === 'pending').length,
      in_progress: tasks.filter(t => taskMatchesStatus(t, 'running')).length,
      completed: tasks.filter(t => t.status === 'completed').length,
      failed: tasks.filter(t => t.status === 'failed').length,
      cancelled: tasks.filter(t => t.status === 'cancelled').length,
      running: tasks.filter(t => taskMatchesStatus(t, 'running')).length,
      waiting: tasks.filter(t => t.status === 'waiting').length,
      paused: tasks.filter(t => t.status === 'paused').length,
      timeout: tasks.filter(t => t.status === 'timeout').length,
    };
  }, [tasks]);

  const viewState = getCollectionViewState({
    loading,
    error,
    totalItems: tasks.length,
    visibleItems: filteredAndSortedTasks.length,
  });

  const handleTaskClick = (task: Task) => {
    setSelectedTask(task);
    setIsModalOpen(true);
  };

  const handleModalClose = () => {
    setIsModalOpen(false);
    setSelectedTask(null);
  };

  const handleStatusChange = (status: TaskStatus) => {
    setSelectedStatus(status);
  };

  const handleSortChange = (option: SortOption) => {
    if (sortBy === option) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(option);
      setSortOrder('desc');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <div className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-gray-900 mb-2">
            Task Management
          </h1>
          <p className="text-gray-600">
            Monitor and manage tasks assigned to your AI agents
          </p>
        </div>

        <form
          onSubmit={handleSubmitRequirement}
          className="mb-6 bg-white border border-gray-200 rounded-lg shadow-sm p-4"
        >
          <label
            htmlFor="task-requirement"
            className="block text-sm font-semibold text-gray-700 mb-2"
          >
            Submit Requirement
          </label>
          <textarea
            id="task-requirement"
            value={requirementText}
            onChange={event => setRequirementText(event.target.value)}
            placeholder="Describe the task you want Root to delegate and execute..."
            className="w-full min-h-28 p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-y"
            disabled={submitting}
          />
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              {submitError && (
                <span className="text-red-700">提交失败：{submitError}</span>
              )}
              {submitMessage && !submitError && (
                <span className="text-green-700">{submitMessage}</span>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting || !requirementText.trim()}
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Task'}
            </button>
          </div>
        </form>

        {/* Filter and Search */}
        <TaskFilter
          selectedStatus={selectedStatus}
          onStatusChange={handleStatusChange}
          taskCounts={taskCounts}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sortBy={sortBy}
          onSortChange={handleSortChange}
          sortOrder={sortOrder}
        />

        {/* Task List */}
        {viewState === 'loading' ? (
          <div className="text-center py-12">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            <p className="mt-4 text-gray-600">正在加载任务数据...</p>
          </div>
        ) : viewState === 'error' ? (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
            任务数据加载失败：{error}
          </div>
        ) : viewState === 'empty' || viewState === 'filtered-empty' ? (
          <div className="text-center py-12 bg-white rounded-lg shadow">
            <p className="text-gray-500 text-lg">
              {viewState === 'empty'
                ? '暂无任务数据'
                : '没有匹配筛选条件的任务'}
            </p>
            <p className="text-gray-400 mt-2">
              {viewState === 'empty'
                ? '后端 /api/tasks 当前没有返回可展示的任务。'
                : '请调整状态筛选或搜索关键词。'}
            </p>
          </div>
        ) : (
          <TaskList
            tasks={filteredAndSortedTasks}
            onTaskClick={handleTaskClick}
          />
        )}

        {/* Task Detail Modal */}
        {isModalOpen && selectedTask && (
          <TaskDetailModal task={selectedTask} onClose={handleModalClose} />
        )}
      </div>
    </div>
  );
}
