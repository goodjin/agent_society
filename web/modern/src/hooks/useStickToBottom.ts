/**
 * 聊天区滚动跟随
 *
 * 规则：
 * - 进入会话（首次内容上屏）直接贴在最底部；
 * - 内容变化时若用户在底部附近，自动保持贴在最底部；
 * - 只有用户手动向上滚动离开底部才停止跟随，并累计“新消息”数量；
 *   此时保持用户拉动到的位置，不再自动下坠；
 * - 用户滚回底部（或点击“回到底部”）恢复跟随并清零计数；
 * - 程序触发的滚动在短时间内不会被打断判定。
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** 距底部多少像素以内算“在底部” */
export const BOTTOM_THRESHOLD_PX = 80;
/** 程序滚动后忽略滚动判定的时长（毫秒） */
const PROGRAMMATIC_SCROLL_GRACE_MS = 700;

export interface StickToBottomApi {
  /** 挂到滚动容器上 */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** 当前是否自动跟随底部 */
  isFollowing: boolean;
  /** 停止跟随期间累计的新内容批次数 */
  newCount: number;
  /** 滚动到底部（默认平滑） */
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  /** 立即回到底部并恢复自动跟随 */
  snapToBottom: () => void;
  /** 清零新内容计数 */
  clearNewCount: () => void;
}

export const useStickToBottom = (contentKey: unknown): StickToBottomApi => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isFollowingRef = useRef(true);
  const suppressUntilRef = useRef(0);
  const hasInitialScrollRef = useRef(false);
  const [isFollowing, setIsFollowing] = useState(true);
  const [newCount, setNewCount] = useState(0);

  const setFollowing = useCallback((value: boolean) => {
    if (isFollowingRef.current !== value) {
      isFollowingRef.current = value;
      setIsFollowing(value);
    }
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const container = containerRef.current;
    if (!container) return;
    suppressUntilRef.current = Date.now() + PROGRAMMATIC_SCROLL_GRACE_MS;
    container.scrollTo({ top: container.scrollHeight, behavior });
  }, []);

  const clearNewCount = useCallback(() => setNewCount(0), []);

  const snapToBottom = useCallback(() => {
    setFollowing(true);
    setNewCount(0);
    scrollToBottom('auto');
  }, [scrollToBottom, setFollowing]);

  // 滚动监听：判断用户是否离开底部
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleScroll = () => {
      if (Date.now() < suppressUntilRef.current) return;
      const distance =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distance > BOTTOM_THRESHOLD_PX) {
        setFollowing(false);
      } else {
        setFollowing(true);
        setNewCount(0);
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [setFollowing]);

  // 内容变化：跟随则贴底，否则累计新内容（计数放到下一帧，避免 effect 内同步触发级联渲染）
  useEffect(() => {
    if (contentKey === undefined || contentKey === null) return;
    if (!hasInitialScrollRef.current) {
      hasInitialScrollRef.current = true;
      const container = containerRef.current;
      if (container) {
        suppressUntilRef.current = Date.now() + PROGRAMMATIC_SCROLL_GRACE_MS;
        container.scrollTop = container.scrollHeight;
      }
      return;
    }
    if (isFollowingRef.current) {
      scrollToBottom('smooth');
      return;
    }
    const frame = requestAnimationFrame(() => {
      setNewCount(count => count + 1);
    });
    return () => cancelAnimationFrame(frame);
  }, [contentKey, scrollToBottom]);

  // 内容真实高度变化（虚拟条目挂载测高、图片加载等）时保持贴底：
  // 这些变化不会体现为 contentKey 变化，靠观察容器子元素的高度捕捉。
  // 程序滚动（平滑动画进行中）与用户翻阅期间不干预。
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    const glueToBottom = () => {
      if (Date.now() < suppressUntilRef.current) return;
      if (!isFollowingRef.current) return;
      if (container.scrollHeight - container.scrollTop - container.clientHeight <= 0)
        return;
      container.scrollTop = container.scrollHeight;
    };

    const observer = new ResizeObserver(() => glueToBottom());
    observer.observe(container);
    for (const child of Array.from(container.children)) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [contentKey]);

  return {
    containerRef,
    isFollowing,
    newCount,
    scrollToBottom,
    snapToBottom,
    clearNewCount,
  };
};
