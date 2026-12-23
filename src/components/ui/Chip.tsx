import type { KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { Icon } from './Icon'

export interface ChipProps {
  /** Label value, or full `key:value` string (split on the first colon for label chips). */
  label: string
  /** Optional filter field name; renders as a filter chip when combined with `onRemove`. */
  name?: string
  /** Dense row variant (16px height, no border, surface-hi fill). */
  dense?: boolean
  onRemove?: () => void
  removeLabel?: string
  title?: string
  className?: string
}

export function Chip({
  label,
  name,
  dense = false,
  onRemove,
  removeLabel,
  title,
  className,
}: ChipProps) {
  if (onRemove) {
    const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        onRemove()
      }
    }

    return (
      <span
        title={title}
        className={cn(
          'inline-flex h-6 max-w-full shrink-0 items-center gap-1 rounded-sm bg-(--color-surface-hi) pl-1.5 pr-0.5 text-xs leading-4 text-(--color-fg) whitespace-nowrap',
          className,
        )}
      >
        {name && <span className="text-(--color-fg-subtle)">{name}</span>}
        <span className="truncate">{label}</span>
        <Button
          variant="ghost"
          size="xs"
          aria-label={removeLabel ?? `Remove ${name ? `${name} ` : ''}${label}`}
          onClick={onRemove}
          onKeyDown={handleKeyDown}
          className="h-5 w-5 rounded-sm border-0 p-0 text-(--color-fg-subtle) hover:bg-(--color-surface-active) hover:text-(--color-fg)"
        >
          <Icon name="X" size="sm" className="h-3 w-3" />
        </Button>
      </span>
    )
  }

  const colonIndex = label.indexOf(':')
  const hasPrefix = colonIndex > 0 && colonIndex < label.length - 1

  return (
    <span
      title={title ?? label}
      className={cn(
        'inline-flex max-w-full shrink-0 items-center rounded-sm whitespace-nowrap',
        dense
          ? 'h-4 border-transparent bg-(--color-surface-hi) px-1 text-2xs leading-4'
          : 'h-5 border border-(--color-border) px-1.5 text-xs leading-4',
        className,
      )}
    >
      {hasPrefix ? (
        <>
          <span className="text-(--color-fg-subtle)">{label.slice(0, colonIndex + 1)}</span>
          <span className="truncate text-(--color-fg-muted)">{label.slice(colonIndex + 1)}</span>
        </>
      ) : (
        <span className="truncate text-(--color-fg-muted)">{label}</span>
      )}
    </span>
  )
}
