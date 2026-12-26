import { useSettings } from '../../../contexts/SettingsContext'
import type { AppSettings } from '../../../stores/settingsStore'
import { snapToStep } from '../../../stores/zoomStore'
import { Options, SettingRow, SettingsGroup, SwitchRow } from '../parts'

const THEME_OPTIONS: { value: AppSettings['theme']; label: string }[] = [
  { value: 'oled', label: 'OLED black' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'cream', label: 'Cream' },
  { value: 'system', label: 'System' },
]

const DENSITIES: { value: AppSettings['density']; label: string }[] = [
  { value: 'compact', label: 'Compact' },
  { value: 'default', label: 'Default' },
  { value: 'comfortable', label: 'Comfortable' },
]

const DELAYS = [
  { value: 0, label: 'Instant' },
  { value: 250, label: '250 ms' },
  { value: 500, label: '500 ms' },
  { value: 1000, label: '1 s' },
]

export function AppearancePage() {
  const { settings, updateSettings } = useSettings()
  const { tooltips } = settings
  return (
    <>
      <SettingsGroup>
        <SettingRow label="Theme" description="System follows your computer" stacked>
          <div className="flex"><Options label="Theme" options={THEME_OPTIONS} value={settings.theme} onChange={theme => updateSettings({ theme })} /></div>
        </SettingRow>
        <SettingRow label="Density" description="Height of rows and buttons">
          <Options label="Density" options={DENSITIES} value={settings.density} onChange={density => updateSettings({ density })} />
        </SettingRow>
        <SettingRow label="Zoom" htmlFor="settings-zoom" description="Size of all text and controls">
          <div className="flex items-center gap-3">
            <input
              id="settings-zoom"
              type="range"
              min={0.5}
              max={2}
              step={0.1}
              value={settings.zoom}
              onChange={event => updateSettings({ zoom: snapToStep(parseFloat(event.target.value)) })}
              className="w-44 accent-(--color-accent)"
            />
            <span className="w-10 text-right text-xs text-(--color-fg-muted) tabular-nums">{Math.round(settings.zoom * 100)}%</span>
          </div>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Tooltips">
        <SwitchRow
          label="Show tooltips"
          description="A short explanation when the pointer rests on a button"
          checked={tooltips.enabled}
          onChange={enabled => updateSettings({ tooltips: { ...tooltips, enabled } })}
        />
        {tooltips.enabled && (
          <SettingRow label="Hover delay">
            <Options label="Hover delay" options={DELAYS} value={tooltips.delayMs} onChange={delayMs => updateSettings({ tooltips: { ...tooltips, delayMs } })} />
          </SettingRow>
        )}
      </SettingsGroup>
    </>
  )
}
