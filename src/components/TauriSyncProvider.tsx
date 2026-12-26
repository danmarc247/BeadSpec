import { type ReactNode, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRunningCommands } from '../lib/runningCommands'
import { useToastStore } from '../stores/toasts'
import { useTauriSync } from '../hooks/useTauriSync'
import { useLiveRefresh } from '../hooks/useLiveRefresh'
import { useActiveProject } from '../hooks/useProject'

export function TauriSyncProvider({ children }: { children: ReactNode }) {
  const activeProject = useActiveProject()
  const client = useQueryClient()
  useEffect(() => useRunningCommands.subscribe((current, previous) => {
    if (current.lostAnswers === previous.lostAnswers) return
    // A write can affect several projects. Read the visible views again, never replay the write.
    void client.invalidateQueries()
    useToastStore.getState().add({
      key: 'uncertain-write',
      message: 'The result is unknown. Check what changed before trying again.',
      duration: 10_000,
    })
  }), [client])
  useTauriSync(activeProject ?? undefined)
  useLiveRefresh(activeProject ?? undefined)
  return <>{children}</>
}
