import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { PutOffItem, WaitingItem } from '../../bindings'
import { useWaitingWork } from '../../hooks/useNeedsYou'
import { useOpenTask } from '../../hooks/useOpenTask'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { formatUntil } from '../../lib/format/date'
import type { NeedAction, NeedItem } from '../../lib/needs-you/items'
import { ACTION_LABELS, holdsText, reasonOf } from '../../lib/needs-you/words'
import { useTextDrafts } from '../../stores/textDrafts'
import { PlainButton } from '../gas-city/shared/PlainButton'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import type { NeedRow } from './filters'
import { lookOf } from './look'
import type { NeedActions } from './useNeedActions'

type SectionId = 'waiting' | 'put-off' | 'unsent'
export interface UnsentText { key: string; id: string; text: string }

type Row =
  | { type: 'heading'; key: string; action: NeedAction; count: number }
  | { type: 'item'; key: string; row: NeedRow; position: number }
  | { type: 'section'; key: string; id: SectionId; title: string; hint: string; count: number }
  | { type: 'waiting'; key: string; item: WaitingItem }
  | { type: 'put-off'; key: string; item: PutOffItem }
  | { type: 'unsent'; key: string; item: UnsentText }
  | { type: 'note'; key: string; text: string; retry?: () => void }

interface Props {
  project: string
  rows: readonly NeedRow[]
  /** Headings only fit the suggested order. */
  isGrouped: boolean
  opened: ReadonlySet<string>
  selected: string | null
  onSelect: (item: NeedItem) => void
  /** Goes to an item by its issue, if it is in the list. */
  onSelectIssue: (id: string) => boolean
  waitingTotal: number
  putOff: readonly PutOffItem[]
  unsent: readonly UnsentText[]
  actions: NeedActions
  listRef: RefObject<HTMLDivElement | null>
  /** Shown above the collapsed parts when `rows` is empty. */
  children?: React.ReactNode
}

/** What waits for you, by what there is to do, and below it what needs nobody right now. */
export function NeedList(props: Props) {
  const { project, rows, isGrouped, selected, waitingTotal, putOff, unsent, listRef, children } = props
  const [open, setOpen] = useState<ReadonlySet<SectionId>>(new Set(['unsent']))
  const waiting = useWaitingWork(project, open.has('waiting') && waitingTotal > 0)

  const list = useMemo(() => {
    const result: Row[] = []
    const counts = new Map<NeedAction, number>()
    for (const { item } of rows) counts.set(item.action, (counts.get(item.action) ?? 0) + 1)
    rows.forEach((row, index) => {
      const { action, key } = row.item
      if (isGrouped && rows[index - 1]?.item.action !== action) {
        result.push({ type: 'heading', key: `heading ${action}`, action, count: counts.get(action) ?? 0 })
      }
      result.push({ type: 'item', key, row, position: index + 1 })
    })
    if (unsent.length > 0) {
      result.push({ type: 'section', key: 'section unsent', id: 'unsent', title: 'Unsent answers', hint: 'Their questions do not wait any more', count: unsent.length })
      if (open.has('unsent')) for (const item of unsent) result.push({ type: 'unsent', key: `unsent ${item.id}`, item })
    }
    if (waitingTotal > 0) {
      result.push({ type: 'section', key: 'section waiting', id: 'waiting', title: 'Waiting for other work', hint: 'Continues automatically, nothing to do', count: waitingTotal })
      if (open.has('waiting')) {
        if (waiting.error) result.push({ type: 'note', key: 'note waiting', text: `This part could not be loaded: ${errorMessage(waiting.error)}`, retry: () => void waiting.refetch() })
        else if (!waiting.data) result.push({ type: 'note', key: 'note waiting', text: 'Loading…' })
        for (const item of waiting.data ?? []) result.push({ type: 'waiting', key: `waiting ${item.id}`, item })
      }
    }
    if (putOff.length > 0) {
      result.push({ type: 'section', key: 'section put-off', id: 'put-off', title: 'Put off', hint: 'Comes back on its date', count: putOff.length })
      if (open.has('put-off')) for (const item of putOff) result.push({ type: 'put-off', key: `put-off ${item.id}`, item })
    }
    return result
  }, [rows, isGrouped, open, waiting, waitingTotal, putOff, unsent])

  const virtualizer = useVirtualizer({
    count: list.length,
    getScrollElement: () => listRef.current,
    estimateSize: index => list[index].type === 'item' ? 62 : 36,
    overscan: 12,
    getItemKey: index => list[index].key,
  })

  // Bring the selected row into view, however it was selected. Not when the list only grew.
  const latest = useRef(list)
  useEffect(() => { latest.current = list })
  useEffect(() => {
    const index = selected === null ? -1 : latest.current.findIndex(row => row.key === selected)
    if (index !== -1) virtualizer.scrollToIndex(index)
  }, [selected, virtualizer])

  const toggle = (id: SectionId) => setOpen(current => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })

  return (
    <div ref={listRef} tabIndex={-1} data-tour="needs-you-list" className="h-full overflow-y-auto outline-none">
      {children}
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map(({ index, key, start }) => (
          <div key={key} ref={virtualizer.measureElement} data-index={index} className="absolute inset-x-0" style={{ transform: `translateY(${start}px)` }}>
            <ListRow row={list[index]} isOpen={id => open.has(id)} onToggle={toggle} {...props} />
          </div>
        ))}
      </div>
    </div>
  )
}

function ListRow({ row, isOpen, onToggle, ...props }: Props & { row: Row; isOpen: (id: SectionId) => boolean; onToggle: (id: SectionId) => void }) {
  switch (row.type) {
    case 'heading': return (
      <h3 className="flex items-baseline gap-2 px-(--space-page-x) pt-4 pb-1 text-xs text-(--color-fg-muted)">
        <span className="font-semibold text-(--color-fg)">{ACTION_LABELS[row.action].title}</span>
        <span className="tabular-nums">{row.count}</span>
        <span className="truncate">{ACTION_LABELS[row.action].hint}</span>
      </h3>
    )
    case 'item': return <ItemRow {...props} row={row.row} position={row.position} />
    case 'section': return (
      <h3 className="mt-3 border-t border-(--color-border) px-(--space-page-x) py-1">
        <Button variant="ghost" aria-expanded={isOpen(row.id)} onClick={() => onToggle(row.id)} className="w-full justify-start px-0 text-xs">
          <Icon name={isOpen(row.id) ? 'ChevronDown' : 'ChevronRight'} size="sm" className="shrink-0" />
          <span className="text-(--color-fg)">{row.title}</span>
          <span className="tabular-nums">{row.count}</span>
          <span className="truncate font-normal">{row.hint}</span>
        </Button>
      </h3>
    )
    case 'waiting': return <WaitingRow item={row.item} onSelectIssue={props.onSelectIssue} />
    case 'put-off': return <PutOffRow item={row.item} actions={props.actions} />
    case 'unsent': return <UnsentRow item={row.item} listRef={props.listRef} />
    case 'note': return (
      <p role="status" className="flex flex-wrap items-center gap-2 px-(--space-page-x) py-2 text-xs text-(--color-fg-muted)">
        {row.text}
        {row.retry && <Button size="xs" onClick={row.retry}>Try again</Button>}
      </p>
    )
  }
}

function ItemRow({ row: { item, isNew }, position, rows, opened, selected, onSelect }: Props & { row: NeedRow; position: number }) {
  const { icon, color } = lookOf(item)
  const isSelected = item.key === selected
  const holds = holdsText(item.holds)
  // One stop for Tab in the list. The arrow keys move on from there.
  const isStop = isSelected || (position === 1 && !rows.some(row => row.item.key === selected))
  return (
    <PlainButton
      data-need={item.key}
      tabIndex={isStop ? 0 : -1}
      aria-current={isSelected ? 'true' : undefined}
      onClick={() => onSelect(item)}
      className={cn(
        'flex w-full items-start gap-(--space-inline) rounded-none border-l-2 border-solid px-(--space-page-x) py-2 font-normal whitespace-normal -outline-offset-2',
        isSelected
          ? 'border-(--color-accent) bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)'
          : 'border-transparent hover:bg-(--color-surface-hi)',
      )}
    >
      <Icon name={icon} size="md" className={cn('mt-0.5 shrink-0', color)} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm text-(--color-fg)">{item.title}</span>
        <span className="mt-0.5 flex min-w-0 gap-1 text-xs text-(--color-fg-muted)">
          <span className="truncate">{reasonOf(item)}</span>
          {holds && <span className="shrink-0">· {holds}</span>}
        </span>
      </span>
      {isNew && !opened.has(item.key) && (
        <span className="shrink-0 rounded-sm border border-transparent bg-(--color-accent-subtle) px-2 text-xs text-(--color-accent-text)">New</span>
      )}
      <span className="sr-only">, {position} of {rows.length}</span>
    </PlainButton>
  )
}

function WaitingRow({ item, onSelectIssue }: { item: WaitingItem; onSelectIssue: (id: string) => boolean }) {
  const { openTask } = useOpenTask()
  const { needs_you: cause, waits_for: names, waits_for_total: total } = item
  return (
    <div className="px-(--space-page-x) py-2">
      <PlainButton onClick={() => openTask(item.id)} className="min-h-6 max-w-full whitespace-normal text-sm font-normal text-(--color-fg) hover:underline">{item.title}</PlainButton>
      <p className="text-xs text-(--color-fg-muted)">
        Waits for {names.map(name => name.title).join(', ')}{total > names.length && ` and ${total - names.length} more`}
      </p>
      {cause && (
        <PlainButton onClick={() => { if (!onSelectIssue(cause)) openTask(cause) }} className="min-h-6 text-xs text-(--color-accent-text) hover:text-(--color-accent-text) hover:underline">
          Show what needs you first
        </PlainButton>
      )}
    </div>
  )
}

function PutOffRow({ item, actions }: { item: PutOffItem; actions: NeedActions }) {
  const { openTask } = useOpenTask()
  const error = actions.errorOf(`put-off:${item.id}`)
  return (
    <div className="flex items-start gap-3 px-(--space-page-x) py-2">
      <div className="min-w-0 flex-1">
        <PlainButton onClick={() => openTask(item.id)} className="min-h-6 max-w-full whitespace-normal text-sm font-normal text-(--color-fg) hover:underline">{item.title}</PlainButton>
        <p className="text-xs text-(--color-fg-muted)">{item.until ? `Until ${formatUntil(item.until)}` : 'Without a date, so it does not come back automatically'}</p>
        {error && <p role="alert" className="mt-1 text-xs text-(--color-danger-fg)">{error}</p>}
      </div>
      {!actions.isViewOnly && !actions.webEditor && <Button
        size="xs" disabled={actions.running !== null} loading={actions.running?.key === `put-off:${item.id}`}
        aria-label={`Bring back now: ${item.title}`} onClick={() => void actions.bringBack(item)}
      >
        Bring back now
      </Button>}
    </div>
  )
}

function UnsentRow({ item, listRef }: { item: UnsentText; listRef: Props['listRef'] }) {
  const { openTask } = useOpenTask()
  const setDraft = useTextDrafts(s => s.setDraft)
  return (
    <div className="flex flex-col gap-(--space-stack-tight) px-(--space-page-x) py-2">
      <p className="line-clamp-4 select-text whitespace-pre-wrap text-sm text-(--color-fg)">{item.text}</p>
      <div className="flex items-center gap-2">
        <Button size="xs" aria-label={`Discard the unsent answer to ${item.id}`} onClick={() => { setDraft(item.key, ''); listRef.current?.focus() }}>Discard</Button>
        <Button size="xs" variant="ghost" onClick={() => openTask(item.id)}>Open {item.id}</Button>
      </div>
    </div>
  )
}
