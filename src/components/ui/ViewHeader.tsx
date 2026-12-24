import type { ReactNode } from 'react'
import type { TopicId } from '../../lib/help'
import { cn } from '../../lib/cn'
import { HelpLink } from '../help/HelpLink'

export interface ViewHeaderProps {
  title: string
  /** One sentence on what the view is for. */
  description?: string
  /** Buttons for the whole view. Filters belong in the Toolbar below. */
  actions?: ReactNode
  /** Explained in the help. */
  help?: TopicId
  className?: string
}

/** The top of a view. The actions move below the title when there is no room next to it. */
export function ViewHeader({ title, description, actions, help, className }: ViewHeaderProps) {
  return (
    <header
      data-slot="view-header"
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-(--color-border) px-(--space-page-x) py-(--space-page-y)',
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-(--space-stack-tight)">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="truncate text-base font-semibold text-(--color-fg)">{title}</h2>
          {help && <HelpLink topic={help} />}
        </div>
        {description && <p className="max-w-(--width-text) text-xs text-(--color-fg-muted)">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-(--space-inline)">{actions}</div>}
    </header>
  )
}
