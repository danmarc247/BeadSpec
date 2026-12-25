import { useGlobalFeatureFlag, useSettings } from '../contexts/SettingsContext'
import { useModuleSettingsStore, type WorkspaceRole } from '../stores/moduleSettings'

/** Role and global OpenSpec switch. OpenSpec has a second switch, saved by older versions, that has to agree. */
export function useModules() {
  const { settings, updateSettings } = useSettings()
  const openspec = useGlobalFeatureFlag('openspec')
  const setEnableOpenSpec = useModuleSettingsStore(s => s.setEnableOpenSpec)
  const preset = useModuleSettingsStore(s => s.preset)
  const applyPreset = useModuleSettingsStore(s => s.applyPreset)

  const allowOpenSpec = () => {
    if (!settings.features.openspec) updateSettings({ features: { ...settings.features, openspec: true } })
  }
  return {
    openspec,
    /** Whether anything differs from what the role starts with. */
    isChanged: preset === 'custom' || !openspec || !settings.features.ruflo,
    setOpenSpec: (on: boolean) => {
      setEnableOpenSpec(on)
      if (on) allowOpenSpec()
    },
    /** Sets the wording, the first view, and the parts and tabs that fit this role. */
    applyRole: (role: WorkspaceRole) => {
      applyPreset(role === 'manager' ? 'pm' : 'developer')
      if (!settings.features.openspec || !settings.features.ruflo) updateSettings({ features: { ...settings.features, openspec: true, ruflo: true } })
    },
  }
}
