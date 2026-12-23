import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invalidateChangedTasks, invalidateProjectData } from './projectInvalidation'
import { getIssueRevision } from '../ipc'
import type { ProjectBackendStatus, TasksResponse } from '../bindings'

interface TasksChangedPayload {
  project: string
  task_ids: string[]
}

/** Read the highest cached issue revision we already have on screen for `project`. */
function cachedRevision(queryClient: ReturnType<typeof useQueryClient>, project: string): number | null {
  let highest: number | null = null
  for (const [, data] of queryClient.getQueriesData<TasksResponse>({ queryKey: ['tasks', project] })) {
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
    const refresh = (project: string) => {
      if (activeProject && project !== activeProject) return
      void invalidateProjectData(queryClient, project)
    }
    const refreshTasks = (project: string, taskIds: string[]) => {
      if (activeProject && project !== activeProject) return
      void invalidateChangedTasks(queryClient, project, taskIds)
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
          void invalidateProjectData(queryClient, project)
        }
      } catch {
        // Fall back to invalidation if the revision probe fails.
        void invalidateProjectData(queryClient, project)
      }
    }
    const listeners = [
      listen<TasksChangedPayload>('tasks_changed', event =>
        refreshTasks(event.payload.project, event.payload.task_ids ?? []),
      ),
      listen<{ project: string }>('task_list_changed', event => refresh(event.payload.project)),
      listen<ProjectBackendStatus>('project_backend_status_changed', event => {
        queryClient.setQueryData(['project-backend-status', event.payload.project_path], event.payload)
      }),
      listen('bd_not_found', () => console.warn('[BeadSpec] bd CLI not found — install Beads 1.3 or newer')),
      getCurrentWindow().onFocusChanged(event => {
        if (event.payload && activeProject) void checkFocusRevision(activeProject)
      }),
    ]
    return () => {
      listeners.forEach(listener => { void listener.then(unlisten => unlisten()).catch(() => {}) })
    }
  }, [queryClient, activeProject])
}
