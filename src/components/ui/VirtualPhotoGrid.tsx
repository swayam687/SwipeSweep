import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface VirtualPhotoGridProps<T> {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  columns?: number;
  rowHeightPx?: number;
  gapPx?: number;
  maxHeightClass?: string;
  emptyState: ReactNode;
}

export function VirtualPhotoGrid<T>({
  items,
  getKey,
  renderItem,
  columns = 3,
  rowHeightPx = 112,
  gapPx = 8,
  maxHeightClass = 'virtual-grid-viewport',
  emptyState,
}: VirtualPhotoGridProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(360);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const updateSize = () => {
      setViewportHeight(el.clientHeight || 360);
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const totalRows = Math.ceil(items.length / columns);
  const stride = rowHeightPx + gapPx;
  const totalHeight = Math.max(0, totalRows * stride - gapPx);
  const overscanRows = 2;

  const { startRow, endRow } = useMemo(() => {
    const firstVisible = Math.floor(scrollTop / stride);
    const visibleCount = Math.ceil(viewportHeight / stride);
    return {
      startRow: Math.max(0, firstVisible - overscanRows),
      endRow: Math.min(totalRows, firstVisible + visibleCount + overscanRows),
    };
  }, [scrollTop, stride, viewportHeight, totalRows]);

  if (items.length === 0) {
    return <>{emptyState}</>;
  }

  const rows: number[] = [];
  for (let row = startRow; row < endRow; row += 1) {
    rows.push(row);
  }

  const needsScroll = totalRows > 3;

  return (
    <div
      ref={containerRef}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      className={`relative w-full ${needsScroll ? `overflow-y-auto pr-2 ${maxHeightClass}` : 'overflow-hidden'}`}
    >
      <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
        {rows.map((rowIndex) => {
          const start = rowIndex * columns;
          const rowItems = items.slice(start, start + columns);
          return (
            <div
              key={rowIndex}
              style={{
                position: 'absolute',
                top: `${rowIndex * stride}px`,
                left: 0,
                right: 0,
                height: `${rowHeightPx}px`,
                display: 'grid',
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                gap: `${gapPx}px`,
              }}
            >
              {rowItems.map((item) => (
                <div key={getKey(item)} className="h-full w-full">
                  {renderItem(item)}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
