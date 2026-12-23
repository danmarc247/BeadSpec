import { forwardRef, type HTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

export type KbdProps = HTMLAttributes<HTMLElement>

export const Kbd = forwardRef<HTMLElement, KbdProps>(({ className, ...props }, ref) => (
  <kbd
    ref={ref}
    className={cn(
      'inline-flex min-w-4 shrink-0 items-center justify-center rounded-sm border border-(--color-border-strong) px-1 font-sans text-2xs font-medium leading-4 text-(--color-fg-subtle)',
      className,
    )}
    {...props}
  />
))

Kbd.displayName = 'Kbd'
