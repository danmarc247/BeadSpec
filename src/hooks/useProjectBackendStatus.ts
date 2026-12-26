import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enableProjectJournal, getProjectBackendStatus } from '../ipc'
import { invalidateProjectData } from './projectInvalidation'

const backendStatus = (project: string) => queryOptions({
  queryKey: ['project-backend-status', project],
  queryFn: () => getProjectBackendStatus(project),
  retry: false,
})

/** Whether the issues are on a shared server, as far as the app knows by now. Asks nothing itself. */
export function useIsSharedServer(project: string | null): boolean {
  return useQuery({ ...backendStatus(project ?? ''), enabled: false }).data?.shared_server ?? false
}

export function useProjectBackendStatus(project: string) {
  const client = useQueryClient()
  const status = useQuery(backendStatus(project))
  const enable = useMutation({
    mutationFn: () => enableProjectJournal(project),
    onSuccess: data => {
      client.setQueryData(['project-backend-status', project], data)
      void invalidateProjectData(client, project)
    },
  })
  return { status, enable }
}
