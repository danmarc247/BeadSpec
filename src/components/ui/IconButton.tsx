import { forwardRef } from 'react'
import { cn } from '../../lib/cn'
import { Tooltip } from './Tooltip'

export type IconButtonSize = 'sm' | 'md'

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  shortcut?: string
  description?: string
  size?: IconButtonSize
}

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  sm: 'h-6 min-w-6 rounded-sm',
  md: 'h-(--control-h) min-w-(--control-h)',
}

const BASE_CLASSES = [
  'inline-flex shrink-0 items-center justify-center rounded-md border border-transparent [&>svg]:shrink-0',
  'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg) active:bg-(--color-surface-active)',
  'disabled:text-(--color-fg-faint) disabled:cursor-default disabled:pointer-events-none',
  'transition-colors duration-(--dur-1)',
].join(' ')

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, shortcut, description, size = 'md', type = 'button', children, className, ...rest }, ref) => {
    const buttonClasses = cn(BASE_CLASSES, SIZE_CLASSES[size], className)

    if (rest.disabled) {
      return (
        <button ref={ref} type={type} aria-label={label} className={buttonClasses} {...rest}>
          {children}
        </button>
      )
    }

    return (
      <Tooltip label={label} shortcut={shortcut} description={description}>
        <button ref={ref} type={type} aria-label={label} className={buttonClasses} {...rest}>
          {children}
        </button>
      </Tooltip>
    )
  },
)
IconButton.displayName = 'IconButton'
