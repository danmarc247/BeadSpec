import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { PlainButton } from '../gas-city/shared/PlainButton'
import { Icon, type IconName } from '../ui/Icon'
import { FlowLine } from './Flow'

// Building blocks of the pages that explain a tool, such as "What is Gas City?".

/** A part of a drawing. Choosing it explains it in the DiagramCaption. */
export function DiagramPart({ icon, name, example, selected, onSelect }: {
  icon: IconName
  name: string
  example?: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <PlainButton
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors',
        selected
          ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)'
          : 'border-(--color-border-strong) bg-(--color-bg) text-(--color-fg) hover:border-(--color-accent)',
      )}
    >
      <Icon name={icon} size="sm" className="shrink-0" />
      {name}
      {example && <span className={cn('truncate font-normal', !selected && 'text-(--color-fg-muted)')}>{example}</span>}
    </PlainButton>
  )
}

export function DiagramCaption({ icon, name, children }: { icon: IconName; name: string; children: ReactNode }) {
  return (
    <figcaption aria-live="polite" className="mt-3 flex min-h-12 gap-2 text-sm">
      <Icon name={icon} className="mt-0.5 shrink-0 text-(--color-accent)" />
      <span><strong className="font-semibold">{name}.</strong> <span className="text-(--color-fg-muted)">{children}</span></span>
    </figcaption>
  )
}

export function DiagramBox({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cn('rounded-lg border-2 border-dashed p-3 transition-colors', active ? 'border-(--color-accent) bg-(--color-accent)/5' : 'border-(--color-border-strong)', className)}>
      {children}
    </div>
  )
}

export function DiagramStep({ part, active, children }: { part: ReactNode; active: boolean; children: ReactNode }) {
  return (
    <div className={cn('h-full min-w-0 rounded-md border bg-(--color-bg) p-2.5', active ? 'border-(--color-accent)' : 'border-(--color-border)')}>
      {part}
      <div className="mt-2 text-xs text-(--color-fg-muted)">{children}</div>
    </div>
  )
}

/** An arrow with its meaning, inside a Flow. Points right from the width at which its parts are next to each other, else down. */
export function DiagramArrow({ step, from = 'sm', children }: { step: number; from?: 'sm' | 'lg'; children: string }) {
  return (
    <div className={cn('flex items-center gap-2 pl-3 text-2xs text-(--color-fg-muted)', BESIDE[from].text)}>
      <FlowLine step={step} className={BESIDE[from].line} />
      {children}
    </div>
  )
}

const BESIDE = {
  sm: { text: '@sm:flex-col @sm:items-stretch @sm:gap-0 @sm:pl-0 @sm:text-center', line: '@sm:flow-right' },
  lg: { text: '@lg:flex-col @lg:items-stretch @lg:gap-0 @lg:pl-0 @lg:text-center', line: '@lg:flow-right' },
}

/** What happens, in order. */
export function IconSteps({ steps }: { steps: readonly { icon: IconName; title: string; text: string }[] }) {
  return (
    <ol className="grid gap-x-6 gap-y-4 @sm:grid-cols-2 @lg:grid-cols-4">
      {steps.map(step => (
        <li key={step.title} className="border-t-2 border-(--color-border-strong) pt-3">
          <Icon name={step.icon} className="text-(--color-accent)" />
          <p className="mt-2 text-sm font-medium">{step.title}</p>
          <p className="mt-1 text-sm text-(--color-fg-muted)">{step.text}</p>
        </li>
      ))}
    </ol>
  )
}

export function FactList({ facts }: { facts: readonly { name: string; does?: string; text: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-(--color-border) rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel)">
      {facts.map(fact => (
        <div key={fact.name} className="grid gap-x-6 px-4 py-3 text-sm @sm:grid-cols-[16rem_minmax(0,1fr)]">
          <dt><strong className="font-semibold">{fact.name}</strong>{fact.does && ` ${fact.does}`}</dt>
          <dd className="text-(--color-fg-muted)">{fact.text}</dd>
        </div>
      ))}
    </dl>
  )
}
