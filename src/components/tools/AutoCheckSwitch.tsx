import { useSettings } from '../../contexts/SettingsContext'
import { SwitchRow } from '../settings/parts'

export const AUTO_CHECK_LABEL = 'Check for new versions automatically'

/** Off until the user turns it on, in the setup or here. */
export function AutoCheckSwitch() {
  const { settings, updateSettings } = useSettings()
  return (
    <SwitchRow
      label={AUTO_CHECK_LABEL}
      description="At most once a day for each installed tool, where the open project lives. Only the version is requested. Nothing is installed."
      checked={settings.autoCheckTools}
      onChange={autoCheckTools => updateSettings({ autoCheckTools })}
    />
  )
}
