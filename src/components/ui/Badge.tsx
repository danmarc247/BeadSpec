import { forwardRef } from 'react'
import { cn } from '../../lib/cn'
import { TONE_CLASSES, type PaletteClassSet } from '../../lib/palettes'

export type BadgeVariant = 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant
}

const BADGE_PALETTE: Record<BadgeVariant, PaletteClassSet> = {
  default: {
    bg: 'bg-(--color-surface-hi)',
    text: 'text-(--color-fg)',
    border: 'border-(--color-border)',
    dot: 'bg-(--color-fg-subtle)',
  },
  success: TONE_CLASSES.success,
  warning: TONE_CLASSES.warning,
  danger:  TONE_CLASSES.danger,
  info:    TONE_CLASSES.info,
  muted:   TONE_CLASSES.neutral,
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ variant = 'default', className, ...props }, ref) => {
    const palette = BADGE_PALETTE[variant]

    return (
      <span
        ref={ref}
        className={cn(
          'inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs font-medium leading-4',
          palette.bg,
          palette.text,
          palette.border,
          className,
        )}
        {...props}
      />
    )
  },
)

Badge.displayName = 'Badge'
