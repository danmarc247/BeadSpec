import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import type { FocusRequest, FocusTarget, FocusView } from '../bindings'
import { useToast } from '../components/ui/useToast'
import { useAppState } from '../contexts/HashStateContext'
import { errorMessage } from '../lib/errorMessage'
import type { AppView } from '../lib/hashState'
import { hasUnsavedDescriptions } from '../stores/descriptionDrafts'
import { useOpenTask } from './useOpenTask'
import { useProjectStore } from './useProject'
import { useSwitchProject } from './useSwitchProject'

const VIEWS: Record<FocusView, AppView> = {
  issues: 'all',
  focus: 'focus',
  ready: 'ready',
  progress: 'progress',
  openspec: 'changes',
  gas_city: 'gascity',
  code_flows: 'processes',
  activity: 'activity',
  health: 'health',
}

const nameOf = (target: FocusTarget) => {
  switch (target.kind) {
    case 'issue': return target.id
    case 'change': return target.name
    case 'view': return 'this view'
  }
}

/** Resolves when no project is being opened, as during the start of the app. */
function projectSettled(): Promise<void> {
  if (!useProjectStore.getState().connecting) return Promise.resolve()
  return new Promise(resolve => {
    const unsubscribe = useProjectStore.subscribe(({ connecting }) => {
      if (connecting) return
      unsubscribe()
      resolve()
    })
  })
}

/**
 * Shows what a coding agent asks for through beadspec-mcp. The backend sends these events
 * only while "Follow MCP context" is on, and only for projects the user knows.
 */
export function useFollowMcp() {
  const { setState } = useAppState()
  const { openTask } = useOpenTask()
  const switchProject = useSwitchProject()
  const { toast } = useToast()

  const show = async ({ project_path, target }: FocusRequest) => {
    await projectSettled()
    const current = useProjectStore.getState().activeProject
    if (current !== project_path) {
      // An agent must not make a question pop up while the user is typing.
      if (hasUnsavedDescriptions(current)) {
        toast(`An agent wants to open ${nameOf(target)} in another project. This project has an unsaved description, so it stays open.`)
        return
      }
      try {
        await switchProject(project_path)
      } catch (error) {
        toast(`An agent wanted to open ${nameOf(target)}, but its project did not open: ${errorMessage(error)}`)
        return
      }
    }
    switch (target.kind) {
      case 'issue': openTask(target.id); break
      case 'change': setState({ view: 'changes', openspec: { change: target.name } }); break
      case 'view': setState({ view: VIEWS[target.view] }); break
    }
    toast(`An agent opened ${nameOf(target)}`)
  }

  const latest = useRef(show)
  useEffect(() => { latest.current = show })

  useEffect(() => {
    let queue = Promise.resolve()
    const unlisten = listen<FocusRequest>('mcp_focus', ({ payload }) => {
      queue = queue
        .then(() => latest.current(payload))
        // The next request has to see the state that this one leaves behind.
        .then(() => new Promise<void>(resolve => { setTimeout(resolve) }))
        .catch(error => console.error('[follow] failed:', error))
    })
    return () => { void unlisten.then(stop => stop()) }
  }, [])
}
