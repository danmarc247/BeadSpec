import { forwardRef } from 'react'
import { cn } from '../../../lib/cn'
import { Button, type ButtonProps } from '../../ui/Button'

/** A Button that looks like its content: a text link, a card row or a tile. */
export const PlainButton = forwardRef<HTMLButtonElement, Omit<ButtonProps, 'variant' | 'size'>>(({ className, ...props }, ref) => (
  <Button
    ref={ref}
    variant="ghost"
    className={cn('h-auto justify-start gap-0 rounded-sm border-0 p-0 text-left text-[length:inherit] font-[inherit] text-inherit hover:bg-transparent hover:text-inherit', className)}
    {...props}
  />
))
PlainButton.displayName = 'PlainButton'
