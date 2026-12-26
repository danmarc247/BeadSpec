import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { SearchResult } from '../bindings'
import { commands, unwrap } from '../ipc'

const NO_RESULTS: SearchResult[] = []

export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** The best matches in the project, found by the backend: a large project is never loaded for this. */
export function useIssueSearch(project: string | null, query: string) {
  const typed = query.trim()
  const settled = useDebounced(typed, 150)
  const enabled = project !== null && typed !== '' && settled !== ''
  const search = useQuery({
    queryKey: ['search', project, settled],
    queryFn: () => unwrap(commands.searchTasks(project!, settled)),
    enabled,
    staleTime: 5_000,
    // The list must not empty itself between two letters.
    placeholderData: (previous, query) => query?.queryKey[1] === project ? previous : undefined,
  })
  return {
    results: enabled ? search.data ?? NO_RESULTS : NO_RESULTS,
    searching: project !== null && typed !== '' && (typed !== settled || search.isFetching),
    error: enabled ? search.error : null,
  }
}
