import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'

/** Where the changes and specs of a project are: in its own folder or in a store. */
export const usePlanningHome = (project: string) => useQuery({
  queryKey: ['openspec-home', project],
  queryFn: () => unwrap(commands.getPlanningHome(project)),
  retry: false,
})

/** The folder where the OpenSpec commands of a project run. */
export const usePlanningFolder = (project: string) => usePlanningHome(project).data?.home?.folder ?? project
