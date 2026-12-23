import type { ReactNode } from 'react'

export interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex max-w-lg flex-col items-start gap-1.5 px-(--gutter) py-6 text-left">
      <div className="flex items-center gap-2">
        {icon && <span className="shrink-0 text-(--color-fg-subtle)">{icon}</span>}
        <h3 className="text-sm font-medium text-(--color-fg)">{title}</h3>
      </div>
      {description && <p className="text-sm text-(--color-fg-muted)">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
