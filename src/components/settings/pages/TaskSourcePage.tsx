import { useHasBeads } from '../../../hooks/useProject'
import { useTracker } from '../../../hooks/useTracker'
import { useTrackerSettingsStore } from '../../../stores/trackerSettings'
import { TrackerSettings } from '../../trackers/TrackerSettings'
import { SettingsGroup, SwitchRow } from '../parts'

export function TaskSourcePage() {
  const { project, enabled } = useTracker()
  const update = useTrackerSettingsStore(s => s.update)
  const hasBeads = useHasBeads()
  if (!project || !hasBeads) {
    return (
      <p className="text-sm text-(--color-fg-muted)">
        {project
          ? 'This project does not use Beads, so there are no issues to connect to a tracker.'
          : 'Each project has its own tracker. Open a project first.'}
      </p>
    )
  }
  return (
    <SettingsGroup note="BeadSpec+ reads the tracker and never changes it.">
      <SwitchRow
        label="Issue tracker"
        description="For this project only: show the Linear, Jira, GitHub or GitLab issues that belong to your beads"
        checked={enabled}
        onChange={next => update(project, { enabled: next })}
      />
      <TrackerSettings />
    </SettingsGroup>
  )
}
