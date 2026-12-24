import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'

/** The settings of the open city. Reads its files and starts nothing. */
export function useCitySettings() {
  const { city } = useCity()
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'settings', city.path],
    queryFn: () => unwrap(commands.getCitySettings(city.path)),
    enabled: city.state !== 'missing', retry: false,
  })
}
