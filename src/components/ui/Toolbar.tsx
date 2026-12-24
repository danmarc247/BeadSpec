import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface ToolbarProps {
  /** Read out by screen readers, for example "Filters". */
  label: string
  /** Kept at the right edge, such as the order or a switch between list and board. */
  end?: ReactNode
  className?: string
  children: ReactNode
}

/** The row of controls below the header of a view. It wraps in a narrow window. */
export function Toolbar({ label, end, className, children }: ToolbarProps) {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="toolbar"
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-(--space-inline) border-b border-(--color-border) px-(--space-page-x) py-2',
        className,
      )}
    >
      {children}
      {end && <div data-slot="toolbar-end" className="ml-auto flex items-center gap-(--space-inline)">{end}</div>}
    </div>
  )
}
