import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { openLastProject, restoreLastProject } from '../hooks/useProject'
import { useToast } from './ui/useToast'
import { useFollowMcp } from '../hooks/useFollowMcp'
import { useZoom } from '../hooks/useZoom'

export function AppInit() {
  useZoom()
  useFollowMcp()
  const { toast } = useToast()

  useEffect(() => {
    void restoreLastProject().then(path => path ? openLastProject(path) : undefined)
  }, [])

  // Listen for issues created via the Quick Capture window and show a toast.
  useEffect(() => {
    const unlisten = listen<{ id: string }>('quick-capture://issue-created', (event) => {
      toast(`Created ${event.payload.id}`)
    })
    return () => { unlisten.then(fn => fn()) }
  }, [toast])

  return null
}
