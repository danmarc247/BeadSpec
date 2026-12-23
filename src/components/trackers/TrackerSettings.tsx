import { commands } from '../../ipc'
import { useTracker } from '../../hooks/useTracker'
import { forgetReading } from '../../stores/trackerReadings'
import { useTrackerSettingsStore } from '../../stores/trackerSettings'
import { Button } from '../ui/Button'
import { ConnectionForm } from './ConnectionForm'
import { GuideButton } from './GuideButton'
import { useTrackerSetup } from './setupStore'
import { TrackerPicker } from './TrackerPicker'

/** The settings below the switch, for the active project. */
export function TrackerSettings() {
  const { project, settings, facts, connection } = useTracker()
  const { update, disconnect } = useTrackerSettingsStore.getState()
  const openSetup = useTrackerSetup(state => state.setOpen)
  if (!project || !settings.enabled) return null

  async function forget() {
    if (connection) {
      forgetReading(connection)
      await commands.forgetTrackerToken(connection)
    }
    disconnect(project!)
  }

  return (
    <div className="flex flex-col gap-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TrackerPicker value={settings.tracker} onChange={tracker => update(project, { tracker })} />
        <div className="flex gap-2">
          <GuideButton size="sm" />
          <Button size="sm" onClick={() => openSetup(true)}>Set up step by step</Button>
        </div>
      </div>
      {facts ? (
        <>
          <ConnectionForm key={`${project}:${facts.kind}`} facts={facts} submitLabel="Save" />
          {connection && (
            <div className="flex flex-wrap items-center gap-3 border-t border-(--color-border) pt-3 text-xs text-(--color-fg-muted)">
              <Button size="sm" onClick={() => void forget()}>Disconnect</Button>
              <span className="min-w-0 flex-1">Forgets these settings and the token. Beads, their links and the issues in {facts.name} stay as they are.</span>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-(--color-fg-muted)">This project tracks its work in Beads alone. Nothing to set up.</p>
      )}
    </div>
  )
}
