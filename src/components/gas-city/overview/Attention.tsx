import { useState } from 'react'
import type { AttentionItem, AttentionKind } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatRelative } from '../../../lib/format/date'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Icon, type IconName } from '../../ui/Icon'
import { BeadButton } from '../shared/BeadButton'
import { useCity } from '../shared/cityContext'
import { gcCommand } from '../shared/commands'
import { CopyCommand } from '../shared/CopyCommand'
import { PanelTitle } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { TONE_TEXT, type Tone } from '../shared/tone'
import { WorkerCauses } from '../shared/WorkerCauses'

interface Problems {
  items: AttentionItem[]
  total: number
  /** Said when there are none. */
  nothing: string
}

const SHOWN = 4

/** What needs a person. It takes the most room when there is something, and two short lines when there is nothing. */
export function Attention({ needsYou, stuck }: { needsYou: Problems | null; stuck: Problems | null }) {
  const groups = [
    needsYou && { ...needsYou, title: 'Needs you', tour: 'gas-city-needs-you' },
    stuck && { ...stuck, title: 'Stuck or failing', tour: 'gas-city-stuck' },
  ].filter(group => group !== null)
  const full = groups.filter(({ items }) => items.length > 0)
  const empty = groups.filter(({ items }) => items.length === 0)
  if (groups.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-(--space-stack)">
      {full.length > 0 && (
        <Card className={cn('grid', full.length > 1 && '@4xl:grid-cols-2')}>
          {full.map(group => <Group key={group.tour} {...group} />)}
        </Card>
      )}
      {empty.length > 0 && (
        <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
          {empty.map(({ title, tour, nothing }) => (
            <section key={tour} aria-label={title} data-tour={tour} className="flex min-w-0 items-baseline gap-2">
              <h3 className="shrink-0 font-semibold">{title}</h3>
              <p className="text-(--color-fg-muted)">{nothing}</p>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function Group({ title, tour, items, total }: Problems & { title: string; tour: string }) {
  const [showsAll, setShowsAll] = useState(false)
  const shown = showsAll ? items : items.slice(0, SHOWN)
  return (
    <section aria-label={title} data-tour={tour} className="min-w-0 pb-2">
      <PanelTitle title={title} aside={total} />
      <ul>
        {shown.map((item, index) => <AttentionRow key={`${item.kind}-${(item.kind === 'worker' ? item.bead?.id : item.target ?? item.bead?.id) ?? index}`} item={item} />)}
      </ul>
      {shown.length < items.length && (
        <Button variant="ghost" size="sm" className="mx-2" onClick={() => setShowsAll(true)}>Show {items.length - shown.length} more</Button>
      )}
      {shown.length === items.length && total > items.length && <p className="px-(--space-panel) py-2 text-xs text-(--color-fg-muted)">And {total - items.length} more.</p>}
    </section>
  )
}

const KINDS: Record<AttentionKind, { icon: IconName; tone: Tone }> = {
  mail: { icon: 'Mail', tone: 'info' },
  question: { icon: 'MessageCircleQuestion', tone: 'warning' },
  claim: { icon: 'Unplug', tone: 'warning' },
  order: { icon: 'CalendarX', tone: 'danger' },
  run: { icon: 'CircleX', tone: 'danger' },
  agent: { icon: 'Bot', tone: 'danger' },
  rig: { icon: 'FolderX', tone: 'warning' },
  health: { icon: 'HeartPulse', tone: 'warning' },
  worker: { icon: 'Unplug', tone: 'warning' },
}

function AttentionRow({ item }: { item: AttentionItem }) {
  const { city, openTab } = useCity()
  const { icon, tone } = KINDS[item.kind]
  const tab = ({ mail: 'mail', order: 'orders', rig: 'rigs', agent: 'agents' } as Partial<Record<AttentionKind, string>>)[item.kind]
  return (
    <li className="flex gap-3 px-(--space-panel) py-2">
      <Icon name={icon} className={cn('mt-0.5 shrink-0', TONE_TEXT[tone])} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          {tab
            ? <PlainButton onClick={() => openTab(tab)} title={item.title} className="min-w-0 shrink font-medium hover:text-(--color-accent) hover:underline"><span className="truncate">{item.title}</span></PlainButton>
            : <p className="min-w-0 truncate font-medium" title={item.title}>{item.title}</p>}
          {item.at && <time dateTime={item.at} className="shrink-0 text-xs text-(--color-fg-muted)">{formatRelative(item.at)}</time>}
        </div>
        {item.detail && <p className="mt-0.5 break-words text-(--color-fg-muted)">{item.detail}</p>}
        {item.bead && item.kind !== 'mail' && <BeadButton bead={item.bead} className="mt-1" />}
        {item.kind === 'question' && item.target && (
          <CopyCommand className="mt-2" label="Answer in its terminal" command={gcCommand(city.path, 'session', 'attach', item.target)} />
        )}
        {item.worker && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-(--color-fg-muted) hover:text-(--color-fg)">Likely causes and what to do</summary>
            <div className="mt-2"><WorkerCauses worker={item.worker} cityPath={city.path} session={item.target} /></div>
          </details>
        )}
      </div>
    </li>
  )
}
