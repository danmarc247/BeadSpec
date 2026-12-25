import { useInfiniteQuery, useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CassError, CassStatus, SessionHit } from '../bindings'
import { commands, unwrap } from '../ipc'
import { errorMessage } from '../lib/errorMessage'
import type { SessionSearchState } from '../lib/hashState'
import { isRecord } from '../lib/isRecord'
import { useSessionSearchStore } from '../stores/sessionSearch'

const PAGE = 20
/** Texts of sessions are private, so they leave the memory soon after the last look. */
const KEEP = 60_000

export function asCassError(error: unknown): CassError {
  if (isRecord(error) && typeof error.kind === 'string' && typeof error.message === 'string') return error as CassError
  return { kind: 'other', message: errorMessage(error), hint: null }
}

const statusKey = (project: string | null) => ['cass-status', project] as const
const buildKey = (project: string | null) => ['cass-build', project] as const

type Look = { status: CassStatus; problem?: undefined } | { status?: undefined; problem: CassError }

/**
 * What CASS says about itself. Every call to CASS depends on the switch.
 * A failed look is kept as an answer. As a failed query, it would run again for each part of the
 * page that shows it, and go back to loading each time.
 */
export function useCassStatus(project: string | null) {
  const enabled = useSessionSearchStore(state => state.enabled)
  const { data: look, isPending, isFetching, refetch } = useQuery({
    queryKey: statusKey(project),
    queryFn: () => unwrap(commands.getCassStatus(project!)).then(
      (status): Look => ({ status }),
      (error: unknown): Look => ({ problem: asCassError(error) }),
    ),
    enabled: enabled && project !== null,
    staleTime: 30_000,
    retry: false,
    refetchInterval: ({ state }) => (state.data?.status?.building_for == null ? false : 3_000),
  })
  return { data: look?.status, error: look?.problem ?? null, isPending, isFetching, refetch }
}

/** Lets CASS read all sessions. It goes on when the page that started it is closed. */
export function useBuildIndex(project: string | null) {
  const client = useQueryClient()
  const look = () => client.invalidateQueries({ queryKey: statusKey(project) })
  const { mutate } = useMutation({
    mutationKey: buildKey(project),
    mutationFn: () => {
      const build = unwrap(commands.buildSessionIndex(project!))
      // The status then says that it runs, also on other pages.
      setTimeout(() => void look(), 300)
      return build
    },
    onSettled: () => {
      void look()
      void client.invalidateQueries({ queryKey: ['sessions', project] })
    },
  })
  const runs = useMutationState({ filters: { mutationKey: buildKey(project) }, select: ({ state }) => state })
  const last = runs[runs.length - 1]
  return {
    build: () => mutate(),
    isBuilding: last?.status === 'pending',
    error: last?.status === 'error' ? asCassError(last.error) : null,
  }
}

type Search = Omit<SessionSearchState, 'hit'>

export function useSessionHits(project: string | null, { text = '', agent, days, everywhere }: Search, { wanted = true, limit = PAGE } = {}) {
  const enabled = useSessionSearchStore(state => state.enabled)
  return useInfiniteQuery({
    queryKey: ['sessions', project, 'hits', text, agent ?? null, days ?? null, everywhere ?? false, limit],
    queryFn: ({ pageParam }) => unwrap(commands.searchSessions(project!, {
      text, agent: agent ?? null, days: days ?? null, this_project: !everywhere, limit, cursor: pageParam,
    })),
    initialPageParam: null as string | null,
    getNextPageParam: last => (last.hits.length > 0 ? last.next_cursor : null),
    enabled: enabled && wanted && project !== null && text.trim() !== '',
    staleTime: 60_000,
    gcTime: KEEP,
    retry: false,
  })
}

/** The messages around a hit, unless CASS did not say where it is. */
export function useSessionMessages(project: string | null, hit: SessionHit | null) {
  const enabled = useSessionSearchStore(state => state.enabled)
  const index = hit?.message_index ?? null
  return useQuery({
    queryKey: ['sessions', project, 'messages', hit?.source_path, hit?.source_id, hit?.conversation_id, index],
    queryFn: () => unwrap(commands.readSessionMessages(project!, {
      source_path: hit!.source_path, source_id: hit!.source_id, conversation_id: hit!.conversation_id, message_index: index!,
    })),
    enabled: enabled && project !== null && index !== null,
    staleTime: 60_000,
    gcTime: KEEP,
    retry: false,
  })
}

/** The commits among numbers that may be some. */
export function useCommitsAmong(project: string | null, hashes: readonly string[], wanted: boolean) {
  return useQuery({
    queryKey: ['trace-named', project, hashes],
    queryFn: () => unwrap(commands.findCommits(project!, [...hashes])),
    enabled: wanted && project !== null && hashes.length > 0,
    staleTime: Infinity,
    retry: false,
  })
}
