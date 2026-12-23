import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useActiveProject } from '../../hooks/useProject'
import { isWslProject } from '../../lib/projectPath'

/** Whether Ruflo is switched on and installed where the open project is. */
export function useRufloAvailable() {
  const rufloEnabled = useFeatureFlag('ruflo')
  const project = useActiveProject()
  // Projects inside WSL use the Ruflo of their distribution; all others share one.
  const wslProject = project && isWslProject(project) ? project : null
  const query = useQuery({
    queryKey: ['ruflo-available', wslProject],
    queryFn: async () => {
      await unwrap(commands.rufloVersionProbe(wslProject))
      return true
    },
    enabled: rufloEnabled && !!project,
    staleTime: Infinity,
    retry: false,
  })
  return {
    available: rufloEnabled && query.data === true,
    loading: rufloEnabled && query.isPending,
  }
}
