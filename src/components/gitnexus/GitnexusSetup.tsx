import { useEffect, useState, type ReactNode } from 'react'
import type { GitnexusError, GitnexusState, GitnexusStatus } from '../../bindings'
import { useToolsReport } from '../../hooks/useTools'
import { HelpLink } from '../help/HelpLink'
import { openSettingsPage } from '../settings/SettingsDialog'
import { ToolManager } from '../tools/ToolManager'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { asGitnexusError } from './errors'
import { hasReadableIndex, useGitnexusAnalyze, useGitnexusStatus } from './useGitnexus'

/** Shows its children once the project has an index that can be read. */
export function GitnexusGate({ project, children }: {
  project: string
  /** `justIndexed` when the first index was made while the reader watched. */
  children: (status: GitnexusStatus, justIndexed: boolean) => ReactNode
}) {
  const status = useGitnexusStatus(project)
  const [setUpHere, setSetUpHere] = useState<string | null>(null)
  if (status.data?.state === 'not_indexed' && setUpHere !== project) setSetUpHere(project)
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
  return <>{children(status.data, setUpHere === project)}</>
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
    case 'unsupported':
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

function GitnexusSetup({ project, state }: { project: string; state: GitnexusState | 'unsupported' }) {
  switch (state) {
    case 'remote':
      return (
        <EmptyState
          icon={<Icon name="ServerOff" size="lg" />}
          title="Not available for SSH projects"
          description="GitNexus reads an index on this computer. Open a local checkout to see code flows and impact."
          action={<HelpLink topic="gitnexus.remote" text="More about WSL and SSH projects" />}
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
      return <SetupCard project={project} installed={state !== 'not_installed'} unsupported={state === 'unsupported'} />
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

function SetupCard({ project, installed, unsupported }: { project: string; installed: boolean; unsupported: boolean }) {
  const status = useGitnexusStatus(project)
  const tools = useToolsReport(project)
  const tool = tools.data?.tools.find(({ id }) => id === 'gitnexus')
  const tooOld = unsupported || tool?.status === 'outdated_unsupported' || status.data?.analyze_error?.kind === 'unsupported'
  const ready = installed && !tooOld
  const analyzing = !!status.data?.analyzing

  return (
    <div className="flex justify-center p-5" data-tour="gitnexus-setup">
      <Card className="w-full max-w-2xl space-y-5 p-6 text-sm">
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <h3 className="text-base font-semibold text-(--color-fg)">See how your code fits together</h3>
            <HelpLink topic="gitnexus.what" />
          </div>
          <p className="text-(--color-fg-muted)">
            GitNexus is a separate program that maps which functions call which. With it, BeadSpec
            shows how your code runs step by step, and what a change can affect.
          </p>
          <p className="text-(--color-fg-muted)">
            <strong className="font-semibold text-(--color-fg)">Free for noncommercial use only.</strong> Commercial use needs a licence from its authors.{' '}
            <HelpLink topic="gitnexus.licence" text="May I use it at work?" />
          </p>
        </div>

        <ol className="space-y-5">
          <SetupStep number={1} title="Install GitNexus" done={ready}>
            {ready ? tool?.installed_version && <p>Version {tool.installed_version}</p> : (
              <>
                {tooOld && <p>BeadSpec needs GitNexus 1.6.5 or newer. Older versions lack the option that leaves your own files unchanged.</p>}
                <ToolManager targetPath={project} only="gitnexus" />
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    loading={status.isFetching || tools.isFetching}
                    onClick={() => { void status.refetch(); void tools.refetch() }}
                  >
                    Look again
                  </Button>
                  <Button variant="link" className="text-xs" onClick={() => openSettingsPage('paths', 'gitnexus')}>Set its path in Settings</Button>
                </div>
              </>
            )}
          </SetupStep>
          <SetupStep number={2} title="Index this project" done={false}>
            <p>
              GitNexus reads your source code and saves the map in a <code className="font-mono text-xs">.gitnexus</code> folder
              that git ignores. Your files are not changed.
              {status.data?.worktree && ' This is a git worktree, so it needs its own index.'}
            </p>
            <p>{sizeText(status.data?.files ?? null)}</p>
            <AnalyzeButton project={project} label="Index this project" analyzing={analyzing} disabled={!ready} />
            {analyzing && <AnalyzeTime key={status.dataUpdatedAt} seconds={status.data?.analyzing_seconds ?? 0} />}
            <AnalyzeFailure error={status.data?.analyze_error} />
          </SetupStep>
        </ol>
      </Card>
    </div>
  )
}

/** Measured with GitNexus 1.6.12: 12 files and 601 files. Say nothing about sizes we did not try. */
function sizeText(files: number | null): string {
  const project = files === null ? '' : `This project has ${files.toLocaleString('en')} ${files === 1 ? 'file' : 'files'}. `
  const measured = 'In our tests, 600 files took up to 30 seconds, 61 MB of disk space and 1.8 GB of memory.'
  return project + measured + (files !== null && files > 1_000 ? ' Yours is larger, so expect more of each.' : '')
}

/** GitNexus does not say how far it is, so show what we do know. */
function AnalyzeTime({ seconds }: { seconds: number }) {
  const [shown, setShown] = useState(seconds)
  useEffect(() => {
    const timer = setInterval(() => setShown(value => value + 1), 1_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className="text-xs">
      Running for <span className="tabular-nums">{Math.floor(shown / 60)}:{String(shown % 60).padStart(2, '0')}</span>. You can keep
      working. A message appears when the map is ready.
    </p>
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

const ADVICE: Partial<Record<GitnexusError['kind'], string>> = {
  out_of_memory: 'Close other programs and try again. In a large project, list folders that do not matter, such as generated code, in a file .gitnexusignore.',
  timeout: 'BeadSpec stops it after 30 minutes. List folders that do not matter, such as generated code, in a file .gitnexusignore and try again.',
}

export function AnalyzeFailure({ error }: { error: GitnexusError | null | undefined }) {
  if (!error) return null
  return (
    <div className="space-y-1 text-xs">
      <p role="alert" className="text-(--color-danger)">Indexing failed: {error.message} {ADVICE[error.kind]}</p>
      <HelpLink topic="gitnexus.failed" text="What to do when indexing fails" />
    </div>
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
