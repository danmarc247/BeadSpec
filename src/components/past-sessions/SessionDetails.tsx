import { useMemo, useState } from 'react'
import type { LinkedCommit, SessionHit, SessionMessage } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useCommitsAmong, useSessionMessages } from '../../hooks/useSessionSearch'
import { useTasks } from '../../hooks/useTasks'
import { cn } from '../../lib/cn'
import { formatAbsolute } from '../../lib/format/date'
import { agentName } from '../../lib/sessions/cass'
import { hashesIn, issuesNamedIn } from '../../lib/sessions/references'
import { visibleText } from '../../lib/visibleText'
import { useGitViews } from '../../stores/moduleSettings'
import { shortHash } from '../code-changes/reasons'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { Status } from '../ui/Status'
import { useToast } from '../../stores/toasts'

const LONG = 1_200
const ROLES: Record<string, string> = { user: 'Person', human: 'Person', assistant: 'Agent', agent: 'Agent', tool: 'Tool', system: 'System' }

/** The messages around a result, and the issues and commits that they name. */
export function SessionDetails({ project, hit, onOpenCommit }: { project: string; hit: SessionHit | null; onOpenCommit: (commit: LinkedCommit) => void }) {
  const messages = useSessionMessages(project, hit)
  const { toast } = useToast()
  const frame = 'min-h-0 min-w-0 overflow-y-auto border-t border-(--color-border) @regular:border-t-0 @regular:border-l'
  if (!hit) {
    return (
      <aside aria-label="Session" className={frame}>
        <EmptyState icon={<Icon name="TextSearch" size="lg" />} title="Select a result" description="You see the part of the session around it here, and the issues it names." />
      </aside>
    )
  }
  const shown: SessionMessage[] = messages.data ?? [{ index: hit.message_index, role: null, text: hit.text || hit.snippet, is_hit: true }]
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(`Copied ${what}`)
    } catch {
      toast('Could not copy to the clipboard')
    }
  }

  return (
    <aside aria-label="Session" className={frame} data-tour="sessions-details">
      <div className="space-y-4 p-5">
        <header className="space-y-1">
          <h3 className="text-sm font-semibold text-(--color-fg) [overflow-wrap:anywhere]">{hit.title ? visibleText(hit.title) : 'Session without a title'}</h3>
          <p className="flex flex-wrap gap-x-2 text-xs text-(--color-fg-muted)">
            {hit.agent && <span>{visibleText(agentName(hit.agent))}</span>}
            {hit.created_at !== null && <span>{formatAbsolute(hit.created_at, { includeTime: true })}</span>}
            {hit.is_remote && <span>Copied from another computer</span>}
          </p>
          {hit.workspace && <p className="font-mono text-xs text-(--color-fg-subtle) [overflow-wrap:anywhere]">{visibleText(hit.workspace)}</p>}
        </header>
        <Named project={project} hit={hit} messages={shown} onOpenCommit={onOpenCommit} />
        <section aria-label="Part of the session" className="space-y-2">
          <h4 className="text-xs font-medium text-(--color-fg-muted)">Part of the session</h4>
          {messages.isFetching && !messages.data ? <Skeleton className="h-24 w-full rounded-md" /> : (
            <ol className="space-y-2">{shown.map((message, index) => <Message key={index} message={message} />)}</ol>
          )}
          {!messages.isFetching && !messages.data && (
            <p className="text-xs text-(--color-fg-muted)">Only the message with the match is shown. CASS did not return the ones around it.</p>
          )}
        </section>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" leadingIcon={<Icon name="Copy" size="sm" />} onClick={() => void copy(shown.map(({ text }) => text).join('\n\n'), 'the text')}>Copy text</Button>
          <Button size="sm" leadingIcon={<Icon name="Copy" size="sm" />} onClick={() => void copy(hit.source_path, 'the path')}>Copy path of the session</Button>
        </div>
      </div>
    </aside>
  )
}

function Message({ message: { role, text, is_hit: isHit } }: { message: SessionMessage }) {
  const [all, setAll] = useState(false)
  const isLong = text.length > LONG
  const name = role ? ROLES[role.toLowerCase()] ?? visibleText(role) : null
  return (
    <li aria-current={isHit || undefined} className={cn('rounded-md border bg-(--color-surface) px-3 py-2', isHit ? 'border-(--color-accent-border)' : 'border-transparent')}>
      {(name || isHit) && <p className="mb-0.5 text-xs text-(--color-fg-subtle)">{[name, isHit && 'has the match'].filter(Boolean).join(', ')}</p>}
      <p className="text-sm whitespace-pre-wrap text-(--color-fg) [overflow-wrap:anywhere]">{visibleText(all || !isLong ? text : `${text.slice(0, LONG)}…`)}</p>
      {isLong && !all && <Button variant="link" size="xs" onClick={() => setAll(true)}>Show the whole message</Button>}
    </li>
  )
}

/** The way back to the work. An issue has to exist here, and git has to have the commit. */
function Named({ project, hit, messages, onOpenCommit }: { project: string; hit: SessionHit; messages: SessionMessage[]; onOpenCommit: (commit: LinkedCommit) => void }) {
  const { allTasks } = useTasks()
  const { openTask } = useOpenTask()
  const gitViews = useGitViews()
  const texts = useMemo(() => [hit.title ?? '', hit.text, ...messages.map(({ text }) => text)], [hit, messages])
  const tasks = useMemo(() => new Map(allTasks.map(task => [task.id, task])), [allTasks])
  const issues = useMemo(() => issuesNamedIn(texts, new Set(tasks.keys())).flatMap(id => tasks.get(id) ?? []), [texts, tasks])
  const commits = useCommitsAmong(project, useMemo(() => hashesIn(texts), [texts]), gitViews).data ?? []
  if (issues.length === 0 && commits.length === 0) return null
  const row = 'h-auto w-full justify-start gap-2 px-2 py-1 text-left font-normal whitespace-normal'
  return (
    <section aria-label="Named in this part" className="space-y-1" data-tour="sessions-named">
      <h4 className="text-xs font-medium text-(--color-fg-muted)">Named in this part</h4>
      <ul className="-mx-2">
        {issues.map(({ id, title, status }) => (
          <li key={id}>
            <Button variant="ghost" className={row} onClick={() => openTask(id)}>
              <Status status={status} glyphOnly size="sm" />
              <span className="font-mono text-xs">{id}</span>
              <span className="min-w-0 truncate text-(--color-fg)">{title}</span>
            </Button>
          </li>
        ))}
        {commits.map(commit => (
          <li key={commit.hash}>
            <Button variant="ghost" className={row} onClick={() => onOpenCommit(commit)}>
              <Icon name="GitCommitHorizontal" size="sm" className="shrink-0" />
              <span className="font-mono text-xs">{shortHash(commit.hash)}</span>
              <span className="min-w-0 truncate text-(--color-fg)">{visibleText(commit.subject)}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
