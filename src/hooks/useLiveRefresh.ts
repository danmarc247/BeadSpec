import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getIssueRevision } from '../ipc'
import { isProjectDataQuery, refreshProjectData } from './projectInvalidation'
import { useLiveModeStore } from '../stores/liveModeStore'

/**
 * Periodically invalidates Beads and OpenSpec queries for the active project
 * while Live Mode is enabled. The issue list is only loaded when the issues changed. Pauses while the window is hidden, skips ticks
 * if a fetch is already in flight, and refreshes immediately on enable or
 * visibility resume.
 */
export function useLiveRefresh(activeProject?: string) {
  const queryClient = useQueryClient()
  const enabled = useLiveModeStore((s) => s.enabled)
  const intervalMs = useLiveModeStore((s) => s.intervalMs)
  const markSynced = useLiveModeStore((s) => s.markSynced)
  const setPausedHidden = useLiveModeStore((s) => s.setPausedHidden)

  const wasEnabledRef = useRef(enabled)

  useEffect(() => () => setPausedHidden(false), [setPausedHidden])

  useEffect(() => {
    const justEnabled = !wasEnabledRef.current && enabled
    wasEnabledRef.current = enabled

    if (!enabled || !activeProject) {
      setPausedHidden(false)
      return
    }

    let disposed = false
    let refreshInFlight = false
    let timerId: number | null = null

    const isProjectFetching = () =>
      queryClient.isFetching({
        predicate: (query) => isProjectDataQuery(activeProject, query.queryKey),
      }) > 0

    const triggerRefresh = () => {
      if (disposed || refreshInFlight || isProjectFetching()) return
      refreshInFlight = true
      void getIssueRevision(activeProject)
        .catch(() => 0)
        .then(revision => disposed ? undefined : refreshProjectData(queryClient, activeProject, revision))
        .then(() => {
          if (!disposed) markSynced()
        })
        .catch(() => {
          // Individual query hooks handle and surface their own errors.
        })
        .finally(() => {
          refreshInFlight = false
        })
    }

    const stopTimer = () => {
      if (timerId !== null) {
        window.clearInterval(timerId)
        timerId = null
      }
    }

    const startTimer = () => {
      stopTimer()
      timerId = window.setInterval(triggerRefresh, intervalMs)
    }

    const isHidden = () =>
      typeof document !== 'undefined' && document.visibilityState === 'hidden'

    const handleVisibilityChange = () => {
      if (isHidden()) {
        setPausedHidden(true)
        stopTimer()
      } else {
        setPausedHidden(false)
        triggerRefresh()
        startTimer()
      }
    }

    if (isHidden()) {
      setPausedHidden(true)
    } else {
      setPausedHidden(false)
      if (justEnabled) {
        triggerRefresh()
      }
      startTimer()
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    return () => {
      disposed = true
      stopTimer()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [activeProject, enabled, intervalMs, markSynced, queryClient, setPausedHidden])
}
