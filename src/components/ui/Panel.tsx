import { useId, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Card } from './Card'

export interface PanelProps {
  title: string
  actions?: ReactNode
  /** For rows that reach the edges and bring `px-(--space-panel)` themselves. */
  flush?: boolean
  className?: string
  children: ReactNode
}

/** A titled group on its own plane, for something that stands alone on a page. Never inside another panel. */
export function Panel({ title, actions, flush = false, className, children }: PanelProps) {
  const id = useId()
  return (
    <Card className={cn('min-w-0 overflow-hidden', className)} data-slot="panel">
      <section aria-labelledby={id}>
        <div className="flex min-h-(--control-h) flex-wrap items-center justify-between gap-(--space-inline) px-(--space-panel) pt-(--space-panel)">
          <h3 id={id} className="min-w-0 text-sm font-semibold text-(--color-fg)">{title}</h3>
          {actions && <div className="flex flex-wrap items-center gap-(--space-inline)">{actions}</div>}
        </div>
        <div className={flush ? 'pt-(--space-stack)' : 'px-(--space-panel) pt-(--space-stack) pb-(--space-panel)'}>{children}</div>
      </section>
    </Card>
  )
}
