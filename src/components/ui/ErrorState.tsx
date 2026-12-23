import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { Button } from './Button'

export interface ErrorStateProps {
  title: string
  description?: string
  retry?: () => void
  /** Another way forward, shown next to Try again. */
  action?: ReactNode
}

export function ErrorState({ title, description, retry, action }: ErrorStateProps) {
  return (
    <div className="flex min-h-48 items-center justify-center px-6 py-12 text-center">
      <div className="flex max-w-sm flex-col items-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-red-800/50 bg-red-950/40 text-red-300">
          <Icon name="CircleAlert" size="lg" />
        </div>
        <h3 className="text-sm font-medium text-(--color-fg)">{title}</h3>
        {description && <p className="mt-1 text-sm text-(--color-fg-muted)">{description}</p>}
        {(retry || action) && (
          <div className="mt-4 flex items-center gap-2">
            {retry && (
              <Button variant="secondary" size="sm" onClick={retry}>
                Try again
              </Button>
            )}
            {action}
          </div>
        )}
      </div>
    </div>
  )
}
