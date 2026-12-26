import { useState } from 'react'
import { Flow } from '../../explainer/Flow'
import { DiagramArrow, DiagramBox, DiagramCaption, DiagramPart, DiagramStep } from '../../explainer/parts'
import type { IconName } from '../../ui/Icon'
import { findTerm, type TermId } from '../../../lib/help/gasCityGlossary'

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
    <DiagramPart icon={PARTS[id]!} name={findTerm(id).term} example={example} selected={selected === id} onSelect={() => select(id)} />
  )
  const { term, meaning } = findTerm(selected)
  return (
    <figure className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4">
      <Flow className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-(--color-fg-muted)">
          {part('supervisor')} keeps all your cities running
        </div>
        <DiagramBox active={selected === 'city'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {part('city', 'my-city')}
            <span className="flex items-center gap-2 text-xs text-(--color-fg-muted)">{part('hq')} for work on the city itself</span>
          </div>
          <div className="mt-3 grid gap-3 @lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
            <DiagramBox active={selected === 'rig'}>
              {part('rig', 'web-shop')}
              <div className="mt-3 grid items-center gap-2 @sm:grid-cols-[minmax(min-content,1fr)_auto_minmax(min-content,1fr)_auto_minmax(min-content,1fr)]">
                <DiagramStep part={part('bead')} active={selected === 'bead'}>
                  <span className="font-mono text-2xs text-(--color-fg-muted)">shop-12</span> Fix the login page
                </DiagramStep>
                <DiagramArrow step={0}>claimed by</DiagramArrow>
                <DiagramStep part={part('agent')} active={selected === 'agent'}>worker, uses a coding tool such as Claude Code</DiagramStep>
                <DiagramArrow step={1}>runs as</DiagramArrow>
                <DiagramStep part={part('session')} active={selected === 'session'}>a terminal that edits the code</DiagramStep>
              </div>
            </DiagramBox>
            <DiagramBox active={selected === 'rig'} className="flex flex-col justify-between gap-3">
              {part('rig', 'mobile-app')}
              <p className="text-xs text-(--color-fg-muted)">Every rig has its own beads. Agents can be shared or belong to one rig.</p>
            </DiagramBox>
          </div>
        </DiagramBox>
      </Flow>
      <DiagramCaption icon={PARTS[selected]!} name={term}>{meaning}</DiagramCaption>
    </figure>
  )
}
