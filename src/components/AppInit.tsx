import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { openLastProject, restoreLastProject } from '../hooks/useProject'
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

  return null
}
