import { useMemo, useState } from 'react'
import type { TrackerConnection } from '../../bindings'
import { useAppState } from '../../contexts/HashStateContext'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { useMapping, useTracker } from '../../hooks/useTracker'
import { useViewFilters } from '../../hooks/useViewFilters'
import { errorMessage } from '../../lib/errorMessage'
import { stateText, type MappingRow, type MappingState } from '../../lib/trackers/mapping'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { defineFilters } from '../../lib/view-filters'
import { visibleText } from '../../lib/visibleText'
import { useReading } from '../../stores/trackerReadings'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { LearnButton } from '../learn/LearnButton'
import { PanelHeader } from '../shared/PanelHeader'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { TrackerSetup } from '../setup/TrackerSetup'
import { MappingDetails } from './MappingDetails'
import { MappingList } from './MappingList'
import { ReadButton, ReadingProblem, ReadingSummary } from './ReadingStatus'
import { useTrackerSetup } from './setupStore'
import { TrackerSyncDialog } from './TrackerSyncDialog'

const STATES: MappingState[] = ['differs', 'same', 'not_compared', 'only_tracker', 'only_project', 'not_found', 'elsewhere']

const filtersFor = (tracker: string) => defineFilters<MappingRow>({
  noun: ['entry', 'entries'],
  text: ({ key, issue, bead }) => [key, issue?.title, bead?.id, bead?.title, issue?.assignee],
  filters: [
    { kind: 'choice', id: 'match', label: 'Match', value: row => row.state, options: STATES.map(value => ({ value, label: stateText(value, tracker) })) },
    { kind: 'yes-no', id: 'finished', label: 'Work', yes: 'Finished', no: 'Unfinished', value: row => row.finished },
    { kind: 'choice', id: 'assignee', label: `Assignee in ${tracker}`, value: row => (row.issue ? row.issue.assignee ?? '' : null), optionLabel: name => (name ? visibleText(name) : 'Nobody') },
  ],
  sorts: [
    { id: 'match', label: 'Match', by: row => STATES.indexOf(row.state) },
    { id: 'key', label: 'Issue number', by: row => (row.key ? Number(/\d+$/.exec(row.key)?.[0]) : null) },
    { id: 'title', label: 'Title', by: row => row.issue?.title ?? row.bead?.title },
  ],
  start: { yesNo: { finished: false } },
})

/** Which bead belongs to which outside issue. This page can only show, not change. */
export function TrackerView() {
  const { project, facts, connection } = useTracker()
  const isViewOnly = useIsViewOnly(project)
  const setOpen = useTrackerSetup(state => state.setOpen)
  const [syncOpen, setSyncOpen] = useState(false)
  if (!facts) return null
  return (
    <div className="flex h-full flex-col overflow-hidden" data-tour="tracker-main">
      <PanelHeader
        title={connection ? `${facts.name}: ${connection.project}` : facts.name}
        description="Which bead belongs to which issue. This page only shows, it never changes a bead or an issue."
        help="beadspec.tracker"
        actions={connection && <>
          <LearnButton id="trackers" />
          <Button variant="ghost" onClick={() => setOpen(true)}>Setup</Button>
          {project && !isViewOnly && (
            <Button
              variant="secondary"
              leadingIcon={<Icon name="ArrowLeftRight" size="sm" />}
              onClick={() => setSyncOpen(true)}
            >
              Sync…
            </Button>
          )}
          <ReadButton facts={facts} connection={connection} />
        </>}
      />
      {connection
        ? <Mapping key={JSON.stringify(connection)} facts={facts} connection={connection} />
        : <TrackerSetup facts={facts} />}
      {connection && project && !isViewOnly && syncOpen && (
        <TrackerSyncDialog
          open={syncOpen}
          onOpenChange={setSyncOpen}
          project={project}
          facts={facts}
        />
      )}
    </div>
  )
}

function Mapping({ facts, connection }: { facts: TrackerFacts; connection: TrackerConnection }) {
  const { state, setState } = useAppState()
  const { beads, rows } = useMapping()
  const { error } = useReading(connection)
  const definition = useMemo(() => filtersFor(facts.name), [facts.name])
  const view = useViewFilters(`tracker-${facts.kind}`, definition, rows)
  const selected = rows.find(row => row.id === state.trackerRow) ?? null

  if (beads.error) {
    return <ErrorState title="The beads of this project could not be read" details={errorMessage(beads.error)} retry={() => void beads.refetch()} />
  }
  if (beads.isPending) {
    return <div role="status" aria-label="Loading beads"><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>
  }
  return (
    <>
      <div className="space-y-2 border-b border-(--color-border) px-5 py-2.5">
        <p role="status" className="text-sm text-(--color-fg-muted)"><ReadingSummary facts={facts} connection={connection} /></p>
        {error && <ReadingProblem connection={connection} />}
      </div>
      <ViewFilterBar view={view} />
      {view.total === 0 ? (
        <EmptyState
          icon={<Icon name="Link2" size="lg" />} title="No beads and no issues yet"
          description={`Beads of this project and issues of ${connection.project} will be listed here.`}
        />
      ) : (
        <div className="@container min-h-0 flex-1">
          <div className="grid h-full grid-rows-[minmax(0,1fr)_minmax(0,1fr)] @regular:grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)] @regular:grid-rows-1">
            {view.rows.length === 0
              ? <NoMatches view={view} />
              : <MappingList rows={view.rows} facts={facts} selected={selected?.id ?? null} onSelect={trackerRow => setState({ trackerRow })} />}
            <MappingDetails row={selected} facts={facts} />
          </div>
        </div>
      )}
    </>
  )
}
