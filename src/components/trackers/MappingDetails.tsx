import type { ReactNode } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { formatAbsolute } from '../../lib/format/date'
import type { MappingRow, MappingState } from '../../lib/trackers/mapping'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { visibleText } from '../../lib/visibleText'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { Status } from '../ui/Status'
import { OpenInTracker } from './OpenInTracker'
import { DifferenceTable, MappingStateLabel, OutsideStatus } from './parts'

function explain(state: MappingState, tracker: string): string {
  switch (state) {
    case 'same': return 'Title, status and priority agree, as far as both sides record them.'
    case 'differs': return 'Compare both sides, and correct the one that is wrong.'
    case 'not_compared': return `The bead names this issue. The issue itself was not read from ${tracker}.`
    case 'not_found': return `The bead names an issue that ${tracker} did not list. It may be moved or deleted, or hidden from your token.`
    case 'elsewhere': return 'The bead is linked to something that is not an issue of this project.'
    case 'only_tracker': return 'No bead names this issue. That is fine if nobody works on it here.'
    case 'only_project': return `This bead names no issue. That is fine if nobody follows it in ${tracker}.`
  }
}

export function MappingDetails({ row, facts }: { row: MappingRow | null; facts: TrackerFacts }) {
  const { openTask } = useOpenTask()
  const setState = useSetAppState()
  const openspec = useFeatureFlag('openspec')
  const frame = 'min-h-0 overflow-y-auto border-t border-(--color-border) @regular:border-t-0 @regular:border-l'
  if (!row) {
    return (
      <aside aria-label="Details" className={frame}>
        <EmptyState icon={<Icon name="Link2" size="lg" />} title="Select an entry" description="You see both sides here, and what is different." />
      </aside>
    )
  }
  const { key, issue, bead, state, differences, sharedWith } = row
  return (
    <aside aria-label="Details" className={frame}>
      <div className="space-y-5 p-5">
        <div className="space-y-1.5">
          <MappingStateLabel state={state} facts={facts} className="text-sm font-medium text-(--color-fg)" />
          <p className="text-sm text-(--color-fg-muted)">{explain(state, facts.name)}</p>
        </div>
        {differences.length > 0 && <DifferenceTable differences={differences} facts={facts} />}
        {issue && (
          <Side heading={facts.name} name={issue.key} title={visibleText(issue.title)} actions={<OpenInTracker issue={issue} facts={facts} />}>
            <Fact name="Status"><OutsideStatus issue={issue} /></Fact>
            <Fact name="Assignee">{issue.assignee ? visibleText(issue.assignee) : 'Nobody'}</Fact>
            {issue.priority !== null && <Fact name="Priority">P{issue.priority}</Fact>}
            {issue.labels.length > 0 && <Fact name="Labels">{issue.labels.map(visibleText).join(', ')}</Fact>}
            {issue.updated_at && <Fact name="Changed">{formatAbsolute(issue.updated_at, { includeTime: true })}</Fact>}
          </Side>
        )}
        {!issue && key && <p className="text-sm text-(--color-fg-muted)">{facts.name}: <span className="font-mono text-(--color-fg)">{key}</span></p>}
        {bead && (
          <Side
            heading="This project" name={bead.id} title={visibleText(bead.title)}
            actions={<Button size="sm" data-tour="tracker-open-bead" onClick={() => openTask(bead.id)}>Open bead</Button>}
          >
            <Fact name="Status"><Status status={bead.status} size="sm" /></Fact>
            <Fact name="Priority">P{bead.priority}</Fact>
            <Fact name="Changed">{formatAbsolute(bead.updated_at, { includeTime: true })}</Fact>
            {openspec && bead.changes.map(change => (
              <Fact key={change} name="Plan">
                <Button variant="link" className="h-auto text-left whitespace-normal" onClick={() => setState({ view: 'changes', openspec: { change } })}>{visibleText(change)}</Button>
              </Fact>
            ))}
          </Side>
        )}
        {sharedWith.length > 0 && (
          <div className="text-sm text-(--color-fg-muted)">
            <p>{sharedWith.length === 1 ? 'Another bead names' : `${sharedWith.length} other beads name`} the same issue:</p>
            <ul>
              {sharedWith.slice(0, 20).map(id => (
                <li key={id}><Button variant="link" className="font-mono" onClick={() => setState({ trackerRow: `bead:${id}` })}>{id}</Button></li>
              ))}
            </ul>
          </div>
        )}
        {bead?.external_ref && (
          <details className="text-xs text-(--color-fg-muted)">
            <summary className="cursor-default select-none hover:text-(--color-fg)">Technical details</summary>
            <p className="mt-1.5 font-mono [overflow-wrap:anywhere]">external_ref: {visibleText(bead.external_ref)}</p>
          </details>
        )}
      </div>
    </aside>
  )
}

function Side({ heading, name, title, actions, children }: { heading: string; name: string; title: string; actions: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={heading} className="space-y-2 border-t border-(--color-border) pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-(--color-fg-muted)">{heading} <span className="font-mono font-normal">{name}</span></h3>
        {actions}
      </div>
      <p className="text-sm font-medium text-(--color-fg) [overflow-wrap:anywhere]">{title}</p>
      <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">{children}</dl>
    </section>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs leading-5 text-(--color-fg-muted)">{name}</dt>
      <dd className="min-w-0 text-(--color-fg) [overflow-wrap:anywhere]">{children}</dd>
    </>
  )
}
