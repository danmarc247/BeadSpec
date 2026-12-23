import { useEffect, useRef, type KeyboardEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from '../../lib/cn'
import type { MappingRow } from '../../lib/trackers/mapping'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { visibleText } from '../../lib/visibleText'
import { Button } from '../ui/Button'
import { Status } from '../ui/Status'
import { MappingStateLabel } from './parts'

const ROW_HEIGHT = 68

/** Issues on the left and beads on the right. Only the rows on screen exist. */
export function MappingList({ rows, facts, selected, onSelect }: {
  rows: MappingRow[]
  facts: TrackerFacts
  selected: string | null
  onSelect: (id: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length, getScrollElement: () => scroller.current, getItemKey: index => rows[index].id,
    estimateSize: () => ROW_HEIGHT, overscan: 8,
  })
  const current = rows.findIndex(row => row.id === selected)

  // A link can lead to a row that is far down.
  const isLink = useRef(true)
  useEffect(() => {
    if (current < 0 || !isLink.current) return
    isLink.current = false
    const frame = requestAnimationFrame(() => virtualizer.scrollToIndex(current, { align: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [current, virtualizer])

  function onKeyDown(event: KeyboardEvent) {
    const last = rows.length - 1
    const next = { ArrowDown: Math.min(current + 1, last), ArrowUp: Math.max(current - 1, 0), Home: 0, End: last }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onSelect(rows[next].id)
    virtualizer.scrollToIndex(next)
    // The row exists only after the list has scrolled to it.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      scroller.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus()
    }))
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div aria-hidden className="grid grid-cols-2 gap-4 border-b border-(--color-border) px-5 py-1.5 text-xs font-medium text-(--color-fg-muted)">
        <span>{facts.name}</span>
        <span>This project</span>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        {/* The arrow keys work on the row that has the focus. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <ul aria-label="Issues and beads" onKeyDown={onKeyDown} className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map(({ key, index, start }) => {
            const row = rows[index]
            const isCurrent = index === current
            return (
              <li key={key} aria-setsize={rows.length} aria-posinset={index + 1} className="absolute inset-x-0 top-0" style={{ height: ROW_HEIGHT, transform: `translateY(${start}px)` }}>
                <Button
                  variant="ghost"
                  data-row={index}
                  data-tour="tracker-row"
                  data-tour-item={row.key ?? row.bead?.id}
                  aria-current={isCurrent || undefined}
                  tabIndex={isCurrent || (current < 0 && index === 0) ? 0 : -1}
                  onClick={() => onSelect(row.id)}
                  className={cn(
                    'grid h-full w-full grid-cols-2 content-center gap-x-4 gap-y-0.5 rounded-none border-0 border-b border-(--color-border) px-5 text-left font-normal focus-visible:outline-offset-[-2px]',
                    isCurrent && 'bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)',
                  )}
                >
                  <Row row={row} facts={facts} />
                </Button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

function Row({ row: { key, issue, bead, state, differences }, facts }: { row: MappingRow; facts: TrackerFacts }) {
  return (
    <>
      <span className="truncate text-sm text-(--color-fg)">
        {issue && <Status status={issue.state} glyphOnly size="sm" className="mr-1.5 align-[-2px]" />}
        {issue ? visibleText(issue.title) : key ?? <span className="text-(--color-fg-muted)">–<span className="sr-only">No issue</span></span>}
      </span>
      <span className="truncate text-sm text-(--color-fg)">
        {bead
          ? <><Status status={bead.status} glyphOnly size="sm" className="mr-1.5 align-[-2px]" />{visibleText(bead.title)}</>
          : <span className="text-(--color-fg-muted)">–<span className="sr-only">No bead</span></span>}
      </span>
      <span className="flex min-w-0 items-center gap-2 text-xs text-(--color-fg-muted)">
        {key && issue && <span className="font-mono">{key}</span>}
        <MappingStateLabel state={state} facts={facts} className="truncate" />
        {differences.length > 0 && <span className="truncate">({differences.map(({ field }) => (field === 'state' ? 'status' : field)).join(', ')})</span>}
      </span>
      <span className="truncate font-mono text-xs text-(--color-fg-muted)">{bead?.id}</span>
    </>
  )
}
