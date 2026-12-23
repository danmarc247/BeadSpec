import { cn } from '../../lib/cn'
import { resolveStatus } from '../../lib/palettes'
import { Icon } from './Icon'

interface StatusPillProps {
  status: string
  size?: 'xs' | 'sm'
  icon?: boolean
  title?: string
  className?: string
}

export function StatusPill({ status, size = 'xs', title, className }: StatusPillProps) {
  const spec = resolveStatus(status)
  return (
    <span
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-sm border font-medium whitespace-nowrap',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-2xs',
        spec.classes.bg,
        spec.classes.text,
        spec.classes.border,
        className,
      )}
    >
      <Icon name={spec.glyph} size="sm" className={cn('h-3 w-3 shrink-0', spec.classes.glyph)} />
      {spec.label}
    </span>
  )
}
