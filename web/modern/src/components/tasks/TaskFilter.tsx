import { Search, ArrowUpDown } from 'lucide-react';

type TaskStatus = 'all' | 'pending' | 'running' | 'waiting' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'timeout';
type SortOption = 'createdAt' | 'updatedAt' | 'progress' | 'title';
type SortOrder = 'asc' | 'desc';

interface TaskFilterProps {
  selectedStatus: TaskStatus;
  onStatusChange: (status: TaskStatus) => void;
  taskCounts: Record<string, number>;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  sortBy: SortOption;
  onSortChange: (option: SortOption) => void;
  sortOrder: SortOrder;
}

const statusLabels: Record<TaskStatus, string> = {
  all: 'All',
  pending: 'Pending',
  running: 'Running',
  waiting: 'Waiting',
  paused: 'Paused',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  timeout: 'Timeout',
};

const sortLabels: Record<SortOption, string> = {
  createdAt: 'Created Date',
  updatedAt: 'Updated Date',
  progress: 'Progress',
  title: 'Name',
};

export function TaskFilter({
  selectedStatus,
  onStatusChange,
  taskCounts,
  searchQuery,
  onSearchChange,
  sortBy,
  onSortChange,
  sortOrder,
}: TaskFilterProps) {
  return (
    <div className="bg-white rounded-md shadow-md p-6 mb-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Status Filters */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Status</label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(statusLabels) as TaskStatus[]).map((status) => (
              <button
                key={status}
                onClick={() => onStatusChange(status)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  selectedStatus === status
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {statusLabels[status]}
                <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-white/20">
                  {taskCounts[status] || 0}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Search */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Search</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search tasks..."
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
        </div>

        {/* Sort */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Sort By</label>
          <div className="flex gap-2">
            {(Object.keys(sortLabels) as SortOption[]).map((option) => (
              <button
                key={option}
                onClick={() => onSortChange(option)}
                className={`flex-1 px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                  sortBy === option
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <span>{sortLabels[option]}</span>
                {sortBy === option && (
                  <ArrowUpDown
                    className={`w-4 h-4 ${sortOrder === 'asc' ? 'rotate-180' : ''}`}
                  />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
