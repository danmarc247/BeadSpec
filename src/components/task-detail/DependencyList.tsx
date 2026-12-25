import { useMemo, useRef, type RefObject } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { PriorityChip } from '../ui/PriorityChip'
import { ItemButtons, StateLine, type ItemActions, type ShownItem } from './DependencyItem'
import { groupBy, type OtherLink, type Side } from './dependencyGraph'

const VIRTUALIZE_THRESHOLD = 100

interface DependencyListProps {
  items: ShownItem[]
  others: Array<ShownItem & Pick<OtherLink, 'relation'>>
  actions: ItemActions
}

type FlatDependencyRow =
  | { kind: 'header'; title: string }
  | { kind: 'item'; item: ShownItem }

function VirtualDependencyRows({
  rows,
  scrollRef,
  actions,
}: {
  rows: FlatDependencyRow[]
  scrollRef: RefObject<HTMLDivElement | null>
  actions: ItemActions
}) {
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: index => (rows[index].kind === 'header' ? 32 : 52),
    initialRect: { width: 600, height: 480 },
    overscan: 8,
  })

  return (
    <ul className="relative m-0 list-none p-0" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map(vRow => {
        const entry = rows[vRow.index]
        return (
          <li
            key={vRow.key}
            style={{ position: 'absolute', top: vRow.start, left: 0, right: 0, height: vRow.size }}
          >
            {entry.kind === 'header' ? (
              <h3 className="pb-1 pt-3 text-xs text-(--color-fg-subtle)">{entry.title}</h3>
            ) : (
              <div style={{ paddingLeft: `${Math.max(Math.abs(entry.item.depth) - 1, 0) * 1.25}rem` }}>
                <Row item={entry.item} actions={actions} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The dependency graph as text: the same items, states and actions, one below the other. */
export function DependencyList({ items, others, actions }: DependencyListProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const sections = useMemo(() => {
    const focus = items.filter(item => item.side === null)
    return [
      { title: 'Needed first', items: nested(items, 'before') },
      { title: 'This item', items: focus },
      { title: 'Can start after it', items: nested(items, 'after') },
      ...(['Part of', 'Its parts', 'Related'] as const).map(relation => ({
        title: relation,
        items: others.filter(item => item.relation === relation),
      })),
    ].filter(section => section.items.length > 0)
  }, [items, others])

  const totalItems = useMemo(() => sections.reduce((sum, s) => sum + s.items.length, 0), [sections])
  const flatRows = useMemo<FlatDependencyRow[]>(() => {
    if (totalItems <= VIRTUALIZE_THRESHOLD) return []
    const rows: FlatDependencyRow[] = []
    for (const section of sections) {
      rows.push({ kind: 'header', title: section.title })
      for (const item of section.items) rows.push({ kind: 'item', item })
    }
    return rows
  }, [sections, totalItems])

  if (totalItems > VIRTUALIZE_THRESHOLD) {
    return (
      <div ref={scrollRef} className="h-full overflow-y-auto px-6 pb-6">
        <VirtualDependencyRows rows={flatRows} scrollRef={scrollRef} actions={actions} />
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-6 pb-6">
      {sections.map(section => (
        <Group key={section.title} title={section.title} items={section.items} actions={actions} />
      ))}
    </div>
  )
}

/** The items of one side, each followed by those it brought into the graph. */
function nested(items: ShownItem[], side: Side): ShownItem[] {
  const byParent = groupBy(items.filter(item => item.side === side), item => item.via)
  const walk = (via: string | null): ShownItem[] => (byParent.get(via) ?? []).flatMap(item => [item, ...walk(item.id)])
  return walk(items.find(item => item.side === null)?.id ?? null)
}

function Group({ title, items, actions }: { title: string; items: ShownItem[]; actions: ItemActions }) {
  if (items.length === 0) return null
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-xs text-(--color-fg-subtle)">{title}</h3>
      <ul className="flex flex-col">
        {items.map(item => (
          <li key={item.id} style={{ paddingLeft: `${Math.max(Math.abs(item.depth) - 1, 0) * 1.25}rem` }}>
            <Row item={item} actions={actions} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Row({ item, actions }: { item: ShownItem; actions: ItemActions }) {
  const isFocus = item.depth === 0
  const content = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium text-(--color-fg)" title={item.title}>{item.title}</span>
        <span className="flex min-w-0 items-center gap-3">
          <StateLine state={item.state} />
          {item.summary && <span className="truncate text-xs text-(--color-fg-subtle)">{item.shortId}</span>}
        </span>
      </span>
      {item.summary && <PriorityChip value={item.summary.priority} />}
    </>
  )
  const box = 'flex h-auto justify-start border-0 font-normal min-h-(--row2-h) min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-1.5 text-left'
  return (
    <div className="group -mx-3 flex items-center gap-1">
      {item.summary && !isFocus ? (
        <Button variant="ghost" onClick={() => actions.open(item.id)} className={cn(box, 'hover:bg-(--color-surface-hi)')}>
          {content}
        </Button>
      ) : (
        <div aria-current={isFocus || undefined} className={cn(box, isFocus && 'bg-(--color-accent-subtle)')}>{content}</div>
      )}
      <ItemButtons item={item} actions={actions} className="w-14 justify-end" />
    </div>
  )
}
