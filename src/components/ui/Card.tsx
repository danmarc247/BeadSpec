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
        'rounded-lg border border-(--color-border) bg-(--color-bg) text-(--color-fg)',
        interactive &&
          'cursor-pointer transition-colors duration-(--dur-1) hover:bg-(--color-surface-hi)',
        className,
      )}
      {...props}
    />
  ),
)

Card.displayName = 'Card'
