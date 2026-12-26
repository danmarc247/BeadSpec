import { useRef } from 'react'
import { clsx } from 'clsx'
import { useToastStore, type Toast } from '../../stores/toasts'
import { Button } from './Button'
import { Icon } from './Icon'

/** The live region is always there: screen readers skip messages that arrive together with their region. */
export function ToastContainer() {
  const toasts = useToastStore(s => s.toasts)

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map(t => <ToastItem key={t.id} toast={t} />)}
    </div>
  )
}

function ToastItem({ toast: t }: { toast: Toast }) {
  const { remove, hold, release } = useToastStore.getState()
  const pointer = useRef(false)
  const focus = useRef(false)

  /** Pointer and keyboard each keep the message on screen. */
  const use = (reason: { current: boolean }, active: boolean) => {
    reason.current = active
    if (pointer.current || focus.current) hold(t.id)
    else release(t.id)
  }

  return (
    // The handlers only stop the clock; everything that can be used is a button.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      data-toast
      onMouseEnter={() => use(pointer, true)}
      onMouseLeave={() => use(pointer, false)}
      onFocus={() => use(focus, true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) use(focus, false) }}
      className={clsx(
        'pointer-events-auto flex items-center gap-3',
        'raised rounded-lg border border-transparent bg-(--color-surface-raised) px-3.5 py-2.5 text-sm text-(--color-fg) shadow-(--shadow-popover)',
        'transition-all motion-reduce:animate-none motion-reduce:transition-none',
        t.dismissing
          ? 'animate-out slide-out-to-bottom-2 fade-out-0 duration-(--dur-2)'
          : 'animate-in slide-in-from-bottom-2 fade-in-0 duration-(--dur-2)',
      )}
    >
      {t.done && <Icon name="CircleCheck" className="shrink-0 self-start mt-0.5 text-(--color-success)" />}
      <div className="min-w-0 flex-1">
        <div className={clsx('break-words', t.detail && 'line-clamp-2 font-medium')}>{t.message}</div>
        {t.detail && <div className="mt-0.5 line-clamp-2 break-words text-xs text-(--color-fg-muted)">{t.detail}</div>}
      </div>
      {t.undoFn && (
        <Button
          variant="link"
          size="xs"
          className="h-auto"
          onClick={() => { t.undoFn?.(); remove(t.id) }}
        >
          Undo
        </Button>
      )}
      {t.action && (
        <Button
          variant="secondary"
          size="xs"
          className="shrink-0"
          onClick={() => { t.action?.onClick(); remove(t.id) }}
        >
          {t.action.label}
        </Button>
      )}
      <Button
        variant="ghost"
        size="xs"
        aria-label="Dismiss notification"
        className="h-6 w-6 shrink-0 border-0 p-0 text-(--color-fg-subtle) hover:text-(--color-fg)"
        onClick={() => remove(t.id)}
      >
        <Icon name="X" size="sm" />
      </Button>
    </div>
  )
}
