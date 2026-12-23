import { TASK_SOURCES, taskSourceNote } from '../../../lib/taskSources'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { Options, SettingRow, SettingsGroup } from '../parts'

export function TaskSourcePage() {
  const source = useModuleSettingsStore(s => s.upstreamTracker)
  const setSource = useModuleSettingsStore(s => s.setUpstreamTracker)
  return (
    <SettingsGroup>
      <SettingRow label="Upstream Task Source" description={taskSourceNote(source)} stacked>
        <div className="flex"><Options label="Upstream Task Source" options={TASK_SOURCES} value={source} onChange={setSource} /></div>
      </SettingRow>
    </SettingsGroup>
  )
}
