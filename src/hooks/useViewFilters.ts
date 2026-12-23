import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  clearAll, createRowIndex, isFiltered, parseFilterState, serializeFilterState,
  type CountedOption, type FilterState, type ViewFilters,
} from '../lib/view-filters'
import { loadViewFilters, setViewFilters, useViewFilterStore } from '../stores/viewFilterStore'
import { useActiveProject } from './useProject'

const MINUTE = 60_000

/** Everything a view and its ViewFilterBar need. */
export interface ViewFiltersHandle<T> {
  definition: ViewFilters<T>
  state: FilterState
  /** The rows to show. */
  rows: T[]
  /** Number of rows before filtering. */
  total: number
  isFiltered: boolean
  options: (filterId: string) => CountedOption[]
  update: (change: (state: FilterState) => FilterState) => void
  /** Switch off the search and all filters, and put the focus in the search box. */
  clear: () => void
  searchRef: RefObject<HTMLInputElement | null>
}

/**
 * Filter the rows of a view and remember the filters for the active project.
 *
 * Pass all rows, before paging, and keep the same array between renders: a new one is
 * indexed again. `viewId` is the name in saved filters.
 */
export function useViewFilters<T>(viewId: string, definition: ViewFilters<T>, rows: readonly T[]): ViewFiltersHandle<T> {
  const project = useActiveProject() ?? ''
  const saved = useViewFilterStore(store => store.projects[project]?.[viewId])
  useEffect(() => { void loadViewFilters() }, [])

  const state = useMemo(() => parseFilterState(definition, saved), [definition, saved])
  const index = useMemo(() => createRowIndex(rows, definition), [rows, definition])

  // "Last hour" ends at another moment every minute.
  const [minute, setMinute] = useState(0)
  const isRelative = Object.values(state.dates).some(range => range.preset !== undefined)
  useEffect(() => {
    if (!isRelative) return
    const timer = setInterval(() => setMinute(count => count + 1), MINUTE)
    return () => clearInterval(timer)
  }, [isRelative])

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `minute` stands for the clock
  const visible = useMemo(() => index.filter(state, Date.now()), [index, state, minute])

  const update = useCallback((change: (state: FilterState) => FilterState) => {
    // From the store and not from this render, so that two quick changes both count.
    const current = useViewFilterStore.getState().projects[project]?.[viewId]
    setViewFilters(project, viewId, serializeFilterState(change(parseFilterState(definition, current))))
  }, [project, viewId, definition])

  const searchRef = useRef<HTMLInputElement>(null)
  const clear = useCallback(() => {
    update(clearAll)
    searchRef.current?.focus()
  }, [update])

  return {
    definition,
    state,
    rows: visible,
    total: rows.length,
    isFiltered: isFiltered(state),
    options: filterId => index.options(filterId, state, Date.now()),
    update,
    clear,
    searchRef,
  }
}
