import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ToolActionKind, ToolActionResult, ToolsEnvironmentReport } from '../bindings'
import { inspectTools, runToolAction } from '../ipc'

export function toolsQueryKey(targetPath: string | null) {
  return ['tools-environment', targetPath ?? 'local'] as const
}

export function useToolsReport(targetPath: string | null) {
  const queryClient = useQueryClient()
  const key = toolsQueryKey(targetPath)

  const query = useQuery<ToolsEnvironmentReport, unknown>({
    queryKey: key,
    // Only "Check for updates" contacts the internet. After that, a new look keeps
    // comparing versions until the wizard closes and this entry is dropped.
    queryFn: () =>
      inspectTools(
        targetPath,
        queryClient.getQueryData<ToolsEnvironmentReport>(key)?.latest_checked ?? false,
      ),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })

  const checkForUpdates = useCallback(async () => {
    await queryClient.fetchQuery({
      queryKey: key,
      queryFn: () => inspectTools(targetPath, true),
      staleTime: 0,
    })
  }, [key, queryClient, targetPath])

  return {
    ...query,
    checkForUpdates,
  }
}

export interface RunToolActionVars {
  toolId: string
  action: ToolActionKind
  /** The command text the user agreed to. The backend refuses any other. */
  command: string
}

export function useRunToolAction(targetPath: string | null) {
  const queryClient = useQueryClient()
  const key = toolsQueryKey(targetPath)

  return useMutation<ToolActionResult, unknown, RunToolActionVars>({
    mutationFn: ({ toolId, action, command }) => runToolAction(targetPath, toolId, action, command),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key })
      void queryClient.invalidateQueries({ queryKey: ['gitnexus-status'] })
      void queryClient.invalidateQueries({ queryKey: ['gas-city'] })
    },
  })
}
