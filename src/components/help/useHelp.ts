import { useAppStateValue } from '../../contexts/HashStateContext'
import { useModules } from '../../hooks/useModules'
import type { TopicId } from '../../lib/help/meta'
import type { HelpAudience, HelpModule } from '../../lib/help/types'
import { topicForView } from '../../lib/help/context'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useViews } from '../layout/useViews'

export function useHelpAudience(): HelpAudience {
  return useModuleSettingsStore(state => state.role)
}

/** The topic for what is on screen now. */
export function useViewTopic(): TopicId {
  const { activeView } = useViews()
  const audience = useHelpAudience()
  return useAppStateValue(state => topicForView(activeView, state, audience))
}

/** Names as in Settings. */
export const MODULE_NAMES: Record<NonNullable<HelpModule>, string> = {
  openspec: 'OpenSpec',
  gascity: 'Gas City',
  git: 'Git & PR / Code views',
}

export function useHelpModules() {
  const { enableGasCity, enableGitCodeViews, setEnableGasCity, setEnableGitCodeViews } = useModuleSettingsStore()
  const { openspec, setOpenSpec } = useModules()

  const isOn = (module: HelpModule) =>
    module === null || { openspec, gascity: enableGasCity, git: enableGitCodeViews }[module]

  const switchOn = (module: NonNullable<HelpModule>) => {
    if (module === 'gascity') return setEnableGasCity(true)
    if (module === 'git') return setEnableGitCodeViews(true)
    setOpenSpec(true)
  }
  return { isOn, switchOn }
}
