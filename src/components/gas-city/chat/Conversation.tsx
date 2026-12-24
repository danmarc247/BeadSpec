import type { UseCase } from '../../../lib/chat/useCases'
import { cn } from '../../../lib/cn'
import { Icon } from '../../ui/Icon'

/** An example of a chat, drawn in the colours of BeadSpec+ and not in those of an app. */
export function Conversation({ place, lines }: Pick<UseCase, 'place' | 'lines'>) {
  return (
    <figure aria-label={`Example in ${place}`} className="min-w-0 rounded-xl bg-(--color-surface) p-4">
      <figcaption className="mb-3 text-xs text-(--color-fg-muted)">Example in {place}</figcaption>
      <ol className="flex flex-col gap-3">
        {lines.map(({ from, text }) => {
          const you = from === 'you'
          return (
            <li key={text} className={cn('flex max-w-[88%] gap-2', you ? 'flex-row-reverse self-end' : 'self-start')}>
              <span aria-hidden className="mt-5 flex size-6 shrink-0 items-center justify-center rounded-full bg-(--color-surface-hi) text-(--color-fg-muted)">
                <Icon name={you ? 'User' : 'Bot'} size="sm" />
              </span>
              <div className="min-w-0">
                <p className={cn('mb-1 text-xs text-(--color-fg-muted)', you && 'text-right')}>{you ? 'You' : from}</p>
                <p className={cn('rounded-lg px-3 py-2 text-sm text-(--color-fg) [overflow-wrap:anywhere]', you ? 'bg-(--color-accent-subtle)' : 'bg-(--color-surface-hi)')}>{text}</p>
              </div>
            </li>
          )
        })}
      </ol>
    </figure>
  )
}
