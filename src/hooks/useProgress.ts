import { useMemo, useRef } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import type { ProgressOverview } from '../bindings'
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
  const lastGoodRef = useRef<Date | null>(null)

  const query = useQuery<ProgressOverview, Error>({
    queryKey: ['progress', projectPath, todayKey],
    queryFn: async () => {
      const overview = await unwrap(commands.getProgressOverview(projectPath!, dayStarts))
      lastGoodRef.current = new Date()
      return overview
    },
    enabled: Boolean(projectPath),
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  })

  return {
    data: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    lastGoodAt: lastGoodRef.current,
    dayStarts,
    refetch: () => query.refetch(),
  }
}
