import { useFeatureFlag, useSettings } from '../contexts/SettingsContext'
import { useModuleSettingsStore, type WorkspaceRole } from '../stores/moduleSettings'

/** Role and OpenSpec switch. OpenSpec has a second switch, saved by older versions, that has to agree. */
export function useModules() {
  const { settings, updateSettings } = useSettings()
  const openspec = useFeatureFlag('openspec')
  const setEnableOpenSpec = useModuleSettingsStore(s => s.setEnableOpenSpec)
  const applyPreset = useModuleSettingsStore(s => s.applyPreset)

  const allowOpenSpec = () => {
    if (!settings.features.openspec) updateSettings({ features: { ...settings.features, openspec: true } })
  }
  return {
    openspec,
    setOpenSpec: (on: boolean) => {
      setEnableOpenSpec(on)
      if (on) allowOpenSpec()
    },
    /** Sets the wording, the first view and the parts that fit this role. */
    applyRole: (role: WorkspaceRole) => {
      applyPreset(role === 'manager' ? 'pm' : 'developer')
      allowOpenSpec()
    },
  }
}
