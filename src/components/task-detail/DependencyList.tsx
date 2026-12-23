import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { PriorityChip } from '../ui/PriorityChip'
import { ItemButtons, StateLine, type ItemActions, type ShownItem } from './DependencyItem'
import { groupBy, type OtherLink, type Side } from './dependencyGraph'

interface DependencyListProps {
  items: ShownItem[]
  others: Array<ShownItem & Pick<OtherLink, 'relation'>>
  actions: ItemActions
}

/** The dependency graph as text: the same items, states and actions, one below the other. */
export function DependencyList({ items, others, actions }: DependencyListProps) {
  const focus = items.filter(item => item.side === null)
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-6 pb-6">
      <Group title="Needed first" items={nested(items, 'before')} actions={actions} />
      <Group title="This item" items={focus} actions={actions} />
      <Group title="Can start after it" items={nested(items, 'after')} actions={actions} />
      {(['Part of', 'Its parts', 'Related'] as const).map(relation => (
        <Group key={relation} title={relation} items={others.filter(item => item.relation === relation)} actions={actions} />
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
