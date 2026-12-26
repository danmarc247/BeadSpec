import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import type { AgentRunSummary, CityRunCosts, CityUsage, LocalAgentCost, Task } from '../bindings'
import { useSettings } from '../contexts/SettingsContext'
import { useProjectIntegrations } from './useProjectIntegrations'
import { aggregateWorkCosts, type AggregatedWorkCosts } from '../lib/workCosts'

const NO_RUN_COSTS: CityRunCosts['runs'] = []
const NO_AGENT_RUNS: AgentRunSummary[] = []
const NO_LOCAL_COSTS: LocalAgentCost[] = []
const NO_TASKS: Pick<Task, 'id' | 'labels'>[] = []

/**
 * Reads cost & token usage for the active project from:
 * 1. BeadSpec+ local agent runs (`listAgentRuns`, zero side effects)
 * 2. Gas City (`listRunCosts` & `getCityUsage`), ONLY when Gas City is enabled
 *    for this project and its city is already running (never starts a stopped city).
 * 3. Opt-in local coding-agent token logs (`listLocalAgentCosts`), ONLY when
 *    `settings.localAgentCosts` is `true`.
 */
export function useWorkCosts(
  project: string | null,
  tasks: readonly Pick<Task, 'id' | 'labels'>[] = NO_TASKS,
): AggregatedWorkCosts {
  const { settings } = useSettings()
  const { gascity: gasCityEnabled, openspec: openspecEnabled } = useProjectIntegrations(project)

  const cityContext = useQuery({
    queryKey: ['gas-city', 'context', project],
    queryFn: () => unwrap(commands.getGasCityContext(project!)),
    enabled: gasCityEnabled && !!project,
    staleTime: 5 * 60_000,
    retry: false,
  })

  const cityList = useQuery({
    queryKey: ['gas-city', 'list', project],
    queryFn: () => unwrap(commands.listGasCities(project)),
    enabled: gasCityEnabled && !!project,
    staleTime: 60_000,
    retry: false,
  })

  const runningCityPath = useMemo(() => {
    if (!gasCityEnabled) return null
    const matchedPaths = new Set((cityContext.data?.matches ?? []).map(m => m.city_path))
    const cities = cityList.data?.cities ?? []
    const matchedRunning = cities.find(c => c.state === 'running' && matchedPaths.has(c.path))
    return matchedRunning?.path ?? null
  }, [cityContext.data?.matches, cityList.data?.cities, gasCityEnabled])

  const runCostsQuery = useQuery<CityRunCosts>({
    queryKey: ['work-costs', 'run-costs', runningCityPath],
    queryFn: () => unwrap(commands.listRunCosts(runningCityPath!)),
    enabled: !!runningCityPath,
    staleTime: 60_000,
    retry: false,
  })

  const cityUsageQuery = useQuery<CityUsage>({
    queryKey: ['work-costs', 'city-usage', runningCityPath],
    queryFn: () => unwrap(commands.getCityUsage(runningCityPath!)),
    enabled: !!runningCityPath,
    staleTime: 60_000,
    retry: false,
  })

  const agentRunsQuery = useQuery<AgentRunSummary[]>({
    queryKey: ['work-costs', 'agent-runs', project],
    queryFn: () => unwrap(commands.listAgentRuns(project!, null)),
    enabled: openspecEnabled && !!project,
    staleTime: 30_000,
    retry: false,
  })

  const localCostsQuery = useQuery<LocalAgentCost[]>({
    queryKey: ['work-costs', 'local-agents', project],
    queryFn: () => unwrap(commands.listLocalAgentCosts(project!)),
    enabled: settings.localAgentCosts && !!project,
    staleTime: 60_000,
    retry: false,
  })

  const runCosts = runCostsQuery.data?.runs ?? NO_RUN_COSTS
  const agentRuns = agentRunsQuery.data ?? NO_AGENT_RUNS
  const localCosts = settings.localAgentCosts ? (localCostsQuery.data ?? NO_LOCAL_COSTS) : NO_LOCAL_COSTS
  const cityUsage = cityUsageQuery.data ?? null

  return useMemo(
    () => aggregateWorkCosts(runCosts, agentRuns, tasks, cityUsage, localCosts),
    [runCosts, agentRuns, tasks, cityUsage, localCosts],
  )
}
