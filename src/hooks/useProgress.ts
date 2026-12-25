import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, replaceEqualDeep, useQuery } from '@tanstack/react-query'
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
  error: Error | null
  lastGoodAt: Date | null
  /** The time that the periods end at. */
  now: number
  refetch: () => Promise<unknown>
}

/**
 * Preserves the previous ProgressData reference when a refresh returns identical data
 * (ignoring per-request `elapsed_ms` and sub-tick `slotStarts` drift).
 */
export function shareProgressData(oldData: unknown, newData: unknown): unknown {
  if (!oldData || !newData || typeof oldData !== 'object' || typeof newData !== 'object') {
    return replaceEqualDeep(oldData, newData)
  }
  const prev = oldData as ProgressData
  const next = newData as ProgressData
  if (!Array.isArray(prev.slotStarts) || !Array.isArray(next.slotStarts)) {
    return replaceEqualDeep(oldData, newData)
  }
  const prevEnd = prev.slotStarts[prev.slotStarts.length - 1] ?? 0
  const nextEnd = next.slotStarts[next.slotStarts.length - 1] ?? 0
  const sameTimingWindow = Math.abs(nextEnd - prevEnd) < TICK_MS
  const prevComparable: ProgressData = {
    ...prev,
    elapsed_ms: next.elapsed_ms,
    ...(sameTimingWindow ? { slotStarts: next.slotStarts } : {}),
  }
  const merged = replaceEqualDeep(prevComparable, next)
  return merged === prevComparable ? prev : merged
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
    structuralSharing: shareProgressData,
  })

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(id)
  }, [])

  const { refetch } = query
  const returnsAt = query.data?.next_return_ms ?? null
  const isOutdated = returnsAt !== null && now >= returnsAt && query.error === null
  useEffect(() => {
    if (isOutdated) void refetch({ cancelRefetch: false })
  }, [isOutdated, refetch])

  // Only read `dataUpdatedAt` when showing a refresh-failure banner, so TanStack Query's
  // tracked properties do not re-render ProgressView on every no-op refresh.
  const errorUpdatedAt = query.error ? query.dataUpdatedAt : 0
  const lastGoodAt = useMemo(
    () => (errorUpdatedAt > 0 ? new Date(errorUpdatedAt) : null),
    [errorUpdatedAt],
  )

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    lastGoodAt,
    now,
    refetch,
  }
}
