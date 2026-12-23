import type { ReactNode } from 'react'
import type { TopicId } from '../../lib/help'
import { HelpLink } from '../help/HelpLink'

interface PanelHeaderProps {
  title: string
  description?: string
  filters?: ReactNode
  actions?: ReactNode
  /** Explained in the help. */
  help?: TopicId
}

export function PanelHeader({ title, description, filters, actions, help }: PanelHeaderProps) {
  return (
    <header className="flex items-center justify-between gap-4 border-b border-(--color-border) px-5 py-4">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="truncate text-base font-semibold text-(--color-fg)">{title}</h2>
          {help && <HelpLink topic={help} />}
        </div>
        {description && <p className="mt-0.5 text-xs text-(--color-fg-muted)">{description}</p>}
      </div>
      {(filters || actions) && (
        <div className="flex shrink-0 items-center gap-2">
          {filters}
          {actions}
        </div>
      )}
    </header>
  )
}
