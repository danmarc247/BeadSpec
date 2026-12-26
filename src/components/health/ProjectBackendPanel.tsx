import { useViewOnlyProps } from '../../hooks/useProjectPermission'
import { useProjectBackendStatus } from '../../hooks/useProjectBackendStatus'
import { errorMessage } from '../../lib/errorMessage'
import { HelpLink } from '../help/HelpLink'
import { ErrorState } from '../ui/ErrorState'
import { ProjectBackendStatusView } from './ProjectBackendStatusView'

export function ProjectBackendPanel({ project }: { project: string }) {
  const viewOnly = useViewOnlyProps(project)
  const { status, enable } = useProjectBackendStatus(project)
  return (
    <section aria-label="Beads connection" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-(--color-fg)">Beads connection &amp; Dolt database</h3>
        <HelpLink topic="beads.dolt-sync" text="What is Dolt?" />
      </div>
      <div className="space-y-3 rounded-lg border border-transparent bg-(--color-surface) px-4 py-3 shadow-(--shadow-panel)">
        <p className="text-xs text-(--color-fg-muted)">
          Beads stores issues locally in <strong className="font-medium text-(--color-fg)">Dolt</strong> (a versioned task database, like Git for issues).
          Your edits save locally right away; if you share a Dolt remote with teammates or another computer, use Pull to fetch their updates and Push to share yours.
        </p>
        {status.data
          ? <ProjectBackendStatusView backend={status.data} enabling={enable.isPending} onEnable={() => enable.mutate()} refusal={viewOnly.title} />
          : status.isPending
            ? <p className="text-sm text-(--color-fg-muted)">Checking the connection…</p>
            : <ErrorState title="Could not check the connection" details={errorMessage(status.error, 'Unknown error')} retry={() => void status.refetch()} />}
        {enable.error && (
          <p role="alert" className="text-sm text-(--color-danger-fg)">Live updates could not be turned on. {errorMessage(enable.error, 'Unknown error')}</p>
        )}
      </div>
    </section>
  )
}
