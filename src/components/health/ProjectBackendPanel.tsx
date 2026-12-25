import { useProjectBackendStatus } from '../../hooks/useProjectBackendStatus'
import { errorMessage } from '../../lib/errorMessage'
import { ErrorState } from '../ui/ErrorState'
import { ProjectBackendStatusView } from './ProjectBackendStatusView'

export function ProjectBackendPanel({ project }: { project: string }) {
  const { status, enable } = useProjectBackendStatus(project)
  return (
    <section aria-label="Beads connection">
      <h3 className="mb-2 text-sm font-medium text-(--color-fg)">Beads connection</h3>
      <div className="rounded-lg border border-transparent bg-(--color-surface) px-4 py-3.5 shadow-(--shadow-panel)">
        {status.data
          ? <ProjectBackendStatusView backend={status.data} enabling={enable.isPending} onEnable={() => enable.mutate()} />
          : status.isPending
            ? <p className="text-sm text-(--color-fg-muted)">Checking the connection…</p>
            : <ErrorState title="Could not check the connection" details={errorMessage(status.error, 'Unknown error')} retry={() => void status.refetch()} />}
        {enable.error && (
          <p role="alert" className="mt-2 text-sm text-(--color-danger-fg)">Live updates could not be turned on. {errorMessage(enable.error, 'Unknown error')}</p>
        )}
      </div>
    </section>
  )
}
