import { useSettings } from '../../../contexts/SettingsContext'
import { EditorPicker } from '../../editor/EditorPicker'
import { SettingRow, SettingsGroup } from '../parts'

export function EditorPage() {
  const { settings: { editor }, updateSettings } = useSettings()
  return (
    <SettingsGroup note="Used by “Open in editor” for plans, changed files and code. Files in WSL and on SSH hosts open in the remote mode of editors that have one.">
      <SettingRow label="Open files in" description="BeadSpec+ opens a file only when you ask for it" stacked>
        <EditorPicker value={editor} onChange={value => updateSettings({ editor: value })} />
      </SettingRow>
    </SettingsGroup>
  )
}
