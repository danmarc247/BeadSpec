import { ReactNode } from 'react'
import { useTauriSync } from '../hooks/useTauriSync'
import { useLiveRefresh } from '../hooks/useLiveRefresh'
import { useActiveProject } from '../hooks/useProject'

export function TauriSyncProvider({ children }: { children: ReactNode }) {
  const activeProject = useActiveProject()
  useTauriSync(activeProject ?? undefined)
  useLiveRefresh(activeProject ?? undefined)
  return <>{children}</>
}
