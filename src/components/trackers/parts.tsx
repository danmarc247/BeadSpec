import type { OutsideIssue } from '../../bindings'
import { cn } from '../../lib/cn'
import type { Difference, MappingState } from '../../lib/trackers/mapping'
import { stateText } from '../../lib/trackers/mapping'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { visibleText } from '../../lib/visibleText'
import { Icon, type IconName } from '../ui/Icon'
import { Status } from '../ui/Status'

const STATE_ICONS: Record<MappingState, IconName> = {
  same: 'Equal',
  differs: 'EqualNot',
  not_compared: 'Link2',
  not_found: 'Link2Off',
  elsewhere: 'ExternalLink',
  only_tracker: 'ArrowLeftToLine',
  only_project: 'ArrowRightToLine',
}

export function MappingStateLabel({ state, facts, className }: { state: MappingState; facts: TrackerFacts; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <Icon name={STATE_ICONS[state]} size="sm" className={cn('shrink-0', state === 'differs' ? 'text-(--color-info)' : 'text-(--color-fg-subtle)')} />
      <span className="truncate">{stateText(state, facts.name)}</span>
    </span>
  )
}

/** The state with the name it has in the tracker. */
export function OutsideStatus({ issue }: { issue: OutsideIssue }) {
  const name = visibleText(issue.state_name)
  return <Status status={issue.state} size="sm" label={name.charAt(0).toUpperCase() + name.slice(1)} />
}

const FIELD_NAMES: Record<Difference['field'], string> = { title: 'Title', state: 'Status', priority: 'Priority' }

export function DifferenceTable({ differences, facts }: { differences: Difference[]; facts: TrackerFacts }) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead className="text-xs text-(--color-fg-muted)">
        <tr>
          <th scope="col" className="w-18 py-1 font-medium"><span className="sr-only">Field</span></th>
          <th scope="col" className="py-1 pr-3 font-medium">{facts.name}</th>
          <th scope="col" className="py-1 font-medium">This project</th>
        </tr>
      </thead>
      <tbody>
        {differences.map(({ field, tracker, project }) => (
          <tr key={field} className="border-t border-(--color-border) align-top [overflow-wrap:anywhere]">
            <th scope="row" className="py-1.5 text-xs font-medium text-(--color-fg-muted)">{FIELD_NAMES[field]}</th>
            <td className="py-1.5 pr-3 text-(--color-fg)">{visibleText(tracker)}</td>
            <td className="py-1.5 text-(--color-fg)">{visibleText(project)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
