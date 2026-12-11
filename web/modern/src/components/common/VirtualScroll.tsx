import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

interface VirtualScrollProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => React.ReactNode;
  estimateSize?: number;
  overscan?: number;
  height?: number | string;
  width?: number | string;
  getItemKey?: (index: number, item: T) => string;
  className?: string;
}

export function VirtualScroll<T>({
  items,
  renderItem,
  estimateSize = 50,
  overscan = 5,
  height = '100%',
  width = '100%',
  getItemKey,
  className = '',
}: VirtualScrollProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey: getItemKey ? (index) => getItemKey(index, items[index]) : undefined,
  });

  return (
    <div
      ref={parentRef}
      className={`overflow-auto ${className}`}
      style={{
        height: typeof height === 'number' ? `${height}px` : height,
        width: typeof width === 'number' ? `${width}px` : width,
      }}
    >
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => (
          <div
            key={getItemKey ? getItemKey(virtualRow.index, items[virtualRow.index]) : virtualRow.index}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: `${virtualRow.size}px`,
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            {renderItem(items[virtualRow.index], virtualRow.index)}
          </div>
        ))}
      </div>
    </div>
  );
}

export const MemoizedVirtualScroll = React.memo(VirtualScroll) as typeof VirtualScroll;

export default VirtualScroll;
