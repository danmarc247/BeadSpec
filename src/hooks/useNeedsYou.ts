import { useMemo } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { CityNeeds, NeedsYou, PutOffItem, Replies } from '../bindings'
import { GAS_CITY_KEY, useProjectCity } from '../components/gas-city/useGasCity'
import { commands, unwrap } from '../ipc'
import { errorMessage } from '../lib/errorMessage'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { isUnsupported } from '../lib/health/checks'
import {
  fromCity, fromIssue, fromMentioned, fromPlans, fromReply, mergeNeeds, parseMentioned, type MentionedIssue, type NeedItem,
} from '../lib/needs-you/items'
import { isHidden, useNeedsYouMemory } from '../stores/needsYouMemory'
import { useWebEditor } from './useWebEditor'
import { useActiveProject, useProjectCapabilities } from './useProject'
import { useProjectIntegrations } from './useProjectIntegrations'

const MINUTE = 60_000

/** One place that items come from. A failing one never hides the others. */
export interface NeedsSource {
  id: 'issues' | 'replies' | 'plans' | 'commits' | 'city'
  /** What is missing from the list while it fails. */
  label: string
  isLoading: boolean
  error: string | null
  /** Answered, but parts of the answer are missing. */
  problems: string[]
  retry: () => void
}

export interface NeedsYouList {
  project: string | null
  items: NeedItem[]
  /** Also those the user has hidden, and every other reason to list the same issue. */
  all: NeedItem[]
  sources: NeedsSource[]
  /** At least one source has answered. */
  isReady: boolean
  /** Every source has answered without an error. */
  isComplete: boolean
  putOff: PutOffItem[]
  waitingTotal: number
  /** Items of other projects in the same city. */
  elsewhere: number
  /** Commented issues that were not checked for replies. */
  uncheckedReplies: number
  /** Sources of this project that only the app can read, as they are called in a sentence. */
  onlyInApp: string[]
}

const NO_ITEMS: PutOffItem[] = []

/** Questions that agents put to people come from here too, so look again after a while. */
const whileItWorks = (query: { state: { error: Error | null } }) => query.state.error ? false as const : MINUTE

/**
 * Everything in the open project that waits for a person, from the modules that are present and
 * switched on. No other module is asked anything. The navigation and the view share the answers.
 */
export function useNeedsYou(): NeedsYouList {
  const project = useActiveProject()
  const capabilities = useProjectCapabilities()
  const { openspec: openspecOn, gascity: gasCityOn, git: gitOn } = useProjectIntegrations(project)
  const memory = useNeedsYouMemory(s => project ? s.projects[project] : undefined)

  const hasBeads = project !== null && (capabilities?.has_beads ?? true)
  const hasPlans = project !== null && openspecOn && (capabilities?.has_openspec ?? true)
  const mentionsIssues = hasBeads && gitOn && (capabilities?.has_git ?? true)
  const usesCity = project !== null && gasCityOn && (hasBeads || (capabilities?.has_gas_city ?? true))
  // Browser editors can answer agent questions only at the granted city root.
  const isBrowser = isWebCompanionBrowser()
  const hasCommits = mentionsIssues && !isBrowser
  const mayHaveCity = usesCity && !isBrowser
  const webEditor = useWebEditor(project)
  const webCity = webEditor && usesCity && capabilities?.has_gas_city && project

  const issues = useQuery({
    queryKey: ['needs-you', project],
    queryFn: () => unwrap(commands.getNeedsYou(project!)),
    enabled: hasBeads,
    refetchInterval: whileItWorks,
    retry: false,
  })
  const replies = useQuery({
    queryKey: ['needs-you-replies', project],
    queryFn: () => unwrap(commands.listReplies(project!)),
    enabled: hasBeads,
    staleTime: MINUTE,
    retry: false,
  })
  const plans = useQuery({
    // The OpenSpec view reads the same.
    queryKey: ['openspec-change-summaries', project],
    queryFn: () => unwrap(commands.listChangeSummaries(project!)),
    enabled: hasPlans,
    staleTime: MINUTE / 2,
    retry: false,
  })
  const commits = useQuery({
    queryKey: ['needs-you-mentioned', project],
    queryFn: async () => parseMentioned(await unwrap(commands.bdOrphans(project!)).catch((error: unknown) => {
      // A shared server does not have this check, so nothing is missing from the list.
      if (isUnsupported(errorMessage(error))) return '[]'
      throw error
    })),
    enabled: hasCommits,
    // Searches the whole git history, so it is not read again with every change of an issue.
    staleTime: 5 * MINUTE,
    refetchInterval: query => query.state.error ? false : 5 * MINUTE,
    retry: false,
  })
  const context = useProjectCity(mayHaveCity ? project : null)
  // In several cities at once, the first one is the project's own.
  const match = mayHaveCity ? context.data?.matches[0] : undefined
  const cityPath = webCity || match?.city_path
  const city = useQuery({
    queryKey: [GAS_CITY_KEY, 'needs', cityPath],
    queryFn: () => unwrap(commands.getCityNeeds(cityPath!)),
    enabled: cityPath !== undefined,
    // Every request adds a line to gc's own log, so only ask a city that runs.
    refetchInterval: query => query.state.data?.info.state === 'running' ? MINUTE : false,
    retry: false,
  })

  const rig = match?.rig_name ?? null
  const found = useMemo(() => {
    const cityItems = city.data && cityPath ? fromCity(city.data, rig) : { items: [], elsewhere: 0 }
    const all = [
      ...(hasBeads ? issues.data?.items ?? [] : []).map(fromIssue),
      ...(hasBeads ? replies.data?.items ?? [] : []).map(fromReply),
      ...(hasPlans ? fromPlans(plans.data?.changes ?? []) : []),
      ...(hasCommits ? fromMentioned(commits.data ?? []) : []),
      ...cityItems.items,
    ]
    return { all, elsewhere: cityItems.elsewhere }
  }, [hasBeads, hasPlans, hasCommits, issues.data, replies.data, plans.data, commits.data, city.data, cityPath, rig])
  // First without what is hidden: behind a reply that was read, the same issue can be stuck.
  const items = useMemo(() => mergeNeeds(found.all.filter(item => !isHidden(memory, item))), [found, memory])

  const source = (id: NeedsSource['id'], label: string, query: SourceQuery, problems: string[] = []): NeedsSource => ({
    id, label, problems, isLoading: query.isLoading,
    error: query.error ? errorMessage(query.error) : null,
    retry: () => { void query.refetch() },
  })
  const sources = [
    ...(hasBeads ? [source('issues', 'Questions and stuck issues', issues), source('replies', 'Replies', replies)] : []),
    ...(hasPlans ? [source('plans', 'Finished plans', plans, plans.data?.beads_error ? [plans.data.beads_error] : [])] : []),
    ...(hasCommits ? [source('commits', 'Issues mentioned in commits', commits)] : []),
    ...(cityPath ? [source('city', 'Gas City', city, cityProblems(city.data, context.data?.matches.length ?? 1))]
      : mayHaveCity && context.error ? [source('city', 'Gas City', context)] : []),
  ]

  return {
    project, items, all: found.all, sources,
    isReady: sources.length === 0 || sources.some(entry => !entry.isLoading && entry.error === null),
    isComplete: sources.every(entry => !entry.isLoading && entry.error === null),
    putOff: hasBeads ? issues.data?.put_off ?? NO_ITEMS : NO_ITEMS,
    waitingTotal: hasBeads ? issues.data?.waiting_total ?? 0 : 0,
    elsewhere: found.elsewhere,
    uncheckedReplies: hasBeads ? replies.data?.unchecked ?? 0 : 0,
    onlyInApp: isBrowser ? [...(mentionsIssues ? ['issues mentioned in commits'] : []), ...(usesCity ? [webCity ? 'Gas City mail and failed work' : 'Gas City'] : [])] : [],
  }
}

interface SourceQuery {
  isLoading: boolean
  error: Error | null
  refetch: () => Promise<unknown>
}

function cityProblems(needs: CityNeeds | undefined, cities: number): string[] {
  if (!needs) return []
  const cut = needs.truncated ? ['The city has more items than are listed here.'] : []
  if (cities > 1) cut.push(`The project belongs to ${cities} cities. Only ${needs.info.city_name} is checked.`)
  return needs.info.partial ? [...needs.info.problems, ...cut] : cut
}

/** The issues that wait for other work. Only read when somebody opens that part of the list. */
export function useWaitingWork(project: string | null, isOpen: boolean) {
  return useQuery({
    queryKey: ['needs-you-waiting', project],
    queryFn: () => unwrap(commands.listWaitingWork(project!)),
    enabled: project !== null && isOpen,
    retry: false,
  })
}

/** Takes an issue out of the list at once. The next answer of bd replaces this. */
export function dropIssue(client: QueryClient, project: string, id: string) {
  client.setQueryData<NeedsYou>(['needs-you', project], needs => needs && {
    ...needs, items: needs.items.filter(item => item.id !== id),
  })
  client.setQueryData<Replies>(['needs-you-replies', project], replies => replies && {
    ...replies, items: replies.items.filter(item => item.id !== id),
  })
  client.setQueryData<MentionedIssue[]>(['needs-you-mentioned', project], issues => issues?.filter(issue => issue.issue_id !== id))
}

/** The same for a session. Not hidden for good: its next question has the same key. */
export function dropSession(client: QueryClient, cityPath: string, id: string) {
  client.setQueryData<CityNeeds>([GAS_CITY_KEY, 'needs', cityPath], needs => needs && {
    ...needs, questions: needs.questions.filter(session => session.id !== id),
  })
}

export function useRefreshCity() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
}
