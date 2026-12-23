import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import type { FocusRequest, FocusTarget, FocusView } from '../bindings'
import { useToast } from '../components/ui/useToast'
import { useSettings } from '../contexts/SettingsContext'
import { useSetAppState } from '../contexts/HashStateContext'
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
  const setState = useSetAppState()
  const { openTask } = useOpenTask()
  const switchProject = useSwitchProject()
  const { toast } = useToast()
  const { followMcp } = useSettings().settings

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

  const latest = useRef({ show, followMcp })
  useEffect(() => { latest.current = { show, followMcp } })

  useEffect(() => {
    let waiting: FocusRequest | undefined
    let busy = false
    const work = async () => {
      busy = true
      while (waiting) {
        const request = waiting
        waiting = undefined
        try {
          // The person may have switched it off while the request waited.
          if (latest.current.followMcp) await latest.current.show(request)
        } catch (error) {
          console.error('[follow] failed:', error)
        }
        // The next request has to see the state that this one leaves behind.
        await new Promise<void>(resolve => { setTimeout(resolve) })
      }
      busy = false
    }
    const unlisten = listen<FocusRequest>('mcp_focus', ({ payload }) => {
      // Only the newest one waits: an agent that asks too often must not keep the window moving.
      waiting = payload
      if (!busy) void work()
    })
    return () => { void unlisten.then(stop => stop()) }
  }, [])
}
