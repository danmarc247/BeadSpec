import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

export type StackGap = 'tight' | 'group' | 'section'

export interface StackProps extends HTMLAttributes<HTMLElement> {
  /** `tight`: a title and its second line. `group`: fields and rows that belong together. `section`: between groups. */
  gap?: StackGap
  /** Side by side, such as chips or buttons. Wraps when there is no room. */
  row?: boolean
  as?: 'div' | 'ul' | 'ol'
}

const GAP_CLASSES: Record<StackGap, string> = {
  tight: 'gap-(--space-stack-tight)',
  group: 'gap-(--space-stack)',
  section: 'gap-(--space-section)',
}

/** Sets the distance between its children, so that they need no margins. */
export function Stack({ gap = 'group', row = false, as: Element = 'div', className, ...props }: StackProps) {
  return (
    <Element
      className={cn('flex min-w-0', row ? 'flex-wrap items-center gap-(--space-inline)' : ['flex-col', GAP_CLASSES[gap]], className)}
      {...props}
    />
  )
}
