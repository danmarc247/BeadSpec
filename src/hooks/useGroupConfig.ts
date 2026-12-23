import { useMemo } from 'react'
import { useAppStateValue } from '../contexts/HashStateContext'
import { deserializeGroupConfig, type GroupConfig } from '../lib/filterParser'
import { isGitContextKey, useGitViews } from '../stores/moduleSettings'

/** How the issue list is grouped. A group by branch waits until Git details are shown again. */
export function useGroupConfig(): GroupConfig {
  const groupBy = useAppStateValue(state => state.groupBy)
  const gitViews = useGitViews()
  return useMemo(() => {
    const config = deserializeGroupConfig(groupBy)
    return !gitViews && config?.type === 'label-prefix' && isGitContextKey(config.prefix) ? null : config
  }, [groupBy, gitViews])
}
