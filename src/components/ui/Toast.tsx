import { clsx } from 'clsx'
import { useToastStore, type Toast } from './useToast'
import { Button } from './Button'
import { Icon } from './Icon'

export function ToastContainer() {
  const toasts = useToastStore(s => s.toasts)
  const remove = useToastStore(s => s.remove)
  const actionOf = ({ undoFn, action }: Toast) => action ?? (undoFn && { label: 'Undo', run: undoFn })

  return (
    // `aria-live` keeps an open dialog from hiding the messages in here from screen readers.
    <div aria-live="off" className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map(t => (
        <div
          key={t.id}
          role="status"
          aria-live="polite"
          className={clsx(
            'pointer-events-auto flex items-center gap-3',
            'raised rounded-lg border border-transparent bg-(--color-surface-raised) px-3.5 py-2.5 text-sm text-(--color-fg) shadow-(--shadow-popover)',
            'transition-all motion-reduce:animate-none motion-reduce:transition-none',
            t.dismissing
              ? 'animate-out slide-out-to-bottom-2 fade-out-0 duration-(--dur-2)'
              : 'animate-in slide-in-from-bottom-2 fade-in-0 duration-(--dur-2)',
          )}
        >
          <span className="flex-1">{t.message}</span>
          {actionOf(t) && (
            <Button
              variant="link"
              size="xs"
              className="h-6"
              onClick={() => { actionOf(t)?.run(); remove(t.id) }}
            >
              {actionOf(t)?.label}
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            aria-label="Dismiss notification"
            className="h-6 w-6 border-0 p-0 text-(--color-fg-subtle) hover:text-(--color-fg)"
            onClick={() => remove(t.id)}
          >
            <Icon name="X" size="sm" />
          </Button>
        </div>
      ))}
    </div>
  )
}
