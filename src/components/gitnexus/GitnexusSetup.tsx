import type { ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { GitnexusError, GitnexusState, GitnexusStatus } from '../../bindings'
import { openSettingsDialog } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { useToast } from '../ui/useToast'
import { asGitnexusError } from './errors'
import { hasReadableIndex, useGitnexusAnalyze, useGitnexusStatus } from './useGitnexus'

const INSTALL_COMMAND = 'npm install -g gitnexus'
const GITNEXUS_URL = 'https://github.com/abhigyanpatwari/GitNexus'

/** Shows its children once the project has an index that can be read. */
export function GitnexusGate({ project, children }: {
  project: string
  children: (status: GitnexusStatus) => ReactNode
}) {
  const status = useGitnexusStatus(project)
  if (status.isPending) {
    return (
      <div aria-label="Checking the code index" role="status">
        <TaskRowSkeleton />
        <TaskRowSkeleton />
      </div>
    )
  }
  if (!status.data) {
    return <GitnexusProblem project={project} error={status.error} retry={() => void status.refetch()} />
  }
  if (!hasReadableIndex(status.data)) {
    return <GitnexusSetup project={project} state={status.data.state} />
  }
  return <>{children(status.data)}</>
}

/** The right way out for each way a GitNexus call can fail. */
export function GitnexusProblem({ project, error, retry }: {
  project: string
  error: unknown
  retry?: () => void
}) {
  const problem = asGitnexusError(error)
  switch (problem.kind) {
    case 'not_installed':
    case 'not_a_repository':
    case 'not_indexed':
    case 'unreadable':
    case 'remote':
      return <GitnexusSetup project={project} state={problem.kind} />
    case 'not_found':
      return (
        <EmptyState
          icon={<Icon name="SearchX" size="lg" />}
          title="Not in the index"
          description={problem.message}
        />
      )
    case 'timeout':
      return <ErrorState title="GitNexus took too long" description={problem.message} retry={retry} />
    default:
      return <ErrorState title="GitNexus reported an error" description={problem.message} retry={retry} />
  }
}

function GitnexusSetup({ project, state }: { project: string; state: GitnexusState }) {
  switch (state) {
    case 'remote':
      return (
        <EmptyState
          icon={<Icon name="ServerOff" size="lg" />}
          title="Not available for SSH projects"
          description="GitNexus reads an index on this computer. Open a local checkout to see code flows and impact."
        />
      )
    case 'not_a_repository':
      return (
        <EmptyState
          icon={<Icon name="FolderGit2" size="lg" />}
          title="GitNexus needs a git repository"
          description="This project folder is not inside one."
        />
      )
    case 'unreadable':
      return <RebuildCard project={project} />
    default:
      return <SetupCard project={project} installed={state !== 'not_installed'} />
  }
}

function RebuildCard({ project }: { project: string }) {
  const status = useGitnexusStatus(project).data
  return (
    <EmptyState
      icon={<Icon name="DatabaseZap" size="lg" />}
      title="The code index cannot be read"
      description="This happens when GitNexus stops while writing. Rebuild the index to repair it. Your files are not changed."
      action={
        <div className="space-y-2">
          <AnalyzeButton project={project} rebuild label="Rebuild index" analyzing={!!status?.analyzing} />
          <AnalyzeFailure error={status?.analyze_error} />
        </div>
      }
    />
  )
}

function SetupCard({ project, installed }: { project: string; installed: boolean }) {
  const { toast } = useToast()
  const status = useGitnexusStatus(project)
  const analyzing = !!status.data?.analyzing

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(INSTALL_COMMAND)
      toast('Command copied')
    } catch {
      toast('Could not copy the command')
    }
  }

  return (
    <div className="flex justify-center p-6">
      <Card className="w-full max-w-xl space-y-5 p-6 text-sm">
        <div className="space-y-2">
          <h3 className="text-base font-semibold text-(--color-fg)">See how your code fits together</h3>
          <p className="text-(--color-fg-muted)">
            GitNexus is a separate command-line tool that maps which functions call which. With it, BeadSpec
            shows how your code runs step by step, and what a change can affect.
          </p>
          <p className="flex gap-2 rounded-md border border-(--color-warning)/40 bg-(--color-warning)/10 px-3 py-2 text-xs text-(--color-fg)">
            <Icon name="Scale" size="sm" className="mt-0.5 shrink-0" />
            <span>
              Free for noncommercial use only (PolyForm Noncommercial license). Commercial use needs a license
              from its authors.{' '}
              <Button
                variant="link"
                size="xs"
                className="inline h-auto p-0"
                onClick={() => { openUrl(GITNEXUS_URL).catch(() => toast('Could not open the browser')) }}
              >
                About GitNexus
              </Button>
            </span>
          </p>
        </div>

        <ol className="space-y-5">
          <SetupStep number={1} title="Install GitNexus" done={installed}>
            {!installed && (
              <>
                <p>Uses about 1.9 GB of disk space and needs Node.js 22.18 or 24.11 and newer. Run this in a terminal:</p>
                <div className="flex items-center gap-2 rounded-md border border-(--color-border) bg-(--color-bg) py-1 pl-3 pr-1">
                  <code className="min-w-0 flex-1 select-all truncate font-mono text-xs text-(--color-fg)">{INSTALL_COMMAND}</code>
                  <Button variant="ghost" size="xs" onClick={copyCommand} leadingIcon={<Icon name="Copy" size="sm" />}>
                    Copy
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" size="sm" loading={status.isFetching} onClick={() => void status.refetch()}>
                    Check again
                  </Button>
                  <Button variant="link" size="xs" onClick={openSettingsDialog}>Set its path in Settings</Button>
                </div>
              </>
            )}
          </SetupStep>
          <SetupStep number={2} title="Index this project" done={false}>
            <p>
              {status.data?.worktree && 'This is a git worktree, so it needs its own index. '}
              Saves the map in a <code className="font-mono text-xs">.gitnexus</code> folder that git ignores. Your
              files are not changed. Large projects can take a few minutes.
            </p>
            <AnalyzeButton
              project={project}
              label="Index this project"
              analyzing={analyzing}
              disabled={!installed}
            />
            <AnalyzeFailure error={status.data?.analyze_error} />
          </SetupStep>
        </ol>
      </Card>
    </div>
  )
}

function SetupStep({ number, title, done, children }: {
  number: number
  title: string
  done: boolean
  children?: ReactNode
}) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-(--color-border-strong) text-xs text-(--color-fg-muted)"
      >
        {done ? <Icon name="Check" size="sm" className="text-(--color-success)" /> : number}
      </span>
      <div className="min-w-0 flex-1 space-y-2 text-(--color-fg-muted)">
        <h4 className="font-medium leading-6 text-(--color-fg)">
          {title}
          {done && <span className="ml-2 text-xs font-normal text-(--color-fg-subtle)">Done</span>}
        </h4>
        {children}
      </div>
    </li>
  )
}

export function AnalyzeButton({ project, label, analyzing, rebuild = false, disabled = false }: {
  project: string
  label: string
  analyzing: boolean
  rebuild?: boolean
  disabled?: boolean
}) {
  const analyze = useGitnexusAnalyze(project)
  const busy = analyzing || analyze.isPending
  return (
    <Button variant="primary" size="sm" loading={busy} disabled={disabled} onClick={() => analyze.mutate({ rebuild })}>
      {busy ? 'Indexing…' : label}
    </Button>
  )
}

export function AnalyzeFailure({ error }: { error: GitnexusError | null | undefined }) {
  if (!error) return null
  return (
    <p role="alert" className="text-xs text-(--color-danger)">
      Indexing failed: {error.message}
    </p>
  )
}

export function describeStaleness(status: GitnexusStatus): string {
  const behind = status.commits_behind
  if (!behind) return 'The index was built from another commit.'
  return `The index is ${behind} ${behind === 1 ? 'commit' : 'commits'} behind.`
}

export function StaleIndexBanner({ project, status }: { project: string; status: GitnexusStatus }) {
  if (status.state !== 'stale') return null
  return (
    <div className="flex items-center justify-between gap-3 border-b border-(--color-warning)/40 bg-(--color-warning)/10 px-4 py-2 text-xs text-(--color-fg)">
      <div>
        {describeStaleness(status)} Results may miss recent changes.
        <AnalyzeFailure error={status.analyze_error} />
      </div>
      <AnalyzeButton project={project} label="Update index" analyzing={status.analyzing} />
    </div>
  )
}
