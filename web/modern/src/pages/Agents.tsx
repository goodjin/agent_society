import React, { useEffect, useState } from 'react';
import type { Agent } from '../types/agent';
import { AgentList } from '../components/agents/AgentList';
import { agentsApi } from '../services/api';
import { getCollectionViewState } from './pageState';

export const Agents: React.FC = () => {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const viewState = getCollectionViewState({
    loading,
    error,
    totalItems: agents.length,
  });

  const loadAgents = async (showLoading = true) => {
    if (showLoading) {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await agentsApi.getAll();
      if (response.success && response.data) {
        setAgents(response.data.agents);
      } else {
        setError(response.error || '智能体数据加载失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '智能体数据加载失败');
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadAgents();
  }, []);

  return (
    <div className="space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 dark:text-gray-100">
            智能体管理
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            查看和管理所有智能体
          </p>
        </div>
        <button
          disabled
          className="px-4 py-2 bg-gray-300 text-gray-600 rounded-lg cursor-not-allowed transition-colors flex items-center gap-2"
          title="当前页面仅展示后端真实智能体数据"
        >
          <svg
            className="w-5 h-5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path d="M12 4v16m8-8H4" />
          </svg>
          创建智能体
        </button>
      </div>

      {/* 智能体列表 */}
      {viewState === 'loading' ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">
            正在加载智能体数据...
          </p>
        </div>
      ) : viewState === 'error' ? (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
          智能体数据加载失败：{error}
        </div>
      ) : viewState === 'empty' ? (
        <div className="text-center py-12 bg-white dark:bg-gray-800 rounded-lg shadow">
          <p className="text-gray-600 dark:text-gray-300 text-lg">
            暂无智能体数据
          </p>
          <p className="text-gray-400 dark:text-gray-500 mt-2">
            后端 /api/agents 当前没有返回可展示的智能体。
          </p>
        </div>
      ) : (
        <AgentList agents={agents} onRefresh={() => loadAgents(false)} />
      )}
    </div>
  );
};
