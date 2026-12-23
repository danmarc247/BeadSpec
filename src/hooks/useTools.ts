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
    queryFn: () => inspectTools(targetPath, true),
    staleTime: 60_000,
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
}

export function useRunToolAction(targetPath: string | null) {
  const queryClient = useQueryClient()
  const key = toolsQueryKey(targetPath)

  return useMutation<ToolActionResult, unknown, RunToolActionVars>({
    mutationFn: ({ toolId, action }) => runToolAction(targetPath, toolId, action),
    onSuccess: (result) => {
      queryClient.setQueryData<ToolsEnvironmentReport>(key, (prev) => {
        if (!prev) return prev
        return {
          ...prev,
          tools: prev.tools.map((t) => {
            if (t.id !== result.tool_id) return t
            // Preserve previously known latest_version if post-action re-probe omitted it.
            const latestVersion = result.tool.latest_version ?? t.latest_version
            return {
              ...result.tool,
              latest_version: latestVersion,
              latest_check_error: result.tool.latest_check_error ?? t.latest_check_error,
            }
          }),
        }
      })
      void queryClient.invalidateQueries({ queryKey: key })
      void queryClient.invalidateQueries({ queryKey: ['gitnexus-status'] })
      void queryClient.invalidateQueries({ queryKey: ['gas-city'] })
    },
  })
}
