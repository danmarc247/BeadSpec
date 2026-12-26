import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { collectChanges } from './changeCollector'
import { invalidateChangedTasks } from './projectInvalidation'
import { getIssueRevision } from '../ipc'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import type { ProjectBackendStatus, TasksResponse } from '../bindings'
import { issueListKey } from '../lib/issueCache'

interface TasksChangedPayload {
  project: string
  task_ids: string[]
}

/** Read the highest cached issue revision we already have on screen for `project`. */
function cachedRevision(queryClient: ReturnType<typeof useQueryClient>, project: string): number | null {
  let highest: number | null = null
  for (const [, data] of queryClient.getQueriesData<TasksResponse>({ queryKey: issueListKey(project) })) {
    if (data && typeof data.revision === 'number' && data.revision > 0) {
      highest = highest === null ? data.revision : Math.max(highest, data.revision)
    }
  }
  return highest
}

/** Journal events and focus reconcile all issue-derived views in this workspace. */
export function useTauriSync(activeProject?: string) {
  const queryClient = useQueryClient()
  const lastRevisionRef = useRef<{ project: string; revision: number } | null>(null)

  useEffect(() => {
    const changes = activeProject ? collectChanges(found => invalidateChangedTasks(queryClient, activeProject, found)) : null
    const refresh = (project: string, ids: string[]) => {
      if (changes && project === activeProject) changes.add(ids)
      // Another project is not on screen. Its lists are loaded when it is opened again.
      else void invalidateChangedTasks(queryClient, project, { ids: new Set(ids), everything: ids.length === 0 }, 'mark')
    }
    const checkFocusRevision = async (project: string) => {
      try {
        const current = await getIssueRevision(project)
        const known =
          cachedRevision(queryClient, project) ??
          (lastRevisionRef.current?.project === project
            ? lastRevisionRef.current.revision
            : null)
        lastRevisionRef.current = { project, revision: current }
        if (known === null || known !== current) {
          changes?.add([])
        }
      } catch {
        // Fall back to invalidation if the revision probe fails.
        changes?.add([])
      }
    }
    const onFocus = () => { if (activeProject) void checkFocusRevision(activeProject) }
    // A page in a browser has no window of the app and gets none of its events.
    const isBrowser = isWebCompanionBrowser()
    if (isBrowser) window.addEventListener('focus', onFocus)
    const listeners = isBrowser ? [] : [
      listen<TasksChangedPayload>('tasks_changed', event =>
        refresh(event.payload.project, event.payload.task_ids ?? []),
      ),
      listen<{ project: string }>('task_list_changed', event => refresh(event.payload.project, [])),
      listen<ProjectBackendStatus>('project_backend_status_changed', event => {
        queryClient.setQueryData(['project-backend-status', event.payload.project_path], event.payload)
      }),
      getCurrentWindow().onFocusChanged(event => { if (event.payload) onFocus() }),
    ]
    listeners.forEach(listener => { listener.catch(() => {}) })
    return () => {
      const missed = changes?.stop()
      if (missed && activeProject) void invalidateChangedTasks(queryClient, activeProject, missed, 'mark')
      window.removeEventListener('focus', onFocus)
      listeners.forEach(listener => { void listener.then(unlisten => unlisten()).catch(() => {}) })
    }
  }, [queryClient, activeProject])
}
