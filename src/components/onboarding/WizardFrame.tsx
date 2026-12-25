import type { ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '../../lib/cn'
import { stepOutOfHelp, useHelpStore } from '../../stores/help'
import { HelpSheet } from '../help/HelpSheet'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Logo } from '../ui/Logo'

interface Props {
  name: string
  /** Counted from 1. */
  current: number
  total: number
  closeLabel?: string
  onClose: () => void
  /** Escape does nothing, so that a key pressed by accident ends nothing. */
  keepOnEscape?: boolean
  'data-tour': string
  /** A <StepPage>, inside a SetupContext. */
  children: ReactNode
}

/** A guide over the whole window, with a bar for each page. */
export function WizardFrame({ name, current, total, closeLabel = 'Close', onClose, keepOnEscape = false, 'data-tour': tour, children }: Props) {
  const help = useHelpStore(state => state.open)
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <DialogPrimitive.Portal>
        <Dialog.BareContent
          data-tour={tour}
          className="@container fixed inset-0 z-50 flex bg-(--color-bg) text-(--color-fg) outline-none"
          // The page puts the focus on its heading.
          onOpenAutoFocus={event => event.preventDefault()}
          onEscapeKeyDown={event => {
            if (keepOnEscape || help) event.preventDefault()
            if (help) stepOutOfHelp(event.target)
          }}
          onInteractOutside={event => event.preventDefault()}
        >
          <div className="flex h-full min-w-0 flex-1 flex-col">
            <header className="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-6">
              <span className="flex min-w-0 items-center gap-2 text-sm font-semibold"><Logo className="size-6 shrink-0" /><span className="truncate">{name}</span></span>
              <Progress current={current} total={total} />
              <Button variant="ghost" className="-mr-3 justify-self-end" onClick={onClose}>{closeLabel}</Button>
            </header>
            {children}
          </div>
          {help && <HelpSheet />}
        </Dialog.BareContent>
      </DialogPrimitive.Portal>
    </Dialog.Root>
  )
}

function Progress({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div role="img" aria-label={`Step ${current} of ${total}`} className="flex gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn('h-1 w-6 rounded-full transition-colors duration-(--dur-2) motion-reduce:transition-none', i < current ? 'bg-(--color-accent)' : 'bg-(--color-border-strong)')} />
        ))}
      </div>
      <span aria-hidden="true" className="hidden text-xs font-medium text-(--color-fg-subtle) tabular-nums @compact:inline">
        Step {current} of {total}
      </span>
    </div>
  )
}
