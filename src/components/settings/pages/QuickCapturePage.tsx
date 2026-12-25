import { useCallback, useState } from 'react'
import { useSettings } from '../../../contexts/SettingsContext'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { TextInput } from '../../ui/Field'
import { SettingRow, SettingsGroup } from '../parts'

export function QuickCapturePage() {
  const { settings, updateSettings } = useSettings()
  const [shortcut, setShortcut] = useState(settings.quickCaptureShortcut)
  const [error, setError] = useState<string | null>(null)

  const save = useCallback(async () => {
    setError(null)
    if (shortcut === settings.quickCaptureShortcut) return
    try {
      await unwrap(commands.registerQuickCaptureShortcut(shortcut))
      updateSettings({ quickCaptureShortcut: shortcut })
    } catch (e) {
      setError(errorMessage(e, 'Could not update shortcut.'))
    }
  }, [shortcut, settings.quickCaptureShortcut, updateSettings])

  return (
    <SettingsGroup>
      <SettingRow label="Shortcut" htmlFor="settings-shortcut" description="Works in every program. CmdOrCtrl is Cmd on a Mac and Ctrl elsewhere.">
        <TextInput
          id="settings-shortcut"
          value={shortcut}
          onChange={event => setShortcut(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={event => { if (event.key === 'Enter') void save() }}
          placeholder="CmdOrCtrl+Shift+N"
          invalid={error !== null}
          aria-describedby={error ? 'settings-shortcut-error' : undefined}
          className="font-mono @compact:w-56"
        />
      </SettingRow>
      {error && <p id="settings-shortcut-error" role="alert" className="py-3 text-xs text-(--color-danger-fg)">The shortcut was not changed. {error}</p>}
    </SettingsGroup>
  )
}
