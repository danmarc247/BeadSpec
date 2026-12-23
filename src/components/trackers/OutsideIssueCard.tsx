import { useSetAppState } from '../../contexts/HashStateContext'
import { useOutsideIssue } from '../../hooks/useTracker'
import { formatAbsolute } from '../../lib/format/date'
import { visibleText } from '../../lib/visibleText'
import { Button } from '../ui/Button'
import { OpenInTracker } from './OpenInTracker'
import { DifferenceTable, OutsideStatus } from './parts'
import { ReadButton, ReadingProblem } from './ReadingStatus'

/** The outside issue of a bead. Shows nothing for a bead without one, or while the module is off. */
export function OutsideIssueCard({ taskId }: { taskId: string }) {
  const outside = useOutsideIssue(taskId)
  const setState = useSetAppState()
  if (!outside) return null
  const { facts, connection, bead, issue, isPullRequest, reading, differences } = outside
  const { link } = bead

  return (
    <section aria-label={`${facts.name} issue`} data-tour="tracker-issue" className="space-y-2 px-5 py-3.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
        <h3 className="text-xs font-medium text-(--color-fg-muted)">{facts.name}</h3>
        {link.kind === 'issue' && <span className="font-mono text-xs text-(--color-fg-muted)">{link.key}</span>}
        {issue && <span className="text-xs"><OutsideStatus issue={issue} /></span>}
        {issue?.assignee && <span className="text-xs text-(--color-fg-muted)">{visibleText(issue.assignee)}</span>}
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {link.kind === 'issue' && !reading && <ReadButton facts={facts} connection={connection} variant="secondary" />}
          <Button size="sm" variant="ghost" onClick={() => setState({ view: 'tracker', trackerRow: `bead:${taskId}` })}>Show in mapping</Button>
          {issue && <OpenInTracker issue={issue} facts={facts} />}
        </span>
      </div>
      {link.kind === 'elsewhere' && (
        <p className="text-sm text-(--color-fg-muted) [overflow-wrap:anywhere]">
          This bead is linked to something outside {connection.project}: {visibleText(bead.external_ref ?? '')}
        </p>
      )}
      {link.kind === 'issue' && !reading && (
        <p className="text-sm text-(--color-fg-muted)">The link comes from the bead. The issue itself was not read yet.</p>
      )}
      {link.kind === 'issue' && reading && !issue && (
        <p className="text-sm text-(--color-fg-muted)">
          {isPullRequest ? 'This is a pull request, not an issue.' : reading.capped ? 'It is not among the issues that were read.' : `${facts.name} did not list this issue. It may be moved or deleted.`}
        </p>
      )}
      {!reading && <ReadingProblem connection={connection} />}
      {issue && (differences.length > 0
        ? <DifferenceTable differences={differences} facts={facts} />
        : <p className="text-sm text-(--color-fg) [overflow-wrap:anywhere]">{visibleText(issue.title)}</p>)}
      {reading && <p className="text-xs text-(--color-fg-muted)">Read on {formatAbsolute(reading.read_at, { includeTime: true })}</p>}
    </section>
  )
}
