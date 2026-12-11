import React from 'react';
import type { Message } from '../../types';
import { MessageItem } from './MessageItem';
import { LoadMoreTurnsButton } from './StructuredConversationHistory';
import { VirtualItemWindow } from './VirtualItemWindow';
import { useStickToBottom } from '../../hooks/useStickToBottom';

interface MessageListProps {
  messages: Message[];
  currentAgentId?: string;
  isLoading?: boolean;
  /** 是否还有更早的历史（由页面分页控制时传入） */
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  /**
   * 页面持有的滚动容器。传入后 MessageList 不再自建滚动容器，
   * 贴底滚动也交由页面管理。
   */
  scrollRootRef?: React.RefObject<HTMLElement | null>;
}

const estimateMessageHeight = () => 110;

/**
 * 平铺消息列表（结构化视图不可用时的降级渲染）。
 * 自动滚动到底部；视口外条目以占位高度虚拟渲染。
 */
export const MessageList: React.FC<MessageListProps> = ({
  messages,
  currentAgentId,
  isLoading = false,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  scrollRootRef,
}) => {
  const hasPageRoot = Boolean(scrollRootRef);
  const lastMessage = messages.at(-1);
  const contentKey = `${messages.length}-${lastMessage ? lastMessage.id : ''}`;
  // embedded 模式下贴底滚动由页面管理，这里传 null 禁用内容跟随
  const { containerRef: stickContainerRef } = useStickToBottom(
    hasPageRoot ? null : contentKey
  );
  const containerRef = hasPageRoot ? scrollRootRef! : stickContainerRef;

  if (isLoading && messages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="mb-2 inline-block h-8 w-8 animate-spin rounded-full border-b-2 border-blue-600" />
          <p className="text-gray-500 dark:text-gray-400">加载消息中...</p>
        </div>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center text-gray-500 dark:text-gray-400">
          <svg
            className="mx-auto mb-4 h-16 w-16 text-gray-300 dark:text-gray-700"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
          <p className="mb-1 text-lg font-medium">暂无消息</p>
          <p className="text-sm">开始与智能体对话吧</p>
        </div>
      </div>
    );
  }

  const body = (
    <div className="px-4 py-4">
      <LoadMoreTurnsButton
        hasMore={hasMore}
        loading={isLoadingMore}
        onClick={() => onLoadMore?.()}
      />
      <VirtualItemWindow
        items={messages}
        getItemKey={(message: Message) => message.id}
        estimateHeight={estimateMessageHeight}
        scrollRootRef={containerRef}
        renderItem={(message: Message) => (
          <MessageItem message={message} currentAgentId={currentAgentId} />
        )}
      />
      {isLoading && (
        <div className="flex justify-center py-2">
          <div className="inline-block h-6 w-6 animate-spin rounded-full border-b-2 border-blue-600" />
        </div>
      )}
    </div>
  );

  if (hasPageRoot) {
    return (
      <div className="py-2" data-testid="flat-messages">
        {body}
      </div>
    );
  }

  return (
    <div
      ref={stickContainerRef}
      className="ws-scroll flex-1 overflow-y-auto"
      data-testid="flat-messages"
    >
      {body}
    </div>
  );
};
