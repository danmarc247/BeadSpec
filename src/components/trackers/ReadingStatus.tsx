import type { TrackerConnection } from '../../bindings'
import { formatAbsolute } from '../../lib/format/date'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { readTracker, stopReading, useReading } from '../../stores/trackerReadings'
import { useTrackerInfo } from '../../hooks/useTracker'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { adviceFor, isSetupProblem } from './problem'
import { openTrackerGuide } from './guideStore'
import { useTrackerSetup } from './setupStore'

/** Says what was read, from where and when. */
export function ReadingSummary({ facts, connection }: { facts: TrackerFacts; connection: TrackerConnection }) {
  const { reading, isReading } = useReading(connection)
  const host = useTrackerInfo(connection).data?.host
  if (isReading) return <>Reading the issues of {connection.project} from {facts.name}…</>
  if (!reading) return <>Nothing was read from {facts.name} yet. The links come from the beads.</>
  const count = reading.issues.length
  return (
    <>
      Read {count.toLocaleString()} {count === 1 ? 'issue' : 'issues'} of {connection.project}
      {host && ` from ${host}`} on <time data-tour="tracker-read" dateTime={reading.read_at}>{formatAbsolute(reading.read_at, { includeTime: true })}</time>.
      {reading.capped && ` ${facts.name} has more. The least recently changed ones are missing here.`}
    </>
  )
}

export function ReadButton({ facts, connection, variant }: { facts: TrackerFacts; connection: TrackerConnection; variant?: 'primary' | 'secondary' }) {
  const { reading, isReading } = useReading(connection)
  return (
    <>
      <Button
        data-tour="tracker-read-button"
        variant={variant ?? (reading ? 'secondary' : 'primary')}
        loading={isReading}
        leadingIcon={<Icon name="Download" size="sm" />}
        onClick={() => void readTracker(connection)}
      >
        {reading ? 'Read again' : `Read from ${facts.name}`}
      </Button>
      {isReading && <Button variant="ghost" onClick={() => stopReading(connection)}>Stop reading</Button>}
    </>
  )
}

/** Why the last reading failed. What was read before stays on screen. */
export function ReadingProblem({ connection }: { connection: TrackerConnection }) {
  const { reading, error, isReading } = useReading(connection)
  const setOpen = useTrackerSetup(state => state.setOpen)
  if (!error || isReading) return null
  const advice = adviceFor(error)
  return (
    <div role="alert" className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border border-(--color-danger)/40 bg-(--color-danger-subtle) px-3 py-2 text-sm text-(--color-fg)">
      <Icon name="CircleX" size="sm" className="mt-0.5 shrink-0 text-(--color-danger)" />
      <div className="min-w-0 flex-1 basis-60">
        <p>{error.message}{advice && ` ${advice}`}</p>
        {reading && <p className="text-(--color-fg-muted)">You still see what was read before.</p>}
        {error.detail && (
          <details className="mt-1 text-xs text-(--color-fg-muted)">
            <summary className="cursor-default select-none">Technical details</summary>
            <p className="mt-1 font-mono">{error.detail}</p>
          </details>
        )}
      </div>
      <Button size="sm" onClick={() => openTrackerGuide(connection, connection.kind, true)}>Causes and fixes</Button>
      {isSetupProblem(error) && <Button size="sm" onClick={() => setOpen(true)}>Check the setup</Button>}
    </div>
  )
}
