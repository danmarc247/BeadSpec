import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import type { CityOrders, CityState, SectionInfo } from '../../bindings'
import { covers, useCity, type Consent } from './shared/cityContext'

export const GAS_CITY_KEY = 'gas-city'

/** Every request adds a line to gc's own log, so refresh slowly. TanStack Query
 *  also stops these timers while the window is hidden or the view is closed. */
const POLL_MS = 60_000
const STARTING_POLL_MS = 10_000

function pollInterval(states: CityState[]): number | false {
  if (states.includes('starting')) return STARTING_POLL_MS
  return states.includes('running') ? POLL_MS : false
}

/** Which city the project belongs to. Reads files only. */
export function useProjectCity(project: string | null) {
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'context', project],
    queryFn: () => unwrap(commands.getGasCityContext(project!)),
    enabled: !!project,
    staleTime: 5 * 60_000,
    retry: false,
  })
}

/** Cities on the project's computer. */
export function useCityList(project: string | null) {
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'list', project],
    queryFn: () => unwrap(commands.listGasCities(project)),
    refetchInterval: query => pollInterval(query.state.data?.cities.map(city => city.state) ?? []),
    retry: false,
  })
}

/**
 * One part of the selected city. `needs` is what a city that is not running
 * would have to start; without that consent the answer has `needs_details`.
 */
function useCityQuery<T extends { info: SectionInfo }>(
  name: string,
  needs: Consent,
  read: (path: string, loadDetails: boolean) => Promise<T>,
  variant?: string,
  enabled = true,
): UseQueryResult<T> {
  const { city, consent } = useCity()
  const loadDetails = city.state !== 'running' && needs !== 'none' && covers(consent, needs)
  return useQuery<T>({
    queryKey: [GAS_CITY_KEY, name, city.path, city.state, loadDetails, variant],
    queryFn: () => read(city.path, loadDetails),
    enabled,
    refetchInterval: query => query.state.data?.info.state === 'running' ? POLL_MS : false,
    // Coming back to the window must not start a stopped city's databases again.
    refetchOnWindowFocus: !loadDetails,
    refetchOnReconnect: !loadDetails,
    retry: false,
  })
}

export const useOverview = () => useCityQuery('overview', 'city', (path, load) => unwrap(commands.getCityOverview(path, load)))

/** Whether a running city takes no new work. Asks once, and then follows what the overview reads. */
export function useCityPaused(): boolean {
  const { city } = useCity()
  const { data } = useQuery({
    queryKey: [GAS_CITY_KEY, 'overview', city.path, city.state, false, undefined],
    queryFn: () => unwrap(commands.getCityOverview(city.path, false)),
    staleTime: Infinity, retry: false,
  })
  return data?.suspended === true
}
export const useAgents = () => useCityQuery('agents', 'city', (path, load) => unwrap(commands.listCityAgents(path, load)))
export const useRigs = () => useCityQuery('rigs', 'city', (path, load) => unwrap(commands.listCityRigs(path, load)))
export const useConvoys = () => useCityQuery('convoys', 'all', (path, load) => unwrap(commands.listCityConvoys(path, load)))
export const useConvoy = (id: string) => useCityQuery('convoy', 'all', (path, load) => unwrap(commands.getCityConvoy(path, id, load)), id)
export const useMail = () => useCityQuery('mail', 'city', (path, load) => unwrap(commands.listCityMail(path, load)))
export const useActivity = (routine: boolean, allCities: boolean, enabled = true) =>
  useCityQuery('activity', 'none', path => unwrap(commands.listCityActivity(path, routine, allCities)), `${routine} ${allCities}`, enabled)
export const useUsage = () => useCityQuery('usage', 'none', path => unwrap(commands.getCityUsage(path)))
export const useRuns = () => useCityQuery('runs', 'none', path => unwrap(commands.listCityRuns(path)))
/** Only a running city counts. The numbers come from its log of model calls. */
export const useRunCosts = () => useCityQuery('run-costs', 'none', path => unwrap(commands.listRunCosts(path)))
export const useStranded = () => useCityQuery('stranded', 'none', path => unwrap(commands.listCityStranded(path)))
export const useLoops = () => useCityQuery('loops', 'none', path => unwrap(commands.listCityLoops(path)))
export const useWaits = () => useCityQuery('waits', 'none', path => unwrap(commands.listCityWaits(path)))

const useOrderQuery = (results: boolean, enabled: boolean) =>
  useCityQuery('orders', 'none', path => unwrap(commands.listCityOrders(path, results)), String(results), enabled)

/** Last results of the orders. They can take the supervisor several seconds. */
export const useOrderResults = () => useOrderQuery(true, useCity().city.state === 'running')

/** The orders at once, and with their last results as soon as those are known. */
export function useOrders(): { query: UseQueryResult<CityOrders>; loadingResults: boolean } {
  const results = useOrderResults()
  const list = useOrderQuery(false, !results.data)
  return { query: results.data ? results : list, loadingResults: results.isLoading }
}

/** Messages that wait for a session. Read from a file, so it works while the city is off. */
export function useReminders() {
  const { city } = useCity()
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'reminders', city.path],
    queryFn: () => unwrap(commands.listCityReminders(city.path)),
    refetchInterval: city.state === 'running' ? POLL_MS : false, retry: false,
  })
}

/** The coding agents that a running city can start. They change only when its settings do. */
export function useProviders() {
  const { city } = useCity()
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'provider-list', city.path],
    queryFn: () => unwrap(commands.listCityProviders(city.path)),
    enabled: city.state === 'running', staleTime: 5 * 60_000, retry: false,
  })
}
