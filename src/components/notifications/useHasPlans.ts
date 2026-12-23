import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useProjectCapabilities } from '../../hooks/useProject'

/** Whether this project has OpenSpec plans and they are switched on. Unknown counts as yes. */
export function useHasPlans(): boolean {
  const isOn = useFeatureFlag('openspec')
  return (useProjectCapabilities()?.has_openspec ?? true) && isOn
}
