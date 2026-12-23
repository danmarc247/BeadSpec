import { useMemo } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import type { ProgressOverview } from '../bindings'
import { useFeatureFlag } from '../contexts/SettingsContext'
import { buildLocalDayStarts } from '../lib/progress/measures'

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export interface UseProgressResult {
  data: ProgressOverview | undefined
  isLoading: boolean
  isFetching: boolean
  error: Error | null
  lastGoodAt: Date | null
  dayStarts: number[]
  refetch: () => Promise<unknown>
}

export function useProgress(projectPath: string | null | undefined): UseProgressResult {
  const todayKey = localDateKey(new Date())
  const dayStarts = useMemo(() => buildLocalDayStarts(new Date()), [todayKey])

  const includePlans = useFeatureFlag('openspec')

  const query = useQuery<ProgressOverview, Error>({
    queryKey: ['progress', projectPath, todayKey, includePlans],
    queryFn: async () => unwrap(commands.getProgressOverview(projectPath!, dayStarts, includePlans)),
    enabled: Boolean(projectPath),
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  })

  const lastGoodAt = useMemo(
    () => (query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt) : null),
    [query.dataUpdatedAt],
  )

  return {
    data: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    lastGoodAt,
    dayStarts,
    refetch: () => query.refetch(),
  }
}
