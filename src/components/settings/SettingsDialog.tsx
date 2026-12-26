import { showSettings, useSettingsWindow } from '../../stores/settingsWindow'
import { onDemand } from '../onDemand'
import { useShortcut } from '../../hooks/useShortcut'
import { SETTINGS_PAGES, type SettingsPageId } from '../../lib/settingsPages'

const SettingsWindow = onDemand(async () => (await import('./SettingsWindow')).SettingsWindow,
  { useWanted: () => useSettingsWindow(state => state.page !== null) })

export const openSettingsPage = (page: SettingsPageId, setting?: string) => showSettings(SETTINGS_PAGES[page].title, setting)
export const openSettingsDialog = () => openSettingsPage('view')

export function SettingsDialog() {
  useShortcut('settings', openSettingsDialog)
  return <SettingsWindow />
}
