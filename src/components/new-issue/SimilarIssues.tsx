import type { SimilarIssue } from '../../bindings'
import { cn } from '../../lib/cn'
import { statusLabel } from '../../lib/status'
import { Button } from '../ui/Button'

interface SimilarIssuesProps {
  issues: readonly SimilarIssue[]
  onOpen: (id: string) => void
  className?: string
}

/** Issues that may be about the same thing as the title above it. */
export function SimilarIssues({ issues, onOpen, className }: SimilarIssuesProps) {
  if (issues.length === 0) return null
  return (
    <section data-tour="similar-issues" aria-label="Similar issues" className={cn('rounded-md bg-(--color-bg) px-3 py-2 text-sm', className)}>
      <p role="status" className="text-xs text-(--color-fg-muted)">Maybe this exists already:</p>
      <ul>
        {issues.map(({ id, title, status }) => (
          <li key={id} className="flex items-baseline gap-2 @max-sm:flex-col @max-sm:gap-0">
            <Button
              variant="link"
              className={cn('h-auto min-w-0 max-w-full shrink truncate text-sm font-normal', status === 'closed' && 'text-(--color-fg-muted)')}
              title={title}
              aria-label={`${title}, ${statusLabel(status)}`}
              onClick={() => onOpen(id)}
            >
              <span className="truncate">{title}</span>
            </Button>
            <span className="shrink-0 text-xs text-(--color-fg-subtle)">{id} · {statusLabel(status)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
