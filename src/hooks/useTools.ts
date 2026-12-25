import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { AppRelease, ConfirmedAction, LatestCheck, ProjectToolPins, ToolActionResult, ToolsEnvironmentReport } from '../bindings'
import { checkAppRelease, inspectTools, readProjectToolPins, runToolAction } from '../ipc'
import { useToolUpdatesStore } from '../stores/toolUpdatesStore'

export function toolsQueryKey(targetPath: string | null) {
  return ['tools-environment', targetPath ?? 'local'] as const
}

export const APP_RELEASE_KEY = ['app-release'] as const

/** Every look goes through here, so that the count at Tools & Updates agrees with the page. */
export async function lookAtTools(targetPath: string | null, check: LatestCheck): Promise<ToolsEnvironmentReport> {
  const report = await inspectTools(targetPath, check)
  useToolUpdatesStore.getState().recordTools(targetPath, report)
  return report
}

export async function lookAtRelease(check: LatestCheck): Promise<AppRelease> {
  const release = await checkAppRelease(check)
  useToolUpdatesStore.getState().recordRelease(release)
  return release
}

export function useToolsReport(targetPath: string | null) {
  const queryClient = useQueryClient()
  const key = toolsQueryKey(targetPath)

  const query = useQuery<ToolsEnvironmentReport, unknown>({
    queryKey: key,
    // Versions from the last check are shown again. Only "Check for updates" and the
    // automatic check contact the internet.
    queryFn: () => lookAtTools(targetPath, 'known'),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })

  const checkForUpdates = useCallback(async () => {
    await Promise.all([
      queryClient.fetchQuery({ queryKey: key, queryFn: () => lookAtTools(targetPath, 'now'), staleTime: 0 }),
      queryClient.fetchQuery({ queryKey: APP_RELEASE_KEY, queryFn: () => lookAtRelease('now'), staleTime: 0 }),
    ])
  }, [key, queryClient, targetPath])

  return {
    ...query,
    checkForUpdates,
  }
}

export function useAppRelease() {
  return useQuery<AppRelease, unknown>({ queryKey: APP_RELEASE_KEY, queryFn: () => lookAtRelease('known'), staleTime: Infinity, retry: false })
}

const EMPTY_PINS: ProjectToolPins = { source_file: null, pins: [] }

export function useProjectToolPins(targetPath: string | null) {
  return useQuery<ProjectToolPins, unknown>({
    queryKey: ['project-tool-pins', targetPath ?? ''],
    enabled: Boolean(targetPath),
    queryFn: async () => {
      if (!targetPath) return EMPTY_PINS
      try {
        const result = await readProjectToolPins(targetPath)
        return result ?? EMPTY_PINS
      } catch {
        return EMPTY_PINS
      }
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  })
}

/** Looks again at everything that depends on which tools are there. */
export async function lookAgainAtTools(client: QueryClient, targetPath: string | null): Promise<void> {
  await Promise.allSettled([toolsQueryKey(targetPath), ['gitnexus-status'], ['gas-city'], ['ruflo-available'], ['ruflo-sessions']]
    .map(queryKey => client.invalidateQueries({ queryKey })))
}

export function useRefreshTools(targetPath: string | null) {
  const queryClient = useQueryClient()
  return useCallback(() => void lookAgainAtTools(queryClient, targetPath), [queryClient, targetPath])
}

export function useRunToolAction(targetPath: string | null) {
  const refresh = useRefreshTools(targetPath)
  return useMutation<ToolActionResult, unknown, ConfirmedAction>({
    mutationFn: confirmed => runToolAction(targetPath, confirmed),
    onSettled: refresh,
  })
}
