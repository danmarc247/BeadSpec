import type { ReactNode } from 'react'
import type { TrackerConnection } from '../../bindings'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useMapping, useTracker } from '../../hooks/useTracker'
import { countOpen } from '../../lib/trackers/mapping'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { useReading } from '../../stores/trackerReadings'
import { Button } from '../ui/Button'
import { Skeleton } from '../ui/Skeleton'
import { ReadButton, ReadingProblem, ReadingSummary } from './ReadingStatus'
import { useTrackerSetup } from './setupStore'

/** The issue tracker on the Progress page. Nothing at all while the module is off. */
export function TrackerWidget() {
  const { enabled, facts, connection } = useTracker()
  const setOpen = useTrackerSetup(state => state.setOpen)
  if (!enabled) return null
  if (!facts) {
    return (
      <Frame title="Issue tracker: None" actions={<Button size="sm" onClick={() => setOpen(true)}>Choose a tracker</Button>}>
        <p className="text-sm text-(--color-fg-muted)">This project tracks its work in Beads alone. Nothing is missing.</p>
      </Frame>
    )
  }
  if (!connection) {
    return (
      <Frame title={facts.name} actions={<Button size="sm" variant="primary" onClick={() => setOpen(true)}>Finish the setup</Button>}>
        <p className="text-sm text-(--color-fg-muted)">BeadSpec+ does not know yet where the issues are.</p>
      </Frame>
    )
  }
  return <Coverage facts={facts} connection={connection} />
}

function Frame({ title, actions, children }: { title: string; actions: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby="tracker-widget-heading" data-tour="progress-tracker" className="rounded-xl border border-(--color-border) bg-(--color-surface) p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="tracker-widget-heading" className="text-sm font-semibold text-(--color-fg)">{title}</h2>
        <div className="flex flex-wrap items-center gap-2 progress-print-hide">{actions}</div>
      </div>
      {children}
    </section>
  )
}

function Coverage({ facts, connection }: { facts: TrackerFacts; connection: TrackerConnection }) {
  const setState = useSetAppState()
  const { beads, rows } = useMapping()
  const { reading } = useReading(connection)
  const counts = countOpen(rows)
  const figures = [
    { label: 'Linked', value: counts.linked },
    ...(reading ? [
      { label: 'Different', value: counts.differs },
      { label: `Only in ${facts.name}`, value: counts.only_tracker },
    ] : []),
    { label: 'Only in this project', value: counts.only_project },
  ]
  return (
    <Frame
      title={`${facts.name}: ${connection.project}`}
      actions={<>
        <ReadButton facts={facts} connection={connection} variant="secondary" />
        <Button size="sm" onClick={() => setState({ view: 'tracker', trackerRow: undefined })}>Show mapping</Button>
      </>}
    >
      {beads.isPending ? <Skeleton className="h-10 w-full" /> : beads.error ? (
        <p role="alert" className="text-sm text-(--color-fg)">The beads of this project could not be read.</p>
      ) : (
        <dl className="flex flex-wrap gap-x-10 gap-y-3" aria-label="Unfinished work">
          {figures.map(({ label, value }) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-(--color-fg-muted)">{label}</dt>
              <dd className="text-xl font-semibold text-(--color-fg) tabular-nums">{value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-3 space-y-2">
        <p className="text-xs text-(--color-fg-muted)">Counts unfinished work. <ReadingSummary facts={facts} connection={connection} /></p>
        <ReadingProblem connection={connection} />
      </div>
    </Frame>
  )
}
