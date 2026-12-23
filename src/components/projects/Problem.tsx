import type { ReactNode } from 'react'
import type { LocationProblem } from '../../bindings'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { Icon } from '../ui/Icon'
import { PROBLEMS } from './problems'

interface NoticeProps {
  title: string
  children: ReactNode
  /** The original message. */
  details?: string
  actions?: ReactNode
}

/** Something stands in the way: what it is, the next step, and the original words for whoever needs them. */
export function Notice({ title, children, details, actions }: NoticeProps) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg bg-(--color-surface) p-4 ring-1 ring-(--color-border) ring-inset">
      <Icon name="CircleAlert" className="mt-0.5 shrink-0 text-(--color-danger)" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <div>
          <h3 className="text-sm font-medium text-(--color-fg)">{title}</h3>
          <p className="mt-1 text-sm text-pretty text-(--color-fg-muted)">{children}</p>
        </div>
        {actions}
        {details && (
          <details className="w-full text-xs">
            <summary className="w-fit cursor-default text-(--color-fg-muted) hover:text-(--color-fg)">Technical details</summary>
            <pre className="mt-2 max-h-32 overflow-auto rounded-md bg-(--color-bg) p-2.5 font-mono text-xs whitespace-pre-wrap text-(--color-fg-muted) [overflow-wrap:anywhere]">{details}</pre>
          </details>
        )}
      </div>
    </div>
  )
}

export function Problem({ problem }: { problem: LocationProblem }) {
  const { title, text } = PROBLEMS[problem.kind]
  return (
    <Notice title={title} details={problem.detail} actions={problem.command && <CopyCommand command={problem.command} className="w-full" />}>
      {text}
    </Notice>
  )
}
