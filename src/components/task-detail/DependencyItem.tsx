import type { TaskSummary } from '../../bindings'
import { cn } from '../../lib/cn'
import { TONE_CLASSES } from '../../lib/palettes'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import type { GraphItem, ItemState } from './dependencyGraph'

// Parts that the graph and the list share.

export interface ShownItem extends GraphItem {
  title: string
  shortId: string
  /** Null for an item that is not in this project, which cannot be opened. */
  summary: TaskSummary | null
  state: ItemState
}

export interface ItemActions {
  open: (id: string) => void
  openInNewTab: (id: string) => void
  toggle: (item: GraphItem) => void
}

export function StateLine({ state, className }: { state: ItemState; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5 text-xs text-(--color-fg-muted)', className)}>
      <Icon name={state.glyph} size="sm" className={cn('shrink-0', TONE_CLASSES[state.tone].glyph)} />
      <span className="truncate">{state.label}</span>
    </span>
  )
}

/** Opens or closes the items behind this one, and opens it in a tab of its own. */
export function ItemButtons({ item, actions, className }: { item: ShownItem; actions: ItemActions; className?: string }) {
  if (!item.side) return null
  const more = item.side === 'before'
    ? `needed before ${item.shortId}`
    : `that can start after ${item.shortId}`
  return (
    <span className={cn('flex items-center', className)}>
      {item.summary && (
        <IconButton
          label={`Open ${item.shortId} in a new tab`}
          size="sm"
          onClick={() => actions.openInNewTab(item.id)}
          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100"
        >
          <Icon name="ExternalLink" size="sm" />
        </IconButton>
      )}
      {(item.hidden > 0 || item.expanded) && (
        <IconButton
          label={item.expanded ? `Hide the items ${more}` : `Show ${item.hidden} more ${more}`}
          aria-expanded={item.expanded}
          size="sm"
          onClick={() => actions.toggle(item)}
          className="px-1 text-xs tabular-nums"
        >
          {item.expanded ? <Icon name="Minus" size="sm" /> : `+${item.hidden}`}
        </IconButton>
      )}
    </span>
  )
}
