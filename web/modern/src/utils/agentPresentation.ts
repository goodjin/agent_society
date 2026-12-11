import type { Agent } from '../types/agent';
import type { AgentHostSessionState } from '../services/api';
import { isActiveSessionPhase } from './conversationMonitor';

export type RoundIndicator = {
  label: string;
  tone: 'progress' | 'confirm' | 'error' | 'inactive';
};

export function latestSessionForAgent(sessions: AgentHostSessionState[], agentId: string) {
  const time = (value?: number | string) => typeof value === 'number' ? value : Date.parse(value ?? '') || 0;
  return sessions.filter(session => session.agentId === agentId)
    .reduce<AgentHostSessionState | undefined>((latest, session) =>
      !latest || time(session.updatedAt) >= time(latest.updatedAt) ? session : latest, undefined);
}

export function roundIndicator(agent: Agent, session?: AgentHostSessionState): RoundIndicator | null {
  const lifecycle = (agent.lifecycleStatus ?? '').toLowerCase();
  const compute = (agent.computeStatus ?? '').toLowerCase();
  const failed = agent.status === 'error' || session?.lastOutcome === 'failed';
  // 生命周期是终态，旧槽位的创建/恢复阶段不能使已终止的智能体重新变成运行中。
  if (lifecycle === 'terminated' || agent.status === 'offline') {
    return { label: failed ? '请求失败 · 已终止' : '已终止', tone: 'error' };
  }
  if (lifecycle === 'paused' || compute === 'paused') {
    return { label: '已暂停', tone: 'inactive' };
  }
  if (compute === 'stopped' || compute === 'terminating' || session?.lastOutcome === 'interrupted') {
    return { label: '已打断', tone: 'error' };
  }
  if (failed) return { label: '请求失败', tone: 'error' };
  if ((session?.pendingRequests ?? 0) > 0 || session?.phase === 'awaiting_reply') {
    return { label: '待确认', tone: 'confirm' };
  }
  // 已完成的轮次不被残留 computeStatus 覆盖。
  if (session?.lastOutcome === 'completed') return null;
  if (isActiveSessionPhase(session?.phase) || compute === 'waiting_llm' || compute === 'processing') {
    return { label: '进行中', tone: 'progress' };
  }
  return null;
}
