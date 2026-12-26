import { useEffect } from 'react'
import { create } from 'zustand'
import { useQuery } from '@tanstack/react-query'
import { webSession } from '../lib/ipcTransport'
import { useActiveProject } from './useProject'

// Only controls that the companion supports opt into this permission. All other
// project commands remain locked, even when the operator has an editor link.
const useGrant = create<{ project: string | null }>(() => ({ project: null }))

export function useWebEditor(project: string | null) {
  return useGrant(grant => project !== null && grant.project === project)
}

/** The bridge owns this check. Do not put bearer tokens in query keys or persist grants. */
export function useCheckWebEditor(token: string, session: number) {
  const project = useActiveProject()
  const check = useQuery({
    queryKey: ['web-project-permission', project, session],
    queryFn: () => webSession(token).invoke<string>('webProjectPermission', { projectPath: project }),
    enabled: !!project && !!token,
    retry: false,
    gcTime: 0,
    staleTime: 0,
  })
  const granted = token && check.isSuccess && check.isFetchedAfterMount && check.data === 'normal' ? project : null
  useEffect(() => {
    useGrant.setState({ project: granted })
    return () => { useGrant.setState({ project: null }) }
  }, [granted])
}
