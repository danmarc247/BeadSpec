import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject } from '../../hooks/useProject'
import { APP_RELEASE_KEY, lookAtRelease, lookAtTools, toolsQueryKey } from '../../hooks/useTools'
import { createToolNote } from '../../lib/notifications/note'
import { updatesOf } from '../../lib/toolUpdates'
import { useNotificationStore } from '../../stores/notificationStore'
import { useToolUpdatesStore } from '../../stores/toolUpdatesStore'

/** Leaves the first seconds after a start to the project. */
export const FIRST_LOOK_MS = 5_000
/** How often BeadSpec+ sees whether a day has passed. */
export const LOOK_EVERY_MS = 60 * 60_000

/**
 * The automatic check. It looks only at the computer of the open project, and stays silent
 * when something does not work: the next hour tries again.
 */
export function UpdateWatcher() {
  const { settings } = useSettings()
  const { autoCheckTools } = settings
  const tellUser = settings.notificationPrefs.enabled
  const project = useActiveProject()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!autoCheckTools) return
    let isCurrent = true
    const look = async () => {
      if (!useToolUpdatesStore.getState().isDue(project)) return
      const [report, release] = await Promise.all([
        lookAtTools(project, 'daily').catch(() => null),
        lookAtRelease('daily').catch(() => null),
      ])
      if (!isCurrent) return
      if (report) queryClient.setQueryData(toolsQueryKey(project), report)
      if (release) queryClient.setQueryData(APP_RELEASE_KEY, release)
      if (!project || !tellUser) return
      const { app, announce } = useToolUpdatesStore.getState()
      const found = [...app ? [app] : [], ...report ? updatesOf(report) : []]
      const news = announce(report?.environment_label ?? '', found)
      if (news.length > 0) useNotificationStore.getState().put(project, createToolNote(news, report?.environment_label ?? '', Date.now()))
    }
    const first = setTimeout(() => void look(), FIRST_LOOK_MS)
    const later = setInterval(() => void look(), LOOK_EVERY_MS)
    return () => {
      isCurrent = false
      clearTimeout(first)
      clearInterval(later)
    }
  }, [autoCheckTools, project, tellUser, queryClient])

  return null
}
