import { useAppState } from '../../contexts/HashStateContext'
import { useFeatureFlag, useSettings } from '../../contexts/SettingsContext'
import type { HelpAudience, HelpModule, TopicId } from '../../lib/help'
import { topicForView } from '../../lib/help/context'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useViews } from '../layout/useViews'

export function useHelpAudience(): HelpAudience {
  return useModuleSettingsStore(state => state.preset) === 'pm' ? 'manager' : 'developer'
}

/** The topic for what is on screen now. */
export function useViewTopic(): TopicId {
  const { state } = useAppState()
  const { activeView } = useViews()
  return topicForView(activeView, state, useHelpAudience())
}

/** Names as in Settings. */
export const MODULE_NAMES: Record<NonNullable<HelpModule>, string> = {
  openspec: 'OpenSpec',
  gascity: 'Gas City',
  git: 'Git & PR / Code views',
}

export function useHelpModules() {
  const { settings, updateSettings } = useSettings()
  const { enableGasCity, enableGitCodeViews, setEnableOpenSpec, setEnableGasCity, setEnableGitCodeViews } = useModuleSettingsStore()
  const openspec = useFeatureFlag('openspec')

  const isOn = (module: HelpModule) =>
    module === null || { openspec, gascity: enableGasCity, git: enableGitCodeViews }[module]

  const switchOn = (module: NonNullable<HelpModule>) => {
    if (module === 'gascity') return setEnableGasCity(true)
    if (module === 'git') return setEnableGitCodeViews(true)
    setEnableOpenSpec(true)
    if (!settings.features.openspec) updateSettings({ features: { ...settings.features, openspec: true } })
  }
  return { isOn, switchOn }
}
