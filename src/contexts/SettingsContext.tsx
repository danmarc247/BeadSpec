import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react'
import { loadSettings, readNotificationPrefs, saveModuleSwitches, saveSettings, syncSettingsSnapshot, AppSettings, DEFAULT_SETTINGS } from '../stores/settingsStore'
import type { FeatureFlags } from '../stores/settingsStore'
import { isIntegrationEnabled } from '../lib/projectGovernance'
import { useActiveProject } from '../hooks/useProject'
import { useModuleSettingsStore } from '../stores/moduleSettings'

interface SettingsContextValue {
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => void
}

const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_SETTINGS,
  updateSettings: () => {},
})

function migrateFromLocalStorage(loaded: AppSettings): AppSettings {
  if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') {
    return loaded
  }
  let migrated = loaded

  const density = localStorage.getItem('density')
  if (density && loaded.density === DEFAULT_SETTINGS.density) {
    const valid = ['compact', 'default', 'comfortable'] as const
    if (valid.includes(density as typeof valid[number])) {
      migrated = { ...migrated, density: density as AppSettings['density'] }
    }
    localStorage.removeItem('density')
  }

  const actor = localStorage.getItem('beads-actor')
  if (actor && loaded.actor === DEFAULT_SETTINGS.actor) {
    migrated = { ...migrated, actor }
    localStorage.removeItem('beads-actor')
  }

  const rawPrefs = localStorage.getItem('notification-prefs')
  if (rawPrefs) {
    try {
      const { enabled } = readNotificationPrefs(JSON.parse(rawPrefs))
      if (!enabled && loaded.notificationPrefs.enabled) {
        migrated = { ...migrated, notificationPrefs: { ...loaded.notificationPrefs, enabled } }
      }
    } catch { /* ignore */ }
    localStorage.removeItem('notification-prefs')
  }

  return migrated
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS)
  const pendingPatchRef = useRef<Partial<AppSettings> | null>({})
  const [loadedSettings, setLoadedSettings] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadSettings().then(loaded => {
      if (cancelled) return
      const migrated = migrateFromLocalStorage(loaded)
      const pending = pendingPatchRef.current ?? {}
      pendingPatchRef.current = null
      const merged = { ...migrated, ...pending }
      settingsRef.current = merged
      syncSettingsSnapshot(merged)
      setSettings(merged)
      setLoadedSettings(true)
      if (migrated !== loaded || Object.keys(pending).length > 0) {
        void saveSettings(merged)
      }
    })
    return () => {
      cancelled = true
      syncSettingsSnapshot(DEFAULT_SETTINGS)
    }
  }, [])

  const enableOpenSpec = useModuleSettingsStore(s => s.enableOpenSpec)
  const enableGasCity = useModuleSettingsStore(s => s.enableGasCity)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const persistedSwitchesRef = useRef({ enableOpenSpec, enableGasCity, enableGitCodeViews })
  useEffect(() => {
    if (!loadedSettings) return
    const prev = persistedSwitchesRef.current
    if (
      prev.enableOpenSpec === enableOpenSpec &&
      prev.enableGasCity === enableGasCity &&
      prev.enableGitCodeViews === enableGitCodeViews
    ) {
      return
    }
    persistedSwitchesRef.current = { enableOpenSpec, enableGasCity, enableGitCodeViews }
    void saveModuleSwitches({ enableOpenSpec, enableGasCity, enableGitCodeViews })
  }, [loadedSettings, enableOpenSpec, enableGasCity, enableGitCodeViews])

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const next = { ...settingsRef.current, ...patch }
    settingsRef.current = next
    syncSettingsSnapshot(next)
    setSettings(next)
    if (pendingPatchRef.current) {
      Object.assign(pendingPatchRef.current, patch)
    } else {
      void saveSettings(next)
    }
  }, [])

  const contextValue = useMemo(() => ({ settings, updateSettings }), [settings, updateSettings])

  return (
    <SettingsContext.Provider value={contextValue}>
      {children}
    </SettingsContext.Provider>
  )
}

export function useSettings() {
  return useContext(SettingsContext)
}

export function useFeatureFlag(key: keyof FeatureFlags): boolean {
  const { settings } = useContext(SettingsContext)
  const project = useActiveProject()
  const enableOpenSpec = useModuleSettingsStore(s => s.enableOpenSpec)
  return isIntegrationEnabled(settings, project, key, { enableOpenSpec })
}

/** Global feature switch without per-project overrides (for global settings controls). */
export function useGlobalFeatureFlag(key: keyof FeatureFlags): boolean {
  const { settings } = useContext(SettingsContext)
  const enableOpenSpec = useModuleSettingsStore(s => s.enableOpenSpec)
  if (key === 'openspec') return settings.features.openspec && enableOpenSpec
  return settings.features[key]
}
