import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject } from '../../hooks/useProject'
import { APP_RELEASE_KEY, lookAtRelease, lookAtTools, toolsQueryKey } from '../../hooks/useTools'
import { createToolNote } from '../../lib/notifications/note'
import { farBehindOf, isBelowMinSupported, updatesOf, type OutdatedTool, type ToolUpdate } from '../../lib/toolUpdates'
import { useNotificationStore } from '../../stores/notificationStore'
import { useSettingsWindow } from '../../stores/settingsWindow'
import { useToolUpdatesStore } from '../../stores/toolUpdatesStore'
import { openSettingsPage } from '../settings/SettingsDialog'
import { useToastStore } from '../../stores/toasts'

/** Leaves the first seconds after a start to the project. */
export const FIRST_LOOK_MS = 5_000
/** How often BeadSpec+ sees whether a day has passed. */
export const LOOK_EVERY_MS = 60 * 60_000
const FAR_BEHIND_TOAST_KEY = 'tools-far-behind'
const FAR_BEHIND_TOAST_MS = 10_000

function describeFarBehind(tools: OutdatedTool[], place: string): { message: string; detail: string } {
  if (tools.length === 1) {
    const [tool] = tools
    if (tool.minSupportedVersion && tool.installedVersion && isBelowMinSupported(tool.installedVersion, tool.minSupportedVersion)) {
      return {
        message: `${tool.name} ${tool.installedVersion} is too old for BeadSpec+`,
        detail: `Version ${tool.minSupportedVersion} or newer is required${place ? ` on ${place}` : ''}.`,
      }
    }
    const versions = tool.installedVersion && tool.latestVersion
      ? `Installed ${tool.installedVersion}, newest ${tool.latestVersion}`
      : tool.minSupportedVersion
        ? `Version ${tool.minSupportedVersion} or newer is required`
        : 'An update is available'
    return {
      message: `${tool.name} is far behind`,
      detail: place ? `${versions} on ${place}.` : `${versions}.`,
    }
  }
  const names = tools.map(tool => tool.name).join(', ')
  return {
    message: `${tools.length} tools are far behind`,
    detail: place ? `${names} on ${place}.` : `${names}.`,
  }
}

function notifyFarBehind(project: string, place: string, farBehind: OutdatedTool[], announcedUpdates: ToolUpdate[]) {
  const alreadyNamed = new Set(announcedUpdates.map(item => item.id))
  const unrecorded: ToolUpdate[] = farBehind
    .filter(tool => !alreadyNamed.has(tool.id))
    .map(tool => ({ id: tool.id, name: tool.name, version: tool.latestVersion ?? tool.minSupportedVersion ?? '' }))
    .filter(item => item.version.length > 0)
  if (unrecorded.length > 0) {
    useNotificationStore.getState().put(project, createToolNote(unrecorded, place, Date.now()))
  }
  if (useSettingsWindow.getState().page === 'Tools & Updates') return
  const { message, detail } = describeFarBehind(farBehind, place)
  useToastStore.getState().add({
    key: FAR_BEHIND_TOAST_KEY,
    message,
    detail,
    duration: FAR_BEHIND_TOAST_MS,
    action: { label: 'Tools & Updates', onClick: () => openSettingsPage('tools') },
  })
}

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
      const { app, announce, announceFarBehind } = useToolUpdatesStore.getState()
      const place = report?.environment_label ?? ''
      const found = [...app ? [app] : [], ...report ? updatesOf(report) : []]
      const news = announce(place, found)
      if (news.length > 0) useNotificationStore.getState().put(project, createToolNote(news, place, Date.now()))
      const farBehind = report ? announceFarBehind(place, farBehindOf(report)) : []
      if (farBehind.length > 0) notifyFarBehind(project, place, farBehind, news)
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
