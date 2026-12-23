import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ProgressOverview } from '../bindings'
import { listChangeSummaries } from '../ipc'
import { useLiveModeStore } from '../stores/liveModeStore'

/** The list of plans is loaded at most this often for notifications. */
export const PLAN_REFRESH_MS = 15_000
/** A slow project is asked less often, so loading takes at most a tenth of the time. */
const SLOWDOWN = 10
/** A round of Live Mode comes a little early or late. Wait this long instead of skipping one. */
const JITTER_MS = 1_000

/**
 * Keeps the list of plans fresh for notifications while no view on screen does it. Runs
 * after a round of Live Mode, so it stops while Live Mode is off or the window is hidden,
 * and shares its query with the OpenSpec view.
 */
export function usePlanRefresh(project: string | null, wanted: boolean) {
  const client = useQueryClient()
  const live = useLiveModeStore(s => s.enabled)

  useEffect(() => {
    if (!project || !wanted || !live) return
    const queryKey = ['openspec-change-summaries', project]
    let startedAt = 0
    let ownResultAt = 0
    let gap = PLAN_REFRESH_MS
    let isLoading = false
    let timer: ReturnType<typeof setTimeout> | undefined

    /** Live Mode refreshes the views on screen itself. */
    const isOnScreen = () => client.isFetching({ queryKey }) > 0 || client.getQueryCache().findAll({ type: 'active' }).some(
      query => query.queryKey[1] === project && (query.queryKey[0] === queryKey[0] || (query.queryKey[0] === 'progress' && query.queryKey[3] === true)))

    /** When someone last asked for the plans. */
    const lastAsked = () => {
      const { dataUpdatedAt = 0 } = client.getQueryState(queryKey) ?? {}
      const progress = client.getQueryCache().findAll({ queryKey: ['progress', project] })
        .filter(query => query.queryKey[3] === true && (query.state.data as ProgressOverview | undefined)?.plans_error === null)
        .map(query => query.state.dataUpdatedAt)
      return Math.max(startedAt, dataUpdatedAt === ownResultAt ? 0 : dataUpdatedAt, ...progress)
    }

    const load = async () => {
      if (isLoading || document.visibilityState === 'hidden' || isOnScreen()) return
      isLoading = true
      startedAt = Date.now()
      try {
        await client.fetchQuery({ queryKey, queryFn: () => listChangeSummaries(project), staleTime: 0 })
        ownResultAt = client.getQueryState(queryKey)?.dataUpdatedAt ?? 0
      } catch {
        // The OpenSpec view shows what is wrong. Try again after the usual wait.
      } finally {
        gap = Math.max(PLAN_REFRESH_MS, (Date.now() - startedAt) * SLOWDOWN)
        isLoading = false
      }
    }

    const unsubscribe = useLiveModeStore.subscribe((state, previous) => {
      if (state.lastSyncedAt === previous.lastSyncedAt) return
      clearTimeout(timer)
      const wait = lastAsked() + gap - Date.now()
      if (wait <= 0) void load()
      else if (wait <= JITTER_MS) timer = setTimeout(() => void load(), wait)
    })
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [client, project, wanted, live])
}
