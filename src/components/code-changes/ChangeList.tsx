import { useId, type ReactNode } from 'react'
import type { LinkedCommit, LinkReason, PullRequest, PullRequestState, TraceSubject } from '../../bindings'
import { useHasBeads } from '../../hooks/useProject'
import { formatAbsolute } from '../../lib/format/date'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon, type IconName } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { ExternalLink, LineCounts, Note, Problem } from './parts'
import { reasonText, shortHash } from './reasons'
import { visibleText } from '../../lib/visibleText'
import { asTraceError, isWithoutGit, useLinkedCommits, useLinkedPullRequests } from './useTrace'

const PULL_STATES: Record<PullRequestState, { label: string; icon: IconName }> = {
  open: { label: 'Open', icon: 'GitPullRequest' },
  draft: { label: 'Draft', icon: 'GitPullRequestDraft' },
  merged: { label: 'Merged', icon: 'GitMerge' },
  closed: { label: 'Closed without merging', icon: 'GitPullRequestClosed' },
}

interface ChangeListProps {
  project: string
  subject: TraceSubject
  onOpenCommit: (commit: LinkedCommit) => void
  onOpenPull: (pull: PullRequest) => void
}

/** The pull requests and commits that belong to an issue or an OpenSpec change. */
export function ChangeList({ project, subject, onOpenCommit, onOpenPull }: ChangeListProps) {
  const hasBeads = useHasBeads()
  const commits = useLinkedCommits(project, subject)
  const first = commits.data?.pages[0]
  const commitError = commits.error && !first ? asTraceError(commits.error) : null
  const withoutGit = commitError !== null && isWithoutGit(commitError)
  const hashes = first ? first.commits.map(commit => commit.hash) : commitError && !withoutGit ? [] : null
  const pulls = useLinkedPullRequests(project, subject, hashes)

  if (withoutGit) return <div className="px-(--gutter) py-2"><Problem error={commitError} retry={() => void commits.refetch()} /></div>

  const list = commits.data?.pages.flatMap(page => page.commits) ?? []
  const total = first?.total ?? 0
  const other = first?.other_pull_request

  return (
    <div className="flex flex-col gap-5 px-(--gutter) py-4">
      <Section title="Pull requests" aside={pulls.data?.repository}>
        {pulls.data ? (
          <>
            {pulls.data.pull_requests.length === 0 && (
              <Note>No linked pull requests in {pulls.data.repository}.</Note>
            )}
            <ul>
              {pulls.data.pull_requests.map(pull => (
                <Row
                  key={pull.number} id={`pull-${pull.number}`} icon={PULL_STATES[pull.state].icon} title={visibleText(pull.title)} item="pull" reasons={pull.reasons}
                  onOpen={() => onOpenPull(pull)}
                  action={<ExternalLink url={pull.url} label={`Open #${pull.number} on GitHub`} />}
                >
                  <span className="font-mono">#{pull.number}</span>
                  <span>{PULL_STATES[pull.state].label}</span>
                  {pull.author && <span>{pull.author}</span>}
                  <span>{formatAbsolute(pull.merged_at ?? pull.created_at)}</span>
                  <LineCounts additions={pull.additions} deletions={pull.deletions} />
                </Row>
              ))}
            </ul>
            {pulls.data.capped && <Note>GitHub has more results than are shown here.</Note>}
            {pulls.data.fork_of && (
              <Note>{pulls.data.repository} is a fork of {pulls.data.fork_of}. Pull requests of {pulls.data.fork_of} are not shown.</Note>
            )}
          </>
        ) : pulls.error ? (
          <Problem error={asTraceError(pulls.error)} retry={() => void pulls.refetch()} />
        ) : (
          <Loading label="Loading pull requests" rows={1} />
        )}
        {other && (
          <Note action={<ExternalLink url={other} label={`Open ${other}`} />}>
            The external reference is a pull request in another repository: <span className="font-mono text-xs">{other}</span>
          </Note>
        )}
      </Section>

      <Section title="Commits" aside={total > list.length ? `${list.length} of ${total.toLocaleString()}` : total > 0 ? String(total) : undefined}>
        {commitError ? (
          <Problem error={commitError} retry={() => void commits.refetch()} />
        ) : !first ? (
          <Loading label="Loading commits" rows={3} />
        ) : (
          <>
            {first.beads_error && hasBeads && (
              <Note>
                Labels and the external reference could not be read, so links that need them are missing.
                <span className="block text-xs text-(--color-fg-subtle)">{first.beads_error}</span>
              </Note>
            )}
            {list.length === 0 && <div className="-mx-(--gutter)"><EmptyState title="No linked commits" description={howToLink(subject)} /></div>}
            <ul>
              {list.map(commit => (
                <Row
                  key={commit.hash} id={`commit-${commit.hash}`} icon={commit.is_merge ? 'GitMerge' : 'GitCommitHorizontal'} title={visibleText(commit.subject)} item="commit"
                  reasons={commit.reasons} onOpen={() => onOpenCommit(commit)}
                >
                  <span className="font-mono">{shortHash(commit.hash)}</span>
                  {commit.is_merge && <span>Merge</span>}
                  <span>{visibleText(commit.author)}</span>
                  <span>{formatAbsolute(commit.date)}</span>
                </Row>
              ))}
            </ul>
            {commits.hasNextPage && (
              <Button size="sm" className="mt-2" loading={commits.isFetchingNextPage} onClick={() => void commits.fetchNextPage()}>
                Show {Math.min(30, total - list.length)} more
              </Button>
            )}
            {commits.isFetchNextPageError && <Problem error={asTraceError(commits.error)} retry={() => void commits.fetchNextPage()} />}
            {first.capped && <Note>Only the newest matches were read. Older commits can be missing.</Note>}
          </>
        )}
      </Section>
    </div>
  )
}

function howToLink(subject: TraceSubject): string {
  return subject.kind === 'issue'
    ? `Commits show up here when their message names ${subject.id}, or when the issue has a branch label or an external reference.`
    : `Commits show up here when they change openspec/changes/${subject.slug}, or when their message names openspec:${subject.slug} or an issue of this change.`
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-(--color-border) pb-1.5">
        <h3 className="text-sm font-semibold text-(--color-fg)">{title}</h3>
        {aside && <span className="min-w-0 text-xs tabular-nums text-(--color-fg-subtle) [overflow-wrap:anywhere]">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

function Row({ id, icon, title, item, reasons, onOpen, action, children }: {
  id: string
  icon: IconName
  title: string
  item: 'commit' | 'pull'
  reasons: LinkReason[]
  onOpen: () => void
  action?: ReactNode
  children: ReactNode
}) {
  const describedBy = useId()
  return (
    <li className="flex items-start gap-1 border-b border-(--color-border) py-1">
      <div className="relative flex min-w-0 flex-1 items-start gap-2 rounded-md px-1.5 py-1.5 transition-colors duration-(--dur-1) hover:bg-(--color-surface-hi)">
        <Icon name={icon} size="sm" className="mt-0.5 shrink-0 text-(--color-fg-subtle)" />
        <div className="min-w-0 flex-1">
          {/* The button reaches over the whole row, so its name is only the title. */}
          <Button
            variant="ghost" data-change={id} aria-describedby={describedBy} onClick={onOpen}
            className="h-auto w-full justify-start border-0 p-0 text-left text-sm font-normal whitespace-normal text-(--color-fg) [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-md hover:bg-transparent active:bg-transparent focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--color-accent-text)"
          >
            {title}
          </Button>
          <div id={describedBy} className="text-xs text-(--color-fg-subtle)">
            <span className="flex flex-wrap gap-x-2.5">{children}</span>
            {reasons.map(reason => {
              const text = reasonText(reason, item)
              return <span key={text} className="block text-(--color-fg-muted) [overflow-wrap:anywhere]">{text}</span>
            })}
          </div>
        </div>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </li>
  )
}

function Loading({ label, rows }: { label: string; rows: number }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-1.5 border-b border-(--color-border) px-1.5 py-2.5">
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-3 w-2/5" />
        </div>
      ))}
    </div>
  )
}
