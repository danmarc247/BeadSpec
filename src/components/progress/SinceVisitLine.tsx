import { useId, useState } from 'react'
import type { VisitGroup } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useSinceVisit } from '../../hooks/useUnseen'
import { formatDuration, MINUTE_MS } from '../../lib/format/duration'
import { formatMoment } from '../../lib/progress/time'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** What was finished, started and added while the user was away. Absent during the first visit. */
export function SinceVisitLine({ now }: { now: number }) {
  const visit = useSinceVisit()
  const [open, setOpen] = useState(false)
  const listId = useId()
  const since = visit?.since_ms
  if (!visit || typeof since !== 'number') return null

  const groups = [
    { label: 'finished', ...visit.finished },
    { label: 'started', ...visit.started },
    { label: 'new', ...visit.added },
  ].filter(group => group.total > 0)
  const ago = `${formatDuration(Math.max(now - since, MINUTE_MS))} ago`

  return (
    <section aria-label="Since your last visit" data-tour="progress-since-visit" className="text-sm text-(--color-fg-muted)">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1.5" title={formatMoment(since)}>
          <Icon name="History" size="sm" className="text-(--color-fg-subtle)" />
          Since your last visit, {ago}:
        </span>
        {groups.length === 0
          ? <span>nothing was finished, started or added</span>
          : groups.map(({ label, total }) => (
            <span key={label}><strong className="font-semibold tabular-nums text-(--color-fg)">{total.toLocaleString('en-GB')}</strong> {label}</span>
          ))}
        {groups.length > 0 && (
          <Button
            variant="ghost" size="xs" aria-expanded={open} aria-controls={open ? listId : undefined}
            onClick={() => setOpen(!open)} className="progress-print-hide"
          >
            {open ? 'Hide items' : 'Show items'}
            <Icon name="ChevronDown" size="sm" className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
          </Button>
        )}
      </div>
      {open && groups.length > 0 && (
        <div id={listId} className="mt-2 grid gap-x-6 gap-y-3 rounded-lg bg-(--color-surface) p-4 shadow-(--shadow-panel) @regular:grid-cols-3">
          {groups.map(group => <Group key={group.label} {...group} />)}
        </div>
      )}
    </section>
  )
}

function Group({ label, total, items }: VisitGroup & { label: string }) {
  const { openTask } = useOpenTask()
  return (
    <div className="min-w-0">
      <h2 className="mb-1 text-xs font-semibold capitalize text-(--color-fg)">{label}</h2>
      <ul className="max-h-56 overflow-y-auto">
        {items.map(({ id, title }) => (
          <li key={id}>
            <Button
              variant="ghost" size="xs" title={`${title} (${id})`} onClick={() => openTask(id)}
              className="h-auto w-full justify-start border-0 px-1 py-1 text-left font-normal"
            >
              <span className="truncate">{title}</span>
            </Button>
          </li>
        ))}
      </ul>
      {total > items.length && <p className="px-1 pt-1 text-xs text-(--color-fg-subtle)">and {(total - items.length).toLocaleString('en-GB')} more</p>}
    </div>
  )
}
