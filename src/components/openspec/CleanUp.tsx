import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ValidationItem } from '../../bindings'
import type { OpenSpecState } from '../../hooks/useHashState'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useHasBeads } from '../../hooks/useProject'
import { useTasks } from '../../hooks/useTasks'
import { commands, listChangeSummaries, unwrap } from '../../ipc'
import { statusChange } from '../../lib/actions/issueActions'
import { errorMessage } from '../../lib/errorMessage'
import { formatRelative } from '../../lib/format/date'
import { countIssues } from '../../lib/issueChanges'
import {
  explainForgotten, finishedChanges, forgottenIssues, STARTED_DAYS, WAITING_DAYS, type FinishedChange, type ForgottenIssue,
} from '../../lib/openspec/cleanup'
import { explainItem } from '../../lib/openspec/validation'
import { openProjectPrompt } from '../../stores/changePrompt'
import { useStillNeeded } from '../../stores/stillNeeded'
import { HelpLink } from '../help/HelpLink'
import { Button } from '../ui/Button'
import { Skeleton } from '../ui/Skeleton'
import { StatusPill } from '../ui/StatusPill'
import { ArchivedChanges } from './ArchivedChanges'
import { ArchiveSeveralDialog } from './ArchiveSeveralDialog'
import { Chip, IssueNotice, Notice, Section } from './parts'

interface CleanUpProps { project: string; onNavigate: (state: OpenSpecState) => void }

/** Finished changes to archive, and open issues that look forgotten. Nothing happens here without a question. */
export function CleanUp({ project, onNavigate }: CleanUpProps) {
  const hasBeads = useHasBeads()
  const { allTasks, hasData, error: issuesError } = useTasks()
  const { data, error, refetch } = useQuery({
    queryKey: ['openspec-change-summaries', project], queryFn: () => listChangeSummaries(project), staleTime: 30_000, retry: false,
  })
  const changes = data?.changes
  const { finished, nearly } = useMemo(() => finishedChanges(changes ?? [], allTasks), [changes, allTasks])
  const infos = useMemo(() => changes?.map(change => change.info) ?? [], [changes])
  const forgotten = useMemo(
    () => forgottenIssues(allTasks, changes?.map(change => change.info) ?? null, Date.now()), [allTasks, changes])

  return (
    <div data-tour="openspec-clean-up" className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-5 text-sm @sm:px-6">
        {error ? (
          <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void refetch()}>Try again</Button>}>Could not read the changes. {errorMessage(error)}</Notice>
        ) : !changes ? <Skeleton className="h-24 w-full rounded-lg" /> : (
          <>
            <Finished project={project} changes={finished} onNavigate={onNavigate} />
            {nearly.length > 0 && (
              <Section title={`Nearly finished changes (${nearly.length})`}>
                <Rows>
                  {nearly.map(({ info, missing }) => (
                    <li key={info.name} className="px-3 py-2">
                      <ChangeLink name={info.name} onNavigate={onNavigate} />
                      <p className="text-(--color-fg-muted)">{missing}</p>
                    </li>
                  ))}
                </Rows>
              </Section>
            )}
          </>
        )}
        {changes && <ArchivedChanges project={project} changes={infos} onNavigate={onNavigate} />}
        {hasBeads && (issuesError && !hasData
          ? <Notice tone="danger" role="alert">Could not read the issues. {errorMessage(issuesError)}</Notice>
          : hasData ? <Forgotten project={project} issues={forgotten} /> : <Skeleton className="h-24 w-full rounded-lg" />)}
      </div>
    </div>
  )
}

const Rows = ({ children }: { children: ReactNode }) =>
  <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">{children}</ul>

const ChangeLink = ({ name, onNavigate }: { name: string; onNavigate: CleanUpProps['onNavigate'] }) => (
  <Button variant="link" size="xs" className="h-6 max-w-full justify-start truncate px-0 font-mono" onClick={() => onNavigate({ change: name, section: 'overview' })}>{name}</Button>
)

/** A new set with the ids switched on or off. */
function toggled(set: ReadonlySet<string>, ids: readonly string[], on: boolean): ReadonlySet<string> {
  const next = new Set(set)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

// ── Finished changes ─────────────────────────────────────────────────────────

function Finished({ project, changes, onNavigate }: { project: string; changes: readonly FinishedChange[]; onNavigate: CleanUpProps['onNavigate'] }) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [archiving, setArchiving] = useState<readonly FinishedChange[] | null>(null)
  const names = changes.map(change => change.info.name)
  const checks = useQuery({
    // Follows the list: a change that was finished or archived since makes a new check.
    queryKey: ['clean-up-checks', project, names],
    queryFn: () => unwrap(commands.validateSpecs(project, { kind: 'all', strict: false })),
    enabled: changes.length > 0, staleTime: 60_000, retry: false, refetchOnWindowFocus: false,
    placeholderData: previous => previous,
  })
  const items = new Map(checks.data?.items.filter(item => item.kind === 'change').map(item => [item.id, item]))
  const possible = changes.filter(({ info }) => items.get(info.name)?.valid !== false)
  const chosen = possible.filter(({ info }) => ticked.has(info.name))

  return (
    <Section
      title={`Finished changes (${changes.length})`}
      aside={<span className="flex items-center gap-1">
        {changes.length > 0 && <Button variant="ghost" size="xs" loading={checks.isFetching} onClick={() => void checks.refetch()}>Check again</Button>}
        <HelpLink topic="openspec.archive" />
      </span>}
    >
      {changes.length === 0 ? (
        <p className="text-(--color-fg-muted)">No change is ready to archive. A change is listed here when all its tasks are ticked and all its issues are closed.</p>
      ) : (
        <>
          <p className="mb-3 max-w-[70ch] leading-6 text-(--color-fg-muted)">
            All tasks are ticked and no issue is open. Archiving moves the requirements of a change into the main specs and its folder into the archive.
          </p>
          {checks.error && <Notice tone="warning" role="alert" className="mb-3">Could not run the checks. {errorMessage(checks.error)}</Notice>}
          <div className="mb-2 flex min-h-8 flex-wrap items-center gap-3 px-3">
            <SelectAll what="changes" ids={possible.map(({ info }) => info.name)} ticked={ticked} onChange={setTicked} />
            <Button size="sm" variant="primary" disabled={chosen.length === 0} onClick={() => setArchiving(chosen)}>
              {chosen.length === 0 ? 'Archive…' : `Archive ${chosen.length} ${chosen.length === 1 ? 'change' : 'changes'}…`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => openProjectPrompt(project, 'bulk-archive', (chosen.length > 0 ? chosen : possible).map(({ info }) => info.name))}>Prompt for an agent…</Button>
          </div>
          <Rows>
            {changes.map(change => (
              <FinishedRow
                key={change.info.name} project={project} change={change} item={items.get(change.info.name)}
                checked={checks.data !== undefined} ticked={ticked.has(change.info.name)}
                onTick={on => setTicked(toggled(ticked, [change.info.name], on))} onNavigate={onNavigate}
              />
            ))}
          </Rows>
        </>
      )}
      {archiving && <ArchiveSeveralDialog project={project} changes={archiving} onClose={() => { setArchiving(null); setTicked(new Set()) }} onOpen={change => onNavigate({ change, section: 'overview' })} />}
    </Section>
  )
}

interface FinishedRowProps {
  project: string
  change: FinishedChange
  /** What the checks found, if anything. */
  item: ValidationItem | undefined
  checked: boolean
  ticked: boolean
  onTick: (on: boolean) => void
  onNavigate: CleanUpProps['onNavigate']
}

function FinishedRow({ project, change: { info, tasks, issues, openEpic }, item, checked, ticked, onTick, onNavigate }: FinishedRowProps) {
  const { apply } = useIssueChanges()
  const found = item ? explainItem(item) : []
  const isInvalid = item?.valid === false
  const changed = info.last_modified ? formatRelative(Number(info.last_modified) * 1000) : ''
  return (
    <li className="flex items-start gap-3 px-3 py-2">
      <input
        type="checkbox" aria-label={`Select ${info.name}`} checked={ticked && !isInvalid} disabled={isInvalid}
        onChange={event => onTick(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3">
          <ChangeLink name={info.name} onNavigate={onNavigate} />
          {checked && <Chip tone={isInvalid ? 'danger' : 'success'}>{isInvalid ? 'Check failed' : 'Check passed'}</Chip>}
        </div>
        <p className="text-xs text-(--color-fg-muted)">
          {[`${tasks} ${tasks === 1 ? 'task' : 'tasks'} done`, issues > 0 ? `${countIssues(issues)} closed` : 'no issues in Beads', changed && `last change ${changed}`].filter(Boolean).join(' · ')}
        </p>
        {isInvalid && <p className="text-xs text-(--color-fg-muted)">OpenSpec does not archive a change with errors.</p>}
        {found.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs text-(--color-fg)">{found.length} {found.length === 1 ? 'message' : 'messages'} from the check</summary>
            <div className="mt-1.5 space-y-1.5">{found.map((issue, i) => <IssueNotice key={i} issue={issue} />)}</div>
          </details>
        )}
        {openEpic && (
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-(--color-fg-muted)">
            The epic {openEpic.id} is still open.
            <Button size="xs" onClick={() => void apply(project, [openEpic], statusChange('closed'))}>Close {openEpic.id}</Button>
          </p>
        )}
      </div>
    </li>
  )
}

function SelectAll({ what, ids, ticked, onChange }: { what: string; ids: readonly string[]; ticked: ReadonlySet<string>; onChange: (ticked: ReadonlySet<string>) => void }) {
  const count = ids.filter(id => ticked.has(id)).length
  const isAll = ids.length > 0 && count === ids.length
  return (
    <input
      type="checkbox" aria-label={`Select all ${what}`} checked={isAll} disabled={ids.length === 0}
      ref={box => { if (box) box.indeterminate = count > 0 && !isAll }}
      onChange={event => onChange(toggled(ticked, ids, event.target.checked))} className="h-4 w-4 accent-(--color-accent)"
    />
  )
}

// ── Issues that look forgotten ───────────────────────────────────────────────

/** Rows at first. A long list is worked off from the top. */
const FEW = 50

function Forgotten({ project, issues }: { project: string; issues: readonly ForgottenIssue[] }) {
  const { review } = useIssueChanges()
  const kept = useStillNeeded(state => state.projects[project])
  const { keep, askAgain } = useStillNeeded.getState()
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [showsAll, setShowsAll] = useState(false)
  const isKept = ({ issue, stamp }: ForgottenIssue) => kept?.[issue.id] === stamp
  const asked = issues.filter(entry => !isKept(entry))
  const needed = issues.filter(isKept)
  const shown = showsAll ? asked : asked.slice(0, FEW)
  const chosen = shown.filter(({ issue }) => ticked.has(issue.id))

  return (
    <Section title={`Issues that look forgotten (${asked.length})`} aside={<HelpLink topic="openspec.forgotten" />}>
      <p className="mb-3 max-w-[70ch] leading-6 text-(--color-fg-muted)">
        {asked.length === 0
          ? `No open issue looks forgotten. Listed are issues of archived or missing changes, started work without a change for ${STARTED_DAYS} days, and issues without an assignee and without a change for ${WAITING_DAYS} days.`
          : 'Decide for each issue whether it is still needed. BeadSpec+ closes none of them on its own.'}
      </p>
      {asked.length > 0 && (
        <>
          <div className="mb-2 flex min-h-8 flex-wrap items-center gap-3 px-3">
            <SelectAll what="issues" ids={shown.map(({ issue }) => issue.id)} ticked={ticked} onChange={setTicked} />
            <Button size="sm" disabled={chosen.length === 0} onClick={() => review(project, chosen.map(({ issue }) => issue), statusChange('closed'))}>
              {chosen.length === 0 ? 'Close…' : `Close ${countIssues(chosen.length)}…`}
            </Button>
            <Button size="sm" variant="ghost" disabled={chosen.length === 0} onClick={() => { keep(project, chosen); setTicked(new Set()) }}>Still needed</Button>
          </div>
          <Rows>
            {shown.map(entry => (
              <IssueRow key={entry.issue.id} entry={entry} checkbox={(
                <input
                  type="checkbox" aria-label={`Select ${entry.issue.id}`} checked={ticked.has(entry.issue.id)}
                  onChange={event => setTicked(toggled(ticked, [entry.issue.id], event.target.checked))} className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)"
                />
              )} />
            ))}
          </Rows>
          {shown.length < asked.length && <Button variant="ghost" size="xs" className="mt-1" onClick={() => setShowsAll(true)}>Show all {asked.length}</Button>}
        </>
      )}
      {needed.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-(--color-fg)">Still needed ({needed.length})</summary>
          <div className="mt-2">
            <Rows>
              {needed.map(entry => (
                <IssueRow key={entry.issue.id} entry={entry} action={<Button size="xs" variant="ghost" aria-label={`Ask about ${entry.issue.id} again`} onClick={() => askAgain(project, entry.issue.id)}>Ask again</Button>} />
              ))}
            </Rows>
          </div>
        </details>
      )}
    </Section>
  )
}

function IssueRow({ entry: { issue, reason }, checkbox, action }: { entry: ForgottenIssue; checkbox?: ReactNode; action?: ReactNode }) {
  const { openTask } = useOpenTask()
  return (
    <li className="flex items-start gap-3 px-3 py-2">
      {checkbox}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <Button variant="link" size="xs" className="h-6 px-0 font-mono" onClick={() => openTask(issue.id)}>{issue.id}</Button>
          <span className="min-w-0 break-words text-(--color-fg)">{issue.title}</span>
          <StatusPill status={issue.status} />
        </div>
        <p className="text-xs text-(--color-fg-muted)">{explainForgotten(reason)}</p>
      </div>
      {action}
    </li>
  )
}
