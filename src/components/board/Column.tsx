import { memo, useCallback, useEffect, useRef } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual'
import type { BoardBy, BoardCard, BoardColumn } from '../../lib/board'
import { cn } from '../../lib/cn'
import { countIssues } from '../../lib/issueChanges'
import type { IssueNews } from '../../lib/unseen'
import type { WorkCost } from '../../lib/workCosts'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { StatusDot } from '../ui/StatusDot'
import { Card, RunCard, type CardActions } from './Card'

const GAP = 8
export const FOLDED_WIDTH = 44

interface ColumnProps {
  by: BoardBy
  column: BoardColumn
  cards: readonly BoardCard[]
  isFolded: boolean
  onFold: (key: string) => void
  cardHeight: number
  activeId: string | null
  /** The highlighted card, when it is in this column. */
  focusedKey: string | null
  selectedIds: ReadonlySet<string>
  /** The cards that are being dragged. */
  movingIds: ReadonlySet<string>
  /** Why the dragged cards cannot be dropped here. */
  refusal: string | null
  unseen: ReadonlyMap<string, IssueNews>
  costByIssue?: ReadonlyMap<string, WorkCost>
  actions: CardActions
}

const count = ({ tasks }: BoardCard, ids: { has: (id: string) => boolean }) => tasks.reduce((sum, { id }) => sum + Number(ids.has(id)), 0)

/** One column. Only the cards on screen are drawn. */
export const Column = memo(function Column(props: ColumnProps) {
  const { by, column, isFolded, onFold, refusal, movingIds } = props
  const { setNodeRef, isOver } = useDroppable({ id: column.key })
  const issues = countIssues(column.tasks.length)
  const isTarget = isOver && refusal === null

  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={`${column.label}, ${issues}`}
      data-board-column={column.key}
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-lg border bg-(--color-surface-hi)/40 transition-colors',
        isTarget ? 'border-(--color-accent) bg-(--color-accent-subtle)' : 'border-transparent',
        movingIds.size > 0 && refusal !== null && 'opacity-50',
      )}
    >
      {isFolded ? (
        <Button
          variant="ghost" size="md" aria-expanded={false} aria-label={`Unfold ${column.label}, ${issues}`}
          onClick={() => onFold(column.key)}
          className="h-full w-full flex-col justify-start gap-2 border-0 px-0 py-2.5 font-normal"
        >
          <span className="text-2xs tabular-nums text-(--color-fg-muted)">{column.tasks.length.toLocaleString()}</span>
          <span className="max-h-64 truncate text-xs font-semibold text-(--color-fg) [writing-mode:vertical-rl]">{column.label}</span>
        </Button>
      ) : (
        <>
          <div className="flex flex-shrink-0 items-center gap-2 py-1.5 pr-1.5 pl-3">
            {by === 'status' && <StatusDot status={column.key} size="md" />}
            <h2 className="min-w-0 truncate text-xs font-semibold text-(--color-fg)" title={column.key || column.label}>{column.label}</h2>
            <span className="text-2xs tabular-nums text-(--color-fg-muted)">{column.tasks.length.toLocaleString()}</span>
            <IconButton size="sm" label={`Fold ${column.label}`} aria-expanded onClick={() => onFold(column.key)} className="ml-auto">
              <Icon name="ChevronsDownUp" size="sm" className="rotate-90" />
            </IconButton>
          </div>
          <Cards {...props} />
        </>
      )}
    </div>
  )
})

function Cards({ by, column, cards, cardHeight, activeId, focusedKey, selectedIds, movingIds, unseen, costByIssue, actions }: ColumnProps) {
  const scroller = useRef<HTMLDivElement>(null)
  // A card that is dragged stays mounted, also when the column scrolls away from it.
  const movingRow = movingIds.size > 0 ? cards.findIndex(({ tasks }) => movingIds.has(tasks[0].id)) : -1

  const rows = useVirtualizer({
    count: cards.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => cardHeight,
    getItemKey: useCallback((index: number) => cards[index].key, [cards]),
    gap: GAP,
    paddingStart: 2,
    paddingEnd: GAP,
    overscan: 4,
    rangeExtractor: useCallback((range: Range) => {
      const shown = defaultRangeExtractor(range)
      return movingRow === -1 || shown.includes(movingRow) ? shown : [...shown, movingRow].sort((a, b) => a - b)
    }, [movingRow]),
  })
  useEffect(() => { rows.measure() }, [cardHeight]) // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the highlight, but not every refresh that moves its card.
  useEffect(() => {
    if (focusedKey === null) return
    const row = cards.findIndex(({ key }) => key === focusedKey)
    if (row !== -1) rows.scrollToIndex(row, { align: 'auto' })
  }, [focusedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-2">
      {cards.length === 0 && <p className="px-1 py-3 text-xs text-(--color-fg-muted)">No issues</p>}
      <div className="relative" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map(({ key, index, start }) => {
          const card = cards[index]
          const [task] = card.tasks
          const shared = { card, column: column.key, row: index, isFocused: focusedKey === card.key, isMoving: movingIds.has(task.id), actions }
          return (
            <div key={key} className="absolute inset-x-0 top-0" style={{ height: cardHeight, transform: `translateY(${start}px)` }}>
              {card.run ? (
                <RunCard
                  {...shared}
                  run={card.run}
                  isActive={activeId === card.run.id || (!card.isOpen && card.tasks.some(({ id }) => id === activeId))}
                  selected={count(card, selectedIds)}
                  changed={card.isOpen ? 0 : count(card, unseen)}
                />
              ) : (
                <Card {...shared} by={by} news={unseen.get(task.id)} cost={costByIssue?.get(task.id)} isActive={activeId === task.id} isSelected={selectedIds.has(task.id)} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
