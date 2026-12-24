import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import type { ProgressOverview } from '../bindings'
import { useFeatureFlag } from '../contexts/SettingsContext'
import { buildSlotStarts } from '../lib/progress/time'

/** How often the periods move on while the view is open. This only counts again. A request is
 * sent when work that was put off can go on, because its state comes from the backend. */
const TICK_MS = 30_000

/** The overview with the boundaries that its slots refer to. */
export interface ProgressData extends ProgressOverview {
  slotStarts: number[]
}

export interface UseProgressResult {
  data: ProgressData | undefined
  isLoading: boolean
  isFetching: boolean
  error: Error | null
  lastGoodAt: Date | null
  /** The time that the periods end at. */
  now: number
  refetch: () => Promise<unknown>
}

export function useProgress(projectPath: string | null | undefined): UseProgressResult {
  const includePlans = useFeatureFlag('openspec')

  const query = useQuery<ProgressData, Error>({
    queryKey: ['progress', projectPath, includePlans],
    queryFn: async () => {
      const slotStarts = buildSlotStarts(Date.now())
      const overview = await unwrap(commands.getProgressOverview(projectPath!, slotStarts, includePlans))
      return { ...overview, slotStarts }
    },
    enabled: Boolean(projectPath),
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  })

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const id = window.setInterval(tick, TICK_MS)
    return () => window.clearInterval(id)
  }, [query.dataUpdatedAt])

  const { refetch } = query
  const returnsAt = query.data?.next_return_ms ?? null
  const isOutdated = returnsAt !== null && now >= returnsAt && query.error === null
  useEffect(() => {
    if (isOutdated) void refetch({ cancelRefetch: false })
  }, [isOutdated, refetch])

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
    now,
    refetch: () => query.refetch(),
  }
}
