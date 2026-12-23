import { forwardRef } from 'react'
import { cn } from '../../lib/cn'

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ interactive = false, className, tabIndex, ...props }, ref) => (
    <div
      ref={ref}
      tabIndex={interactive && tabIndex === undefined ? 0 : tabIndex}
      className={cn(
        'rounded-lg border border-transparent bg-(--color-surface) text-(--color-fg) shadow-(--shadow-panel)',
        // Tone sets it apart. The clear border shows in high contrast mode.
        interactive &&
          'cursor-pointer transition-colors duration-(--dur-1) hover:bg-(--color-surface-hi)',
        className,
      )}
      {...props}
    />
  ),
)

Card.displayName = 'Card'
