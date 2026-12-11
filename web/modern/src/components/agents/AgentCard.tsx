import React, { memo } from 'react';
import type { Agent } from '../../types/agent';
import { StatusBadge } from '../common/StatusBadge';
import { Card } from '../common/Card';
import { formatRelativeTime } from '../../utils/format';

interface AgentCardProps {
  agent: Agent;
  onViewDetails: (agent: Agent) => void;
  onClick?: () => void;
}

export const AgentCard: React.FC<AgentCardProps> = memo(
  ({ agent, onViewDetails }) => {
    const lastActiveText = agent.lastActiveTime
      ? formatRelativeTime(agent.lastActiveTime)
      : '未知';

    return (
      <Card
        className="hover:shadow-lg transition-shadow cursor-pointer"
        onClick={() => onViewDetails(agent)}
      >
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-lg flex items-center justify-center text-white font-bold text-lg"
              style={{ background: 'var(--gradient-brand)' }}
            >
              {agent.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h3 className="font-semibold text-gray-800 dark:text-gray-100">
                {agent.name}
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {agent.role}
              </p>
            </div>
          </div>
          <StatusBadge status={agent.status} />
        </div>

        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-500">ID:</span>
            <span className="text-gray-700 dark:text-gray-300 font-mono text-xs">
              {agent.id}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">消息数:</span>
            <span className="text-gray-700 dark:text-gray-300 font-medium">
              {agent.messageCount}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">活跃时间:</span>
            <span className="text-gray-700 dark:text-gray-300">
              {lastActiveText}
            </span>
          </div>
        </div>

        {agent.capabilities && agent.capabilities.length > 0 && (
          <div className="mt-4 pt-3 border-t border-gray-200 dark:border-gray-700">
            <div className="flex flex-wrap gap-1.5">
              {agent.capabilities.slice(0, 3).map((capability, index) => (
                <span
                  key={index}
                  className="px-2 py-1 bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 rounded text-xs font-medium"
                >
                  {capability}
                </span>
              ))}
              {agent.capabilities.length > 3 && (
                <span className="px-2 py-1 bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400 rounded text-xs">
                  +{agent.capabilities.length - 3}
                </span>
              )}
            </div>
          </div>
        )}
      </Card>
    );
  }
);

AgentCard.displayName = 'AgentCard';
