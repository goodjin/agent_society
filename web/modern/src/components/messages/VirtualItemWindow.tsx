/**
 * 虚拟条目窗口
 *
 * 长会话不做全量渲染：只有接近视口（上下留出预热边距）的条目才挂载真实内容，
 * 其余条目以“最后测得高度 / 估算高度”的占位块存在，保证滚动条稳定且 DOM 常驻量有上限。
 * 挂载过的条目在滚出预热区后卸载，只保留测得高度。
 */

import React, { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface VirtualItemWindowProps<T> {
  items: T[];
  /** 稳定 key（卸载/挂载之间保持高度映射） */
  getItemKey: (item: T, index: number) => string;
  /** 未测得高度时的估算值 */
  estimateHeight: (item: T, index: number) => number;
  renderItem: (item: T, index: number) => ReactNode;
  /** 滚动容器（IntersectionObserver 的 root） */
  scrollRootRef: React.RefObject<HTMLElement | null>;
  /** 视口上下额外预热距离（像素） */
  rootMargin?: number;
  className?: string;
  testId?: string;
}

const VIRTUAL_PLACEHOLDER = 'virtual-placeholder';
const VIRTUAL_MOUNTED = 'virtual-mounted';

export function VirtualItemWindow<T>({
  items,
  getItemKey,
  estimateHeight,
  renderItem,
  scrollRootRef,
  rootMargin = 1200,
  className,
  testId,
}: VirtualItemWindowProps<T>) {
  /** 已挂载内容的条目 key 集合 */
  const [mountedKeys, setMountedKeys] = useState<Set<string>>(() => new Set());
  /** key -> 测得高度（卸载后作为占位高度） */
  const [heights, setHeights] = useState<Record<string, number>>({});

  const rowRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());
  const mountedKeysRef = useRef<Set<string>>(mountedKeys);
  mountedKeysRef.current = mountedKeys;

  // 兼容 item 列表变化：清掉已不存在的 key
  useEffect(() => {
    const validKeys = new Set(items.map((item, index) => getItemKey(item, index)));
    setMountedKeys(previous => {
      const next = new Set([...previous].filter(key => validKeys.has(key)));
      return next.size === previous.size ? previous : next;
    });
    setHeights(previous => {
      const next: Record<string, number> = {};
      let changed = false;
      for (const [key, value] of Object.entries(previous)) {
        if (validKeys.has(key)) {
          next[key] = value;
        } else {
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [items, getItemKey]);

  useEffect(() => {
    const root = scrollRootRef.current;

    const observeTargets = () => {
      const targets: Element[] = [];
      rowRefs.current.forEach(node => {
        if (node) targets.push(node);
      });
      return targets;
    };

    if (typeof IntersectionObserver === 'undefined') {
      // 环境不支持时退化为全量渲染
      setMountedKeys(new Set(items.map((item, index) => getItemKey(item, index))));
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        setMountedKeys(previous => {
          const next = new Set(previous);
          const measured: Record<string, number> = {};
          let measuredChanged = false;

          for (const entry of entries) {
            const target = entry.target as HTMLElement;
            const key = target.dataset.virtualKey;
            if (!key) continue;
            if (entry.isIntersecting) {
              next.add(key);
            } else {
              const height = target.offsetHeight;
              if (height > 0) {
                measured[key] = height;
                measuredChanged = true;
              }
              next.delete(key);
            }
          }

          if (measuredChanged) {
            setHeights(h => ({ ...h, ...measured }));
          }
          if (next.size === previous.size) {
            let identical = true;
            for (const key of next) {
              if (!previous.has(key)) {
                identical = false;
                break;
              }
            }
            if (identical) return previous;
          }
          return next;
        });
      },
      {
        root: root ?? null,
        rootMargin: `${rootMargin}px 0px ${rootMargin}px 0px`,
        threshold: 0,
      }
    );

    const firstObserveTimer = window.setTimeout(() => {
      for (const target of observeTargets()) observer.observe(target);
    }, 0);

    return () => {
      window.clearTimeout(firstObserveTimer);
      observer.disconnect();
    };
    // items 变化（含加载更多后新增节点）时重新挂载观察器
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, rootMargin, scrollRootRef]);

  return (
    <div className={className} data-testid={testId}>
      {items.map((item, index) => {
        const key = getItemKey(item, index);
        const isMounted = mountedKeys.has(key);
        const height = heights[key] ?? estimateHeight(item, index);
        return (
          <div
            key={key}
            data-virtual-key={key}
            data-virtual-state={isMounted ? VIRTUAL_MOUNTED : VIRTUAL_PLACEHOLDER}
            ref={node => {
              rowRefs.current.set(key, node);
            }}
          >
            {isMounted ? (
              renderItem(item, index)
            ) : (
              <div style={{ height }} aria-hidden="true" data-testid="virtual-spacer" />
            )}
          </div>
        );
      })}
    </div>
  );
}
