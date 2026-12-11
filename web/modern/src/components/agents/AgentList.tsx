import React, { useState, useMemo, useCallback } from 'react';
import type { Agent, AgentFilters } from '../../types/agent';
import { AgentCard } from './AgentCard';
import { AgentSearch } from './AgentSearch';
import { AgentDetailModal } from './AgentDetailModal';
import { sortAgentsByActivity } from '../../utils/workspace';

interface AgentListProps {
  agents: Agent[];
  onRefresh?: () => void | Promise<void>;
}

export const AgentList: React.FC<AgentListProps> = React.memo(
  ({ agents, onRefresh }) => {
    const [filters, setFilters] = useState<AgentFilters>({
      search: '',
      role: '',
      status: '',
      timeRange: '',
    });

    const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
    const [selectedAgents, setSelectedAgents] = useState<Set<string>>(
      new Set()
    );

    const handleFilterChange = useCallback((newFilters: AgentFilters) => {
      setFilters(newFilters);
    }, []);

    const handleResetFilters = useCallback(() => {
      setFilters({
        search: '',
        role: '',
        status: '',
        timeRange: '',
      });
    }, []);

    const handleViewDetails = useCallback((agent: Agent) => {
      setSelectedAgent(agent);
    }, []);

    const handleSelectAgent = useCallback((agentId: string) => {
      setSelectedAgents(prev => {
        const newSelected = new Set(prev);
        if (newSelected.has(agentId)) {
          newSelected.delete(agentId);
        } else {
          newSelected.add(agentId);
        }
        return newSelected;
      });
    }, []);

    const handleSelectAll = useCallback((filteredAgentIds: string[]) => {
      setSelectedAgents(prev => {
        if (prev.size === filteredAgentIds.length) {
          return new Set();
        } else {
          return new Set(filteredAgentIds);
        }
      });
    }, []);

    const filteredAgents = useMemo(() => {
      const matched = agents
        .filter(agent => {
          // 搜索过滤
          if (filters.search) {
            const searchLower = filters.search.toLowerCase();
            if (
              !agent.name.toLowerCase().includes(searchLower) &&
              !agent.id.toLowerCase().includes(searchLower)
            ) {
              return false;
            }
          }

          // 角色过滤
          if (
            filters.role &&
            agent.role.toLowerCase() !== filters.role.toLowerCase()
          ) {
            return false;
          }

          // 状态过滤
          if (filters.status && agent.status !== filters.status) {
            return false;
          }

          // 时间范围过滤
          if (filters.timeRange) {
            const now = new Date();
            const lastActive = new Date(agent.lastActiveTime);
            const diffMs = now.getTime() - lastActive.getTime();

            switch (filters.timeRange) {
              case '1h':
                if (diffMs > 3600000) return false;
                break;
              case '24h':
                if (diffMs > 86400000) return false;
                break;
              case '7d':
                if (diffMs > 604800000) return false;
                break;
              case '30d':
                if (diffMs > 2592000000) return false;
                break;
            }
          }

          return true;
        });
      // root 置顶，其余按活跃时间降序（最活跃的在前）
      return sortAgentsByActivity(matched);
    }, [agents, filters]);

    const filteredAgentIds = useMemo(
      () => filteredAgents.map(agent => agent.id),
      [filteredAgents]
    );

    return (
      <div>
        <AgentSearch
          filters={filters}
          onFiltersChange={handleFilterChange}
          onReset={handleResetFilters}
        />

        {/* 批量操作栏 */}
        {selectedAgents.size > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4 flex items-center justify-between">
            <span className="text-blue-800">
              已选择 {selectedAgents.size} 个智能体
            </span>
            <div className="flex gap-2">
              <button className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm">
                批量操作
              </button>
              <button
                onClick={() => setSelectedAgents(new Set())}
                className="px-4 py-2 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors text-sm"
              >
                取消选择
              </button>
            </div>
          </div>
        )}

        {/* 统计信息 */}
        <div className="mb-4 text-sm text-gray-600">
          显示 {filteredAgents.length} / {agents.length} 个智能体
        </div>

        {/* 全选按钮 */}
        {filteredAgents.length > 0 && (
          <div className="mb-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedAgents.size === filteredAgents.length}
                onChange={() => handleSelectAll(filteredAgentIds)}
                className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">
                全选
              </span>
            </label>
          </div>
        )}

        {/* 智能体列表 */}
        {filteredAgents.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredAgents.map(agent => (
              <div key={agent.id} className="relative">
                <input
                  type="checkbox"
                  checked={selectedAgents.has(agent.id)}
                  onChange={() => handleSelectAgent(agent.id)}
                  className="absolute top-4 left-4 w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500 z-10"
                />
                <AgentCard agent={agent} onViewDetails={handleViewDetails} />
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12 text-gray-500">
            <svg
              className="mx-auto h-12 w-12 text-gray-400 mb-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <p>没有找到匹配的智能体</p>
          </div>
        )}

        <AgentDetailModal
          agent={selectedAgent}
          isOpen={selectedAgent !== null}
          onClose={() => setSelectedAgent(null)}
          onChanged={onRefresh}
        />
      </div>
    );
  }
);

AgentList.displayName = 'AgentList';
