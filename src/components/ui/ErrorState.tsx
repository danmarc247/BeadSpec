import type { ReactNode } from 'react'
import { NOT_IN_WEB_VIEW } from '../../lib/ipcTransport'
import { Icon } from './Icon'
import { Button } from './Button'

export interface ErrorStateProps {
  title: string
  description?: string
  details?: string
  retry?: () => void
  /** Another way forward, shown next to Try again. */
  action?: ReactNode
}

export function ErrorState({ title, description, details, retry, action }: ErrorStateProps) {
  if ([title, description, details].some(text => text?.includes(NOT_IN_WEB_VIEW))) {
    return <p role="status" className="max-w-lg px-(--gutter) py-6 text-sm text-(--color-fg-muted)">{NOT_IN_WEB_VIEW}</p>
  }
  return (
    <div role="alert" className="flex max-w-lg flex-col items-start gap-2 px-(--gutter) py-6 text-left">
      <div className="flex items-start gap-2">
        <Icon name="CircleX" size="md" className="mt-0.5 shrink-0 text-(--color-danger)" />
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium text-(--color-fg)">{title}</h3>
          {description && <p className="text-sm text-(--color-fg-muted)">{description}</p>}
        </div>
      </div>
      {(retry || action) && (
        <div className="mt-1 flex items-center gap-2">
          {retry && (
            <Button variant="secondary" size="sm" onClick={retry}>
              Try again
            </Button>
          )}
          {action}
        </div>
      )}
      {details && (
        <details className="mt-1 w-full text-xs text-(--color-fg-subtle)">
          <summary className="cursor-default select-none font-medium text-(--color-fg-muted) hover:text-(--color-fg)">
            Technical details
          </summary>
          <pre className="mt-1.5 overflow-x-auto rounded-md border border-(--color-border) bg-(--color-surface) p-2.5 font-mono text-xs text-(--color-fg-muted)">
            {details}
          </pre>
        </details>
      )}
    </div>
  )
}
