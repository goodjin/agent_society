import type { Agent } from '../types/agent';

const toActivityTimestamp = (value: string | undefined | null): number => {
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
};

/**
 * 智能体列表统一排序：root 置顶，其余按最近活跃时间降序；
 * 活跃时间相同（或缺失）时按 id 排序保证结果稳定。
 */
export const sortAgentsByActivity = (items: Agent[]): Agent[] => {
  return [...items].sort((a, b) => {
    if (a.id === 'root') return -1;
    if (b.id === 'root') return 1;
    const diff =
      toActivityTimestamp(b.lastActiveTime) -
      toActivityTimestamp(a.lastActiveTime);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
};

export const sortWorkspaceAgents = sortAgentsByActivity;
