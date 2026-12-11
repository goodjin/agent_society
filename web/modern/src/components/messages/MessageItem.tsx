import React from 'react';
import type { Message } from '../../types';
import { MessageBubble } from './MessageBubble';
import type { BubbleMetaField, BubbleTone } from './MessageBubble';
import { presentMessage, presentError } from '../../utils/messagePresentation';

interface MessageItemProps {
  message: Message;
  currentAgentId?: string;
}

const messageTones: Record<string, BubbleTone> = {
  user: 'user',
  system: 'system',
  error: 'error',
};

const getMessageTone = (type: string): BubbleTone =>
  messageTones[type] || 'agent';

/**
 * 单条平铺消息：气泡只展示内容，元信息收进“查看详情”。
 */
export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  currentAgentId,
}) => {
  const isSent = message.agentId === currentAgentId;
  const presentation =
    message.type === 'user' || message.from === 'user'
      ? { content: message.content, reasoning: '', isError: false }
      : presentMessage(message.content);
  const detailFields: BubbleMetaField[] = [
    { label: '消息 ID', value: message.id, mono: true },
    { label: '类型', value: message.type },
    { label: '发送者', value: message.agentId || '-', mono: true },
    { label: '任务', value: message.taskId || '-', mono: true },
    {
      label: '时间',
      value: new Date(message.timestamp).toLocaleString('zh-CN'),
    },
  ];

  const footer =
    message.artifactReferences && message.artifactReferences.length > 0 ? (
      <div className="mt-3 flex flex-wrap gap-2">
        {message.artifactReferences.map(artifact => (
          <a
            key={`${message.id}-${artifact.id}`}
            href={`/artifacts?artifactId=${encodeURIComponent(artifact.id)}&expectedVersion=${encodeURIComponent(artifact.version || '')}`}
            className={`inline-flex items-center rounded px-2 py-1 text-xs font-medium ${
              isSent
                ? 'bg-white/20 text-white hover:bg-white/30'
                : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-100'
            }`}
            title={`工件引用: ${artifact.ref}`}
          >
            {artifact.name || artifact.id}
          </a>
        ))}
      </div>
    ) : undefined;

  return (
    <MessageBubble
      align={isSent ? 'right' : 'left'}
      tone={presentation.isError ? 'error' : getMessageTone(message.type)}
      content={
        message.type === 'error'
          ? presentError(presentation.content)
          : presentation.content
      }
      reasoning={presentation.reasoning}
      detailTitle="消息详情"
      detailFields={detailFields}
      detailRaw={message}
      footer={footer}
      testId={`flat-message-${message.type}`}
    />
  );
};
