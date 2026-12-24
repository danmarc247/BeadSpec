import { useMemo, useState } from 'react'
import type { DifferenceKind, Task, TaskDifference } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useOpenTask } from '../../hooks/useOpenTask'
import { usePlanDifferences } from '../../hooks/useSpecReview'
import { useTasks } from '../../hooks/useTasks'
import { statusChange } from '../../lib/actions/issueActions'
import { errorMessage } from '../../lib/errorMessage'
import { statusLabel } from '../../lib/status'
import { HelpLink } from '../help/HelpLink'
import { Button } from '../ui/Button'
import { Section } from './parts'

const FEW = 5

const EXPLANATIONS: Record<DifferenceKind, string | null> = {
  // The two facts say it all.
  ticked_but_open: null,
  text_changed: 'The numbers match, but the texts differ. One of the two was probably rewritten.',
  not_in_tasks: 'This task was removed or renumbered. The issue is still there.',
  unclear: 'BeadSpec+ cannot tell from these issues whether the task is done.',
}

interface PlanDifferencesProps {
  project: string
  change: string
  /** Only what concerns this issue. */
  issueId?: string
}

/** Where the ticks of a change and the status of its issues disagree. Takes no room when they agree. */
export function PlanDifferences({ project, change, issueId }: PlanDifferencesProps) {
  const { data, error, isFetching, refetch } = usePlanDifferences(project, change)
  const { allTasks } = useTasks()
  const [showsAll, setShowsAll] = useState(false)
  const issues = useMemo(() => new Map(allTasks.map(task => [task.id, task])), [allTasks])

  // An issue that was closed a moment ago is settled, also before the next comparison.
  const isSettled = ({ kind, issue_ids }: TaskDifference) =>
    kind === 'ticked_but_open' && issue_ids.every(id => issues.get(id)?.status === 'closed')
  const differences = (data ?? []).filter(difference =>
    !isSettled(difference) && (issueId === undefined || difference.issue_ids.includes(issueId)))

  if (error && !data) return (
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-(--color-fg-muted)">
      <span className="min-w-0 break-words">Could not compare the tasks with their issues. {errorMessage(error)}</span>
      <Button variant="ghost" size="xs" loading={isFetching} onClick={() => void refetch()}>Try again</Button>
    </p>
  )
  if (differences.length === 0) return null

  const shown = showsAll ? differences : differences.slice(0, FEW)
  return (
    <div data-tour="openspec-differences">
      <Section title={`Tasks and issues that differ (${differences.length})`} aside={<HelpLink topic="openspec.differences" />}>
        <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
          {shown.map(difference => (
            <Row
              key={`${difference.kind}:${difference.file}:${difference.line}:${difference.issue_ids.join()}`}
              project={project} difference={difference} issues={issues} from={issueId}
            />
          ))}
        </ul>
        {shown.length < differences.length && (
          <Button variant="ghost" size="xs" className="mt-1" onClick={() => setShowsAll(true)}>Show all {differences.length}</Button>
        )}
        {differences.some(({ kind }) => kind === 'ticked_but_open') && (
          <p className="mt-2 text-xs leading-5 text-(--color-fg-muted)">
            If the work is done, close the issue. If it is not, remove the tick in the list of tasks. BeadSpec+ never does that automatically.
          </p>
        )}
      </Section>
    </div>
  )
}

function Row({ project, difference, issues, from }: {
  project: string; difference: TaskDifference; issues: ReadonlyMap<string, Task>; from: string | undefined
}) {
  const { change, kind, line, task, issue_ids } = difference
  const file = difference.file ?? 'tasks.md'
  const { openTask, openDoc } = useOpenTask()
  const { apply } = useIssueChanges()
  const isTicked = kind === 'ticked_but_open'
  const open = isTicked ? issue_ids.filter(id => issues.get(id)?.status !== 'closed') : issue_ids
  const explanation = EXPLANATIONS[kind]
  return (
    <li className="px-3 py-2.5 text-sm leading-6">
      <p className="break-words text-(--color-fg)">{task ?? issues.get(issue_ids[0])?.title ?? issue_ids[0]}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-(--color-fg-muted)">
        <dt>Task</dt>
        <dd>
          {line === null ? 'No longer in the list of tasks' : (
            <>
              {isTicked && 'Ticked in '}
              <Button variant="link" size="xs" className="h-6 px-0 text-sm" onClick={() => openDoc(change, file)}>{file}, line {line}</Button>
            </>
          )}
        </dd>
        <dt>{open.length === 1 ? 'Issue' : 'Issues'}</dt>
        <dd>
          <ul>
            {open.map(id => {
              const issue = issues.get(id)
              return (
                <li key={id} className="flex flex-wrap items-center gap-x-2">
                  <Button variant="link" size="xs" className="h-6 px-0 text-sm" onClick={() => openTask(id, { from })}>{id}</Button>
                  {issue ? <span>{statusLabel(issue.status)}</span> : isTicked && <span>Not closed</span>}
                  {isTicked && issue && (
                    <Button size="xs" className="ml-auto" aria-label={`Close issue ${id}`} onClick={() => void apply(project, [issue], statusChange('closed'))}>
                      Close issue
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </dd>
      </dl>
      {explanation && <p className="text-xs leading-5 text-(--color-fg-muted)">{explanation}</p>}
    </li>
  )
}
