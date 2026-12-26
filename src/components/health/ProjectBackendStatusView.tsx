import type { ProjectBackendStatus } from '../../ipc'
import { Button } from '../ui/Button'
import { RawOutput } from './RawOutput'

const UPDATES: Record<ProjectBackendStatus['live_update_mode'], string> = {
  streaming: 'Changes that others make show up at once.',
  polling: 'Changes that others make show up within a few seconds.',
  disabled: 'Changes that others make show up within about 30 seconds.',
  reconnecting: 'BeadSpec+ is connecting to the live updates of this project. Until then, changes can take a little longer.',
}

export function ProjectBackendStatusView({ backend, enabling, onEnable, refusal }: {
  backend: ProjectBackendStatus; enabling: boolean; onEnable: () => void
  /** Why live updates cannot be turned on here. */
  refusal?: string
}) {
  return (
    <>
      <p className="text-sm text-(--color-fg)">{UPDATES[backend.live_update_mode]}</p>
      {backend.shared_server && (
        <p className="mt-2 text-xs text-pretty text-(--color-fg-muted)">
          The issues are on a shared Beads server. Beads has no live updates for such a project, and does not give out the full history of an issue. Some checks only work on the computer of the server.
        </p>
      )}
      {!backend.journal_enabled && !backend.shared_server && (
        <div className="mt-3 flex flex-col items-start gap-3 @compact:flex-row @compact:items-center @compact:justify-between @compact:gap-6">
          <p className="text-xs text-pretty text-(--color-fg-muted)">
            Live updates are faster. Turning them on changes the project’s journal configuration and connects to Beads again.
          </p>
          <Button variant="secondary" size="sm" className="shrink-0" loading={enabling} disabled={refusal !== undefined} title={refusal} onClick={onEnable}>Turn on live updates</Button>
        </div>
      )}
      <RawOutput>
        {[
          `Reads: ${backend.read_transport.toUpperCase()} · Writes: ${backend.write_transport.toUpperCase()} · Live updates: ${backend.live_update_mode}`,
          backend.reason,
          backend.historical_coverage,
        ].filter(Boolean).join('\n')}
      </RawOutput>
    </>
  )
}
