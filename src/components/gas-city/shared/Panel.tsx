import type { ReactNode } from 'react'
import { cn } from '../../../lib/cn'
import { Card } from '../../ui/Card'
import { Icon, type IconName } from '../../ui/Icon'

export function Panel({ title, icon, aside, children, className, tour }: {
  title: ReactNode
  icon?: IconName
  aside?: ReactNode
  children: ReactNode
  className?: string
  /** Name for `data-tour`. */
  tour?: string
}) {
  return (
    <Card data-tour={tour} className={cn('min-w-0', className)}>
      <PanelTitle title={title} icon={icon} aside={aside} />
      {children}
    </Card>
  )
}

/** The first line of a panel. The space below it separates, not a line. */
export function PanelTitle({ title, icon, aside }: { title: ReactNode; icon?: IconName; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-(--space-panel) pt-(--space-panel) pb-1">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        {icon && <Icon name={icon} size="sm" className="shrink-0 text-(--color-fg-subtle)" />}
        <span className="min-w-0 truncate">{title}</span>
      </h3>
      {aside && <div className="max-w-full shrink-0 text-xs text-(--color-fg-muted)">{aside}</div>}
    </div>
  )
}

/** A quiet line for a part with nothing in it. */
export function Nothing({ icon = 'Check', children }: { icon?: IconName; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 px-(--space-panel) pt-2 pb-(--space-panel) text-sm text-(--color-fg-muted)">
      <Icon name={icon} size="sm" className="shrink-0 text-(--color-fg-subtle)" />
      {children}
    </p>
  )
}

/** Collapsed rows, such as the helpers Gas City brings itself. */
export function Fold({ summary, children, open, onToggle }: { summary: ReactNode; children: ReactNode; open?: boolean; onToggle?: (open: boolean) => void }) {
  return (
    <details open={open} onToggle={event => onToggle?.(event.currentTarget.open)} className="group rounded-lg border border-(--color-border) bg-(--color-surface)">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-2.5 text-sm text-(--color-fg-muted) hover:text-(--color-fg)">
        <Icon name="ChevronRight" size="sm" className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {summary}
      </summary>
      <div className="border-t border-(--color-border)">{children}</div>
    </details>
  )
}
