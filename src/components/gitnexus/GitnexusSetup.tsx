import { useState, type ReactNode } from 'react'
import type { GitnexusState, GitnexusStatus } from '../../bindings'
import type { TabKey } from '../../lib/tabs'
import { onDemand } from '../onDemand'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { AnalyzeButton, AnalyzeFailure, describeStaleness } from './AnalyzeButton'
import { asGitnexusError } from './errors'
import { hasReadableIndex, useGitnexusStatus } from './useGitnexus'

/** Shows its children once the project has an index that can be read. */
export function GitnexusGate({ project, tab = 'view.processes', children }: {
  project: string
  /** The tab this is in. */
  tab?: TabKey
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
    return <GitnexusProblem project={project} tab={tab} error={status.error} retry={() => void status.refetch()} />
  }
  if (!hasReadableIndex(status.data)) {
    return <GitnexusSetup project={project} state={status.data.state} tab={tab} />
  }
  return <>{children(status.data, setUpHere === project)}</>
}

/** The right way out for each way a GitNexus call can fail. */
export function GitnexusProblem({ project, tab = 'view.processes', error, retry }: {
  project: string
  tab?: TabKey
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
      return <GitnexusSetup project={project} state={problem.kind} tab={tab} />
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

/** Not needed once a project has its index, so it is not in the first load. */
const GitnexusSetupPage = onDemand(async () => (await import('./GitnexusSetupPage')).GitnexusSetupPage)

function GitnexusSetup({ project, state, tab }: { project: string; state: GitnexusState | 'unsupported'; tab: TabKey }) {
  return state === 'unreadable' ? <RebuildCard project={project} /> : <GitnexusSetupPage project={project} state={state} tab={tab} />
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

export function StaleIndexBanner({ project, status }: { project: string; status: GitnexusStatus }) {
  if (status.state !== 'stale') return null
  return (
    <div className="flex items-center justify-between gap-3 border-b border-(--color-warning)/40 bg-(--color-warning)/10 px-(--space-page-x) py-2 text-xs text-(--color-fg)">
      <div>
        {describeStaleness(status)} Results may miss recent changes.
        <AnalyzeFailure error={status.analyze_error} />
      </div>
      <AnalyzeButton project={project} label="Update index" analyzing={status.analyzing} />
    </div>
  )
}
