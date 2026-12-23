import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TaskDetail } from '../bindings'
import { useToast } from '../components/ui/useToast'
import { invalidateProjectData } from './projectInvalidation'

/**
 * Edit one issue: show the change at once, save it, then refresh every list that
 * shows the issue. A failed save is undone and reported. Resolves to whether it saved.
 */
export function useTaskEdit(project: string, taskId: string) {
  const client = useQueryClient()
  const { toast } = useToast()

  return useCallback(async (
    field: string,
    change: (task: TaskDetail) => Partial<TaskDetail>,
    save: () => Promise<unknown>,
  ): Promise<boolean> => {
    const key = ['task', project, taskId]
    // A load already under way would overwrite the change with the old value.
    await client.cancelQueries({ queryKey: key })
    const previous = client.getQueryData<TaskDetail>(key)
    client.setQueryData<TaskDetail>(key, old => old && { ...old, ...change(old) })
    try {
      await save()
      return true
    } catch (err) {
      client.setQueryData(key, previous)
      toast(`Could not update the ${field}: ${String(err)}`)
      return false
    } finally {
      void invalidateProjectData(client, project)
    }
  }, [client, project, taskId, toast])
}
