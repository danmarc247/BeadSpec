import { cn } from '../../lib/cn'
import { newsLabel } from '../../lib/unseen'

const Dot = ({ className }: { className?: string }) =>
  <span aria-hidden className={cn('h-1.5 w-1.5 flex-shrink-0 rounded-full bg-(--color-accent)', className)} />

/** A quiet dot with what changed, for a row of a list. Where there is little room the text is in the tooltip. */
export function NewsMark({ parts, sentence, isShort = false, className }: { parts: readonly string[]; sentence: string; isShort?: boolean; className?: string }) {
  return (
    <span data-news title={sentence} className={cn('inline-flex min-w-0 items-center gap-1 text-2xs text-(--color-fg-muted)', className)}>
      <Dot />
      <span className={isShort ? 'sr-only' : 'truncate'}>{newsLabel(parts)}</span>
    </span>
  )
}

/** What changed since the user last looked, on the page of the issue or plan itself. */
export function NewsNote({ children, className }: { children: string; className?: string }) {
  return (
    <p role="note" aria-label="Changes since your last look" className={cn('flex items-center gap-1.5 text-xs text-(--color-fg-muted)', className)}>
      <Dot />
      <span className="min-w-0">{children}</span>
    </p>
  )
}
