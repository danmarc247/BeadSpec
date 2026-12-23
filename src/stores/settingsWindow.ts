import { create } from 'zustand'

interface SettingsWindowState {
  /** Title of the page to show, or null while the window is closed. */
  page: string | null
  /** A setting to bring into view and give the focus. */
  setting: string | null
}

export const useSettingsWindow = create<SettingsWindowState>(() => ({ page: null, setting: null }))

export const showSettings = (page: string, setting: string | null = null) => useSettingsWindow.setState({ page, setting })
export const closeSettings = () => useSettingsWindow.setState({ page: null, setting: null })
