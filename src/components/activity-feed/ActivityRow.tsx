import { useMemo, useState } from 'react'
import type { ActivityEvent } from '../../bindings'
import { cn } from '../../lib/cn'
import { formatRelative } from '../../lib/format/date'
import { kindLabel, kindOf, sourceLabel } from './activityFilters'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { Tooltip } from '../ui/Tooltip'

const SOURCE_STYLE: Record<string, { icon: IconName; chip: string }> = {
  beads: { icon: 'ListTodo', chip: 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text)' },
  openspec: { icon: 'FileText', chip: 'border-(--color-info)/30 bg-(--color-info-subtle) text-(--color-info-fg)' },
  gascity: { icon: 'Building2', chip: 'border-(--color-success)/30 bg-(--color-success-subtle) text-(--color-success-fg)' },
  gitnexus: { icon: 'Waypoints', chip: 'border-(--color-warning)/30 bg-(--color-warning-subtle) text-(--color-warning-fg)' },
  ruflo: { icon: 'NotebookText', chip: 'border-(--color-border-strong) bg-(--color-surface-hi) text-(--color-fg-muted)' },
}

export function ActivityRow({ event }: { event: ActivityEvent }) {
  const [open, setOpen] = useState(false)
  const detail = useMemo(() => {
    try { return JSON.stringify(JSON.parse(event.detail), null, 2) } catch { return event.detail }
  }, [event.detail])
  const sourceStyle = SOURCE_STYLE[event.source] ?? {
    icon: 'Activity' as IconName,
    chip: 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted)',
  }

  return (
    <div className="overflow-hidden rounded-lg border border-(--color-border) bg-(--color-surface) shadow-(--shadow-panel) transition-colors hover:border-(--color-border-strong)">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="h-auto w-full justify-start gap-2.5 rounded-none border-0 px-3.5 py-2.5 text-left hover:bg-(--color-surface-hi)/50"
      >
        <Icon
          name="ChevronRight"
          size="sm"
          className={cn('shrink-0 text-(--color-fg-subtle) transition-transform motion-reduce:transition-none', open && 'rotate-90')}
        />
        <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 text-2xs font-medium', sourceStyle.chip)}>
          <Icon name={sourceStyle.icon} size="sm" />
          <span>{sourceLabel(event)}</span>
        </span>
        <span className="shrink-0 rounded-sm bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs font-normal text-(--color-fg-muted)">
          {kindLabel(kindOf(event))}
        </span>
        <Tooltip label={event.summary}>
          <span className="min-w-0 flex-1 truncate text-sm font-normal text-(--color-fg)">{event.summary}</span>
        </Tooltip>
        <span className="w-28 shrink-0 text-right text-xs font-normal text-(--color-fg-subtle) tabular-nums">
          {formatRelative(event.ts) || 'unknown'}
        </span>
      </Button>
      {open && (
        <pre className="max-h-72 overflow-auto border-t border-(--color-border) bg-(--color-bg)/60 px-4 py-3 font-mono text-xs text-(--color-fg-muted) select-text">
          {detail}
        </pre>
      )}
    </div>
  )
}
