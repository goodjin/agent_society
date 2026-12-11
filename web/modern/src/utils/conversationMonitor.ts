import type { StructuredMessagesPayload } from '../types';

export interface ReplyWatch {
  id: string;
  agentId: string;
  messageId?: string;
  taskId?: string;
  startedAt: number;
  baselineMessageIds: string[];
}

export const REPLY_WARNING_MS = 120_000;

/** Match the submitted message, never treat unrelated agent traffic as its reply. */
export function hasReplyOutcome(
  watch: ReplyWatch,
  payload: StructuredMessagesPayload
): boolean {
  if (payload.structured.available) {
    return payload.turns.some(turn => {
      const matches = watch.messageId
        ? turn.trigger?.messageId === watch.messageId
        : turn.trigger?.sourceId === 'user' &&
          turn.taskId === watch.taskId &&
          Date.parse(turn.startedAt ?? '') >= watch.startedAt;
      return (
        matches &&
        !turn.metadata?.fallbackInitiated &&
        ['replied', 'failed', 'interrupted'].includes(turn.outcome ?? '')
      );
    });
  }
  return payload.messages.some(
    message =>
      !watch.baselineMessageIds.includes(message.id) &&
      message.from === watch.agentId &&
      message.to === 'user' &&
      (!watch.taskId || message.taskId === watch.taskId) &&
      new Date(message.timestamp).getTime() >= watch.startedAt
  );
}

export const isActiveSessionPhase = (phase?: string) =>
  [
    'preparing',
    'initializing',
    'creating',
    'prompting',
    'awaiting_reply',
    'recovering',
  ].includes(phase ?? '');

export function sessionPhaseLabel(phase?: string): string {
  const labels: Record<string, string> = {
    preparing: '正在准备连接',
    initializing: '正在初始化',
    creating: '正在创建会话',
    prompting: '正在处理',
    awaiting_reply: '等待确认',
    recovering: '正在恢复会话',
  };
  return labels[phase ?? ''] ?? '等待处理';
}
