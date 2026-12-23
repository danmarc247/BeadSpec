import { cn } from '../../lib/cn'
import { resolveStatus } from '../../lib/palettes'

interface StatusDotProps {
  status: string
  size?: 'sm' | 'md'
  /** Kept for backwards compatibility; decorative glows are disabled per design foundations. */
  glow?: boolean
  className?: string
}

export function StatusDot({ status, size = 'sm', className }: StatusDotProps) {
  const { classes } = resolveStatus(status)
  const sizeClass = size === 'md' ? 'h-2.5 w-2.5' : 'h-1.5 w-1.5'
  return (
    <span
      aria-hidden
      className={cn('shrink-0 rounded-full', classes.dot, sizeClass, className)}
    />
  )
}
