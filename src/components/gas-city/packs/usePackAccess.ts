import { useQuery } from '@tanstack/react-query'
import type { CitySummary } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import type { CliPlace } from '../../cli/form'
import { GAS_CITY_KEY } from '../useGasCity'

/** How Gas City gets into private repositories. Read when the section is open. */
export function usePackAccess(city: CitySummary, enabled: boolean) {
  return useQuery({ queryKey: [GAS_CITY_KEY, 'pack-access', city.path], queryFn: () => unwrap(commands.listPackAccess(city.path)), enabled, retry: false })
}

export function usePlaceOf(city: CitySummary): CliPlace {
  return { projectPath: useActiveProject(), cityPath: city.path }
}
