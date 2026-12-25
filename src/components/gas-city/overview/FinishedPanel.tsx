import { useState } from 'react'
import { formatRelative } from '../../../lib/format/date'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { BeadButton } from '../shared/BeadButton'
import { Nothing, Panel } from '../shared/Panel'
import { lastHours, type Finished } from './finished'

const SHOWN = 6

/** The beads that were closed in the last hours, the newest first. */
export function FinishedPanel({ finished, loading }: { finished: Finished | null; loading: boolean }) {
  const [showsAll, setShowsAll] = useState(false)
  const beads = finished?.beads ?? []
  const shown = showsAll ? beads : beads.slice(0, SHOWN)
  return (
    <Panel title="Finished" icon="CircleCheck" aside={finished ? lastHours(finished.hours) : undefined} className="@2xl:@max-5xl:col-span-2">
      {loading ? <Nothing icon="Loader">Loading what was finished</Nothing>
        : !finished ? <Nothing icon="CircleHelp">The activity could not be read.</Nothing>
        : beads.length === 0 ? <Nothing icon="CircleCheck">No bead was closed.</Nothing>
        : (
          <ul className="pb-2">
            {shown.map(({ bead, at }) => (
              <li key={bead.id} className="flex items-baseline justify-between gap-3 px-(--space-panel) py-1 text-sm">
                <BeadButton bead={bead} />
                <time dateTime={at} className="shrink-0 text-xs text-(--color-fg-muted)">{formatRelative(at)}</time>
              </li>
            ))}
            {shown.length < beads.length && (
              <li className="px-2"><Button variant="ghost" size="sm" leadingIcon={<Icon name="ChevronDown" size="sm" />} onClick={() => setShowsAll(true)}>Show {beads.length - shown.length} more</Button></li>
            )}
          </ul>
        )}
    </Panel>
  )
}
