import { cn } from '../../lib/cn'
import { getPrioritySpec } from '../../lib/priority'

interface PriorityChipProps {
  value: number
  size?: 'sm' | 'md'
  className?: string
}

export function PriorityChip({ value, size = 'sm', className }: PriorityChipProps) {
  const spec = getPrioritySpec(value)

  return (
    <span
      aria-label={spec.ariaLabel}
      title={spec.ariaLabel}
      className={cn(
        'inline-flex shrink-0 items-center tabular-nums leading-4',
        size === 'md' ? 'text-sm' : 'text-xs',
        spec.textClass,
        className,
      )}
    >
      {spec.code}
    </span>
  )
}
