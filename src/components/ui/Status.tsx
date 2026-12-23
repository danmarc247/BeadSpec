import { cn } from '../../lib/cn'
import { resolveStatus } from '../../lib/palettes'
import { Icon } from './Icon'

export interface StatusProps {
  status: string
  glyphOnly?: boolean
  label?: string
  size?: 'sm' | 'md'
  title?: string
  className?: string
}

export function Status({
  status,
  glyphOnly = false,
  label,
  size = 'md',
  title,
  className,
}: StatusProps) {
  const spec = resolveStatus(status)
  const displayLabel = label ?? spec.label

  if (glyphOnly) {
    return (
      <span
        role="img"
        aria-label={displayLabel}
        title={title ?? displayLabel}
        className={cn('inline-flex shrink-0 items-center justify-center', className)}
      >
        <Icon name={spec.glyph} size={size} className={spec.classes.glyph} />
      </span>
    )
  }

  return (
    <span
      title={title}
      className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap', className)}
    >
      <Icon name={spec.glyph} size={size} className={cn('shrink-0', spec.classes.glyph)} />
      <span>{displayLabel}</span>
    </span>
  )
}
