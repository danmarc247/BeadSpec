import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import { useQueryClient } from '@tanstack/react-query'
import type { ActivityEvent, ChangeInfo, ChangeSummariesResponse, ProgressOverview, TasksResponse } from '../bindings'
import { activityChannel } from '../components/activity-feed/activityCache'
import { ownActions } from '../lib/notifications/ownActions'
import {
  createFinishedTracker, plansFromChanges, plansFromProgress, plansFromSummaries, type FinishedItem, type PlanSnapshotEntry,
} from '../lib/notifications/tracker'
import type { FinishedNews } from '../components/notifications/finishedMessages'
import { useLiveModeStore } from '../stores/liveModeStore'

/** Lists of one refresh arrive one after the other. Wait for the rest, so they become one message. */
export const COLLECT_MS = 500
/** Without data for this long, whatever is found next is a summary of a pause. */
export const PAUSE_MS = 60_000
/** The lists of the first refresh after a pause may take this long. */
const CATCH_UP_MS = 10_000

interface Options {
  project: string | null
  hasBeads: boolean
  hasPlans: boolean
  onNews: (news: FinishedNews) => void
}

/** The plans in a list that is in the query cache, or null for other data. */
function plansIn(queryKey: readonly unknown[], data: unknown): PlanSnapshotEntry[] | null {
  switch (queryKey[0]) {
    case 'openspec-change-summaries': return plansFromSummaries(data as ChangeSummariesResponse)
    case 'openspec-changes': return plansFromChanges(data as ChangeInfo[])
    // Without plans, this overview guesses them from issue labels.
    case 'progress': return queryKey[3] === true ? plansFromProgress(data as ProgressOverview) : null
    default: return null
  }
}

/** Who closed an issue, from a Beads journal record. */
function closerIn(event: ActivityEvent): { id: string; actor: string } | null {
  if (event.kind !== 'bd.close' || !event.correlation_id) return null
  try {
    const { actor } = JSON.parse(event.detail) as { actor?: unknown }
    return typeof actor === 'string' && actor.trim() ? { id: event.correlation_id, actor: actor.trim() } : null
  } catch {
    return null
  }
}

/**
 * While Live Mode is on, reports what was finished in the project. It only looks at lists
 * that arrive in the query cache for the views on screen and never asks for data itself.
 */
export function useFinishedWork({ project, hasBeads, hasPlans, onNews }: Options) {
  const client = useQueryClient()
  const live = useLiveModeStore(s => s.enabled)
  const report = useRef(onNews)
  useEffect(() => { report.current = onNews })

  useEffect(() => {
    if (!live || !project) return
    // Everything starts again here, so switching projects or Live Mode never causes news.
    const tracker = createFinishedTracker(project, ownActions)
    let lastSeen = Date.now()
    let catchUpUntil = 0
    let waiting: Omit<FinishedNews, 'project' | 'at'> | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const flush = () => {
      clearTimeout(timer)
      if (!waiting) return
      const news = { ...waiting, project, at: Date.now() }
      waiting = null
      report.current(news)
    }
    const collect = (items: FinishedItem[], donePlans: string[], away: boolean) => {
      if (items.length === 0) return
      waiting = {
        items: [...(waiting?.items ?? []), ...items],
        donePlans: [...(waiting?.donePlans ?? []), ...donePlans],
        away: away || (waiting?.away ?? false),
      }
      clearTimeout(timer)
      timer = setTimeout(flush, COLLECT_MS)
    }

    const unsubscribe = client.getQueryCache().subscribe(event => {
      if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return
      const { queryKey, state } = event.query
      if (queryKey[1] !== project) return
      const isIssues = queryKey[0] === 'tasks' && queryKey.length === 2
      const plans = isIssues || !hasPlans ? null : plansIn(queryKey, state.data)
      if (!(isIssues && hasBeads) && plans === null) return
      // Live Mode rests while hidden. The first list after that is compared with the last one seen.
      if (document.visibilityState === 'hidden') return

      const now = Date.now()
      if (now - lastSeen > PAUSE_MS) catchUpUntil = now + CATCH_UP_MS
      lastSeen = now
      const away = now < catchUpUntil
      if (plans) {
        collect(tracker.observePlans(String(queryKey[0]), plans, now), [], away)
      } else {
        const { items, donePlans } = tracker.observeIssues((state.data as TasksResponse).tasks, now)
        collect(hasPlans ? items : items.map(item => ({ ...item, plan: null })), hasPlans ? donePlans : [], away)
      }
    })

    // These events are sent for the Activity view anyway.
    const listener = listen<ActivityEvent>(activityChannel(project), ({ payload }) => {
      const closer = closerIn(payload)
      if (closer) tracker.noteCloser(closer.id, closer.actor)
    })

    return () => {
      unsubscribe()
      flush()
      void listener.then(unlisten => unlisten()).catch(() => {})
    }
  }, [client, project, live, hasBeads, hasPlans])
}
