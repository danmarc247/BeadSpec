import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { GAS_CITY_KEY } from '../useGasCity'

/** Rigs can override a city formula of the same name. Never share their catalogues. */
export function useCityFormulas(cityPath: string | null, rig: string | null) {
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'formulas', cityPath, rig],
    queryFn: () => unwrap(commands.listCityFormulas(cityPath!, rig)),
    enabled: !!cityPath,
    staleTime: 60_000,
    retry: false,
  })
}

export const selectClass = 'h-(--control-h) max-w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 text-sm text-(--color-fg)'
