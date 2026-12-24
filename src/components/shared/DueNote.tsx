import { cn } from '../../lib/cn'
import { dueNote, isOverdue } from '../../lib/dueDate'
import { formatUntil } from '../../lib/format/date'

/** The due date of unfinished work in a few words, in amber once it has passed. */
export function DueNote({ status, dueAt, className }: { status: string; dueAt: string | null | undefined; className?: string }) {
  if (!dueAt || status === 'closed') return null
  return (
    <span
      title={`Due ${formatUntil(dueAt)}`}
      className={cn('shrink-0', isOverdue({ status, due_at: dueAt }) ? 'font-medium text-(--color-warning-fg)' : 'text-(--color-fg-muted)', className)}
    >
      {dueNote(dueAt)}
    </span>
  )
}
