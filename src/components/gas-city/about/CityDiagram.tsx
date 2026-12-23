import { useState, type ReactNode } from 'react'
import { cn } from '../../../lib/cn'
import { Icon, type IconName } from '../../ui/Icon'
import { findTerm, type TermId } from './glossary'
import { PlainButton } from '../shared/PlainButton'

const PARTS: Partial<Record<TermId, IconName>> = {
  supervisor: 'ServerCog',
  city: 'Building2',
  hq: 'Landmark',
  rig: 'Building',
  bead: 'CircleDot',
  agent: 'Bot',
  session: 'SquareTerminal',
}

/** How the parts fit together. Choosing a part explains it below. */
export function CityDiagram() {
  const [selected, select] = useState<TermId>('city')
  const part = (id: TermId, example?: string) => (
    <PlainButton
      aria-pressed={selected === id}
      onClick={() => select(id)}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors',
        selected === id
          ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)'
          : 'border-(--color-border-strong) bg-(--color-bg) text-(--color-fg) hover:border-(--color-accent)',
      )}
    >
      <Icon name={PARTS[id]!} size="sm" className="shrink-0" />
      {findTerm(id).term}
      {example && <span className={cn('truncate font-normal', selected === id ? 'opacity-80' : 'text-(--color-fg-muted)')}>{example}</span>}
    </PlainButton>
  )
  const { term, meaning } = findTerm(selected)
  return (
    <figure className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-(--color-fg-muted)">
          {part('supervisor')} keeps all your cities running
        </div>
        <Box active={selected === 'city'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {part('city', 'my-city')}
            <span className="flex items-center gap-2 text-xs text-(--color-fg-muted)">{part('hq')} for work on the city itself</span>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
            <Box active={selected === 'rig'}>
              {part('rig', 'web-shop')}
              <div className="mt-3 grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
                <Step part={part('bead')} active={selected === 'bead'}>
                  <span className="font-mono text-[11px] text-(--color-fg-subtle)">shop-12</span> Fix the login page
                </Step>
                <Arrow>claimed by</Arrow>
                <Step part={part('agent')} active={selected === 'agent'}>worker, uses a coding tool such as Claude Code</Step>
                <Arrow>runs as</Arrow>
                <Step part={part('session')} active={selected === 'session'}>a terminal that edits the code</Step>
              </div>
            </Box>
            <Box active={selected === 'rig'} className="flex flex-col justify-between gap-3">
              {part('rig', 'mobile-app')}
              <p className="text-xs text-(--color-fg-muted)">Every rig has its own beads. Agents can be shared or belong to one rig.</p>
            </Box>
          </div>
        </Box>
      </div>
      <figcaption aria-live="polite" className="mt-3 flex min-h-12 gap-2 text-sm">
        <Icon name={PARTS[selected]!} className="mt-0.5 shrink-0 text-(--color-accent)" />
        <span><strong className="font-semibold">{term}.</strong> <span className="text-(--color-fg-muted)">{meaning}</span></span>
      </figcaption>
    </figure>
  )
}

function Box({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cn('rounded-lg border-2 border-dashed p-3 transition-colors', active ? 'border-(--color-accent) bg-(--color-accent)/5' : 'border-(--color-border-strong)', className)}>
      {children}
    </div>
  )
}

function Step({ part, active, children }: { part: ReactNode; active: boolean; children: ReactNode }) {
  return (
    <div className={cn('h-full rounded-md border bg-(--color-bg) p-2.5', active ? 'border-(--color-accent)' : 'border-(--color-border)')}>
      {part}
      <p className="mt-2 text-xs text-(--color-fg-muted)">{children}</p>
    </div>
  )
}

function Arrow({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-1 text-[11px] text-(--color-fg-muted) sm:flex-col sm:gap-0">
      {children}
      <Icon name="ArrowRight" size="sm" className="rotate-90 sm:rotate-0" />
    </div>
  )
}
