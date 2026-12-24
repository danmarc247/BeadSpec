import { useId, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface SectionProps {
  title: string
  description?: string
  actions?: ReactNode
  className?: string
  children: ReactNode
}

/** A titled group on a page, without a frame. Put several of them in `<Stack gap="section">`. */
export function Section({ title, description, actions, className, children }: SectionProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-slot="section" className={cn('flex min-w-0 flex-col gap-(--space-stack)', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-(--space-stack-tight)">
          <h3 id={id} className="text-sm font-semibold text-(--color-fg)">{title}</h3>
          {description && <p className="max-w-(--width-text) text-xs text-(--color-fg-muted)">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-(--space-inline)">{actions}</div>}
      </div>
      {children}
    </section>
  )
}
