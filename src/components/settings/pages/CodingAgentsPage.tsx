import { useSettings } from '../../../contexts/SettingsContext'
import { SettingsGroup, SwitchRow } from '../parts'

export function CodingAgentsPage() {
  const { settings, updateSettings } = useSettings()
  return (
    <SettingsGroup>
      <SwitchRow
        label="Follow MCP context"
        description="Let a coding agent on this computer choose which issue, change or view this window shows"
        checked={settings.followMcp}
        onChange={followMcp => updateSettings({ followMcp })}
      />
    </SettingsGroup>
  )
}
