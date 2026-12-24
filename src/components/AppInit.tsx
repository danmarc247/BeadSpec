import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { useOpenTask } from '../hooks/useOpenTask'
import { openLastProject, restoreLastProject, useProjectStore } from '../hooks/useProject'
import { OPEN_ISSUE_EVENT, type OpenIssuePayload } from '../lib/quickCapture'
import { useToast } from './ui/useToast'
import { useFollowMcp } from '../hooks/useFollowMcp'
import { useVisits } from '../hooks/useUnseen'
import { useZoom } from '../hooks/useZoom'
import { offerSetup } from '../stores/onboarding'
import { loadPartsWhenIdle } from './onDemand'
import { holdPaletteKeys } from './actions/heldKeys'

export function AppInit() {
  useEffect(holdPaletteKeys, [])
  useZoom()
  useFollowMcp()
  useVisits()
  const { toast } = useToast()

  useEffect(() => {
    void restoreLastProject().then(path => path ? openLastProject(path) : undefined)
  }, [])

  // The first setup, for who has not used BeadSpec+ before.
  useEffect(() => { void offerSetup() }, [])

  // Views and dialogs that the first load leaves out.
  useEffect(loadPartsWhenIdle, [])

  // Listen for issues created via the Quick Capture window and show a toast.
  useEffect(() => {
    const unlisten = listen<{ id: string }>('quick-capture://issue-created', (event) => {
      toast(`Created ${event.payload.id}`)
    })
    return () => { unlisten.then(fn => fn()) }
  }, [toast])

  // A similar issue was chosen in the Quick Capture window.
  const { openTask } = useOpenTask()
  useEffect(() => {
    const unlisten = listen<OpenIssuePayload>(OPEN_ISSUE_EVENT, ({ payload }) => {
      if (payload.project === useProjectStore.getState().activeProject) openTask(payload.id, { pin: true })
    })
    return () => { unlisten.then(fn => fn()) }
  }, [openTask])

  return null
}
