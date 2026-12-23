import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from '../../lib/cn'

export interface VirtualListHandle {
  /** Bring a row into view. `start` puts it at the top, `auto` moves as little as possible. */
  scrollTo: (index: number, align?: 'start' | 'auto') => void
  isVisible: (index: number) => boolean
}

interface VirtualListProps {
  count: number
  itemKey: (index: number) => string
  estimate: (index: number) => number
  render: (index: number) => ReactNode
  label: string
  gap?: number
  className?: string
  itemClassName?: string
  /** Row to start at. Later changes have no effect. */
  initialIndex?: number
  ref?: Ref<VirtualListHandle>
}

/** A list that only renders the rows on screen. Rows may have any height. */
export function VirtualList({ count, itemKey, estimate, render, label, gap = 0, className, itemClassName, initialIndex = 0, ref }: VirtualListProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count, gap, getItemKey: itemKey, estimateSize: estimate,
    getScrollElement: () => scroller.current,
    paddingStart: 16, paddingEnd: 16, scrollPaddingStart: 16, scrollPaddingEnd: 16, overscan: 4,
  })

  useImperativeHandle(ref, () => ({
    scrollTo: (index, align = 'auto') => virtualizer.scrollToIndex(index, { align }),
    isVisible: index => {
      const row = scroller.current?.querySelector(`[data-index="${index}"]`)?.getBoundingClientRect()
      const view = scroller.current?.getBoundingClientRect()
      return !!row && !!view && row.bottom > view.top + 24 && row.top < view.bottom - 24
    },
  }), [virtualizer])

  // The list knows its height only after the first frame.
  const start = useRef(initialIndex)
  useEffect(() => {
    if (start.current === 0) return
    const frame = requestAnimationFrame(() => virtualizer.scrollToIndex(start.current, { align: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [virtualizer])

  return (
    <div ref={scroller} className={cn('overflow-y-auto', className)}>
      <ul aria-label={label} className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(({ key, index, start }) => (
          <li
            key={key}
            data-index={index}
            ref={virtualizer.measureElement}
            aria-setsize={count}
            aria-posinset={index + 1}
            className={cn('absolute left-0 top-0 w-full', itemClassName)}
            style={{ transform: `translateY(${start}px)` }}
          >
            {render(index)}
          </li>
        ))}
      </ul>
    </div>
  )
}
