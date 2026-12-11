import React, { useState, useEffect } from 'react';
import type { Message, StructuredMessagesPayload } from '../types';
import { MessageList } from '../components/messages/MessageList';
import { StructuredConversationHistory } from '../components/messages/StructuredConversationHistory';
import { messagesApi } from '../services/api';

/**
 * Messages 页面
 * 显示所有消息，支持按任务和智能体过滤
 */
export const Messages: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [structuredHistory, setStructuredHistory] =
    useState<StructuredMessagesPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentAgentId] = useState<string | undefined>('root');
  const [filterTaskId, setFilterTaskId] = useState<string>('');
  const [filterAgentId, setFilterAgentId] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('');

  // 加载消息
  useEffect(() => {
    loadMessages();
  }, [filterTaskId, filterAgentId, filterType]);

  const loadMessages = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await messagesApi.getStructured({
        taskId: filterTaskId.trim() || undefined,
        agentId: filterAgentId.trim() || undefined,
        type: filterType || undefined,
      });

      if (result.success && result.data) {
        setStructuredHistory(result.data);
        setMessages(result.data.messages);
      } else {
        setStructuredHistory(null);
        setMessages([]);
        setError(result.error || '消息数据加载失败');
      }
    } catch (error) {
      console.error('加载消息失败:', error);
      setStructuredHistory(null);
      setMessages([]);
      setError(error instanceof Error ? error.message : '消息数据加载失败');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="h-full flex flex-col">
      {/* 页面标题和过滤器 */}
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">
              消息中心
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              查看所有对话消息
            </p>
          </div>
        </div>

        {/* 过滤器 */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="flex-1">
            <input
              type="text"
              placeholder="按任务 ID 过滤..."
              value={filterTaskId}
              onChange={e => setFilterTaskId(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-800 dark:text-white"
            />
          </div>
          <div className="flex-1">
            <input
              type="text"
              placeholder="按智能体 ID 过滤..."
              value={filterAgentId}
              onChange={e => setFilterAgentId(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-800 dark:text-white"
            />
          </div>
          <div className="w-full md:w-48">
            <select
              value={filterType}
              onChange={e => setFilterType(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-800 dark:text-white"
              aria-label="按消息类型过滤"
            >
              <option value="">全部类型</option>
              <option value="user">用户</option>
              <option value="agent">智能体</option>
              <option value="system">系统</option>
              <option value="tool">工具</option>
              <option value="error">错误</option>
            </select>
          </div>
          {(filterTaskId || filterAgentId || filterType) && (
            <button
              onClick={() => {
                setFilterTaskId('');
                setFilterAgentId('');
                setFilterType('');
              }}
              className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
            >
              清除过滤
            </button>
          )}
        </div>
      </div>

      {/* 消息列表 */}
      {error ? (
        <div className="m-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      ) : structuredHistory?.structured?.available &&
        structuredHistory.turns.length > 0 ? (
        <StructuredConversationHistory
          turns={structuredHistory.turns}
          compressionSummaries={structuredHistory.compressionSummaries}
          isLoading={isLoading}
        />
      ) : (
        <MessageList
          messages={messages}
          currentAgentId={currentAgentId}
          isLoading={isLoading}
        />
      )}
    </div>
  );
};
