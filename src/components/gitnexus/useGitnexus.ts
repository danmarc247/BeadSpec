import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listen } from '@tauri-apps/api/event'
import type { GitnexusAnalyzeProgress, GitnexusStatus } from '../../bindings'
import { getGitnexusStatus, runGitnexusAnalyze } from '../../ipc'
import { useToast } from '../ui/useToast'
import { clearSymbolCache } from '../task-detail/SymbolMentionMark'
import { asGitnexusError } from './errors'

export function useGitnexusStatus(project: string | null) {
  return useQuery({
    queryKey: ['gitnexus-status', project],
    queryFn: () => getGitnexusStatus(project!),
    enabled: !!project,
    retry: false,
    refetchInterval: query => (query.state.data?.analyzing ? 5_000 : 60_000),
  })
}

export function hasReadableIndex(status: GitnexusStatus | undefined): boolean {
  return status?.state === 'fresh' || status?.state === 'stale'
}

/** Start indexing. Progress arrives through the status query. */
export function useGitnexusAnalyze(project: string) {
  const client = useQueryClient()
  const { toast } = useToast()
  return useMutation({
    mutationFn: ({ rebuild }: { rebuild: boolean }) => runGitnexusAnalyze(project, rebuild),
    onError: error => { toast(asGitnexusError(error).message) },
    onSettled: () => client.invalidateQueries({ queryKey: ['gitnexus-status', project] }),
  })
}

/** Keep every GitNexus query in step with the index. Mount once per window. */
export function useGitnexusSync(project: string | null) {
  const client = useQueryClient()
  const { toast } = useToast()
  const indexedAt = useGitnexusStatus(project).data?.indexed_at

  useEffect(() => {
    if (project) clearSymbolCache(project)
  }, [project, indexedAt])

  useEffect(() => {
    if (!project) return
    const listening = listen<GitnexusAnalyzeProgress>('gitnexus_analyze_progress', ({ payload }) => {
      if (payload.project_path !== project) return
      if (payload.stage === 'finished') toast('Code index is ready')
      if (payload.stage === 'failed') toast(`Indexing failed: ${payload.error?.message ?? 'unknown error'}`)
      void client.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey[1] === project &&
          (payload.stage === 'started'
            ? queryKey[0] === 'gitnexus-status'
            : String(queryKey[0]).startsWith('gitnexus')),
      })
    })
    return () => { void listening.then(unlisten => unlisten()).catch(() => {}) }
    // `toast` only wraps a global store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, client])
}
