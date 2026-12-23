import { forwardRef, type HTMLAttributes, type KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'

interface Props extends HTMLAttributes<HTMLSpanElement> {
  role?: 'button' | 'link'
}

/** A control inside running text. Unlike a button element, it wraps with the text and can be selected and copied. */
export const InlineAction = forwardRef<HTMLSpanElement, Props>(({ role = 'button', className, onKeyDown, ...props }, ref) => (
  <span
    ref={ref}
    role={role}
    tabIndex={0}
    className={cn('cursor-pointer rounded-sm', className)}
    onKeyDown={(event: KeyboardEvent<HTMLSpanElement>) => {
      onKeyDown?.(event)
      if (event.key === 'Enter' || (event.key === ' ' && role === 'button')) {
        event.preventDefault()
        event.currentTarget.click()
      }
    }}
    {...props}
  />
))
InlineAction.displayName = 'InlineAction'
