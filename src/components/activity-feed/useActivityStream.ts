import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, listRecentEvents, unwrap } from '../../ipc'
import type { ActivityEvent } from '../../bindings'
import { isSshProject } from '../../lib/projectPath'
import { useRufloAvailable } from '../memory-browser/useRufloAvailable'
import { ACTIVITY_LIMIT, activityChannel, appendActivityEvent } from './activityCache'

/** Each check starts Ruflo, which takes about a second of computing time. */
export const RUFLO_EVENTS_INTERVAL_MS = 30_000

export function useActivityStream(project: string | null | undefined) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['activity-feed', project],
    queryFn: () => listRecentEvents(project!, ACTIVITY_LIMIT),
    enabled: !!project,
    retry: false,
  })

  // Events that hooks store as Ruflo notes. Like Live Mode, this rests while the window is hidden,
  // and it ends with this view. The next check starts only after the last one is done.
  const { available: rufloAvailable } = useRufloAvailable()
  useQuery({
    queryKey: ['ruflo-events', project],
    queryFn: () => unwrap(commands.readRufloEvents(project!)),
    enabled: !!project && !isSshProject(project) && rufloAvailable,
    refetchInterval: query => query.state.error ? 10 * RUFLO_EVENTS_INTERVAL_MS : RUFLO_EVENTS_INTERVAL_MS,
    retry: false,
  })

  useEffect(() => {
    if (!project) return
    const pending = [
      listen<ActivityEvent>(activityChannel(project), event => {
        queryClient.setQueryData<ActivityEvent[]>(['activity-feed', project], old => appendActivityEvent(old, event.payload))
      }),
      listen<ActivityEvent>('workflow:activity', event => {
        if (event.payload.source === 'bd' || event.payload.source === 'beads') return
        queryClient.setQueryData<ActivityEvent[]>(['activity-feed', project], old => appendActivityEvent(old, event.payload))
      }),
    ]
    return () => {
      pending.forEach(listener => { void listener.then(unlisten => unlisten()).catch(() => {}) })
    }
  }, [project, queryClient])

  return query
}
