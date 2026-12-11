/**
 * VirtualList Component
 * Efficiently renders large lists by only rendering visible items
 */

import React, {
  useRef,
  useState,
  useMemo,
  useCallback,
} from 'react';
import type { ReactNode } from 'react';

interface VirtualListProps<T> {
  /**
   * Array of items to render
   */
  items: T[];

  /**
   * Render function for each item
   */
  renderItem: (item: T, index: number) => ReactNode;

  /**
   * Estimated height of each item in pixels
   * Used for initial calculation before actual measurements
   */
  itemHeight: number;

  /**
   * Height of the visible viewport in pixels
   */
  height: number;

  /**
   * Optional key extractor for items
   * Defaults to using index
   */
  getItemKey?: (item: T, index: number) => string | number;

  /**
   * Number of extra items to render above/below visible area
   * Helps prevent empty space during fast scrolling
   * @default 5
   */
  overscan?: number;

  /**
   * Optional callback when scroll position changes
   */
  onScroll?: (scrollTop: number) => void;

  /**
   * Optional class name for the container
   */
  className?: string;

  /**
   * Optional width of the container
   * @default '100%'
   */
  width?: string | number;

  /**
   * Enable dynamic item heights
   * When true, itemHeight is used as initial estimate
   * @default false
   */
  dynamicItemHeight?: boolean;

  /**
   * Optional callback when an item's height is measured
   * Only used when dynamicItemHeight is true
   */
  onItemHeightMeasured?: (index: number, height: number) => void;
}

function VirtualList<T>({
  items,
  renderItem,
  itemHeight,
  height,
  getItemKey,
  overscan = 5,
  onScroll,
  className = '',
  width = '100%',
  dynamicItemHeight = false,
  onItemHeightMeasured,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [itemHeights, setItemHeights] = useState<Record<number, number>>({});

  // 缓存累积高度数组，避免每次渲染都重新计算
  // 使用 useMemo 缓存累积偏移量
  const cumulativeOffsets = useMemo(() => {
    if (!dynamicItemHeight) return null;

    const offsets: number[] = [0];
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      total += itemHeights[i] || itemHeight;
      offsets.push(total);
    }
    return offsets;
  }, [items.length, itemHeight, dynamicItemHeight, itemHeights]);

  // Get the key for an item
  const getDefaultKey = useCallback(
    (item: T, index: number) => {
      return getItemKey ? getItemKey(item, index) : index;
    },
    [getItemKey]
  );

  // Calculate total height of all items
  const totalHeight = useMemo(() => {
    if (dynamicItemHeight && cumulativeOffsets) {
      return cumulativeOffsets[items.length] || items.length * itemHeight;
    }
    return items.length * itemHeight;
  }, [items.length, itemHeight, dynamicItemHeight, cumulativeOffsets]);

  // Calculate which items are visible
  const { visibleItems, startIndex } = useMemo(() => {
    const visibleStartIndex = Math.max(
      0,
      Math.floor(scrollTop / itemHeight) - overscan
    );

    const visibleEndIndex = Math.min(
      items.length,
      visibleStartIndex + Math.ceil(height / itemHeight) + overscan * 2
    );

    const visible = items.slice(visibleStartIndex, visibleEndIndex);

    return {
      visibleItems: visible,
      startIndex: visibleStartIndex,
    };
  }, [items, scrollTop, itemHeight, height, overscan, dynamicItemHeight, cumulativeOffsets]);

  // Handle scroll event
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const newScrollTop = e.currentTarget.scrollTop;
      setScrollTop(newScrollTop);
      onScroll?.(newScrollTop);
    },
    [onScroll]
  );

  // Measure item height when dynamically sized
  const measureItemHeight = useCallback(
    (index: number, element: HTMLElement | null) => {
      if (!dynamicItemHeight || !element) return;

      const measuredHeight = element.offsetHeight;
      const actualIndex = startIndex + index;

      if (measuredHeight !== itemHeights[actualIndex]) {
        setItemHeights((prev) => ({
          ...prev,
          [actualIndex]: measuredHeight,
        }));
        onItemHeightMeasured?.(actualIndex, measuredHeight);
      }
    },
    [dynamicItemHeight, itemHeights, startIndex, onItemHeightMeasured]
  );

  return (
    <div
      ref={containerRef}
      className={`overflow-auto ${className}`}
      style={{
        height: typeof height === 'number' ? `${height}px` : height,
        width: typeof width === 'number' ? `${width}px` : width,
        position: 'relative',
      }}
      onScroll={handleScroll}
    >
      <div
        style={{
          height: `${totalHeight}px`,
          position: 'relative',
        }}
      >
        {visibleItems.map((item, index) => {
          const actualIndex = startIndex + index;
          const key = getDefaultKey(item, actualIndex);

          // 使用缓存的累积偏移量数组计算位置
          let topPosition = 0;
          if (dynamicItemHeight && cumulativeOffsets) {
            topPosition = cumulativeOffsets[actualIndex] || 0;
          } else {
            topPosition = actualIndex * itemHeight;
          }

          return (
            <div
              key={key}
              ref={(el) => measureItemHeight(index, el)}
              style={{
                position: 'absolute',
                top: `${topPosition}px`,
                left: 0,
                right: 0,
              }}
            >
              {renderItem(item, actualIndex)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Memoized component to prevent unnecessary re-renders
 */
export const MemoizedVirtualList = React.memo(VirtualList) as typeof VirtualList;

export default VirtualList;
