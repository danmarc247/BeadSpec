import type { PieceFigures } from './measures'
import { DEFAULT_PERIOD, type ProgressPeriod } from './time'

export type ProgressStateFilter = 'stuck' | 'active' | 'notstarted' | 'closing' | 'writing'

export type ProgressSortKey = 'size' | 'active_first' | 'least_complete' | 'most_stuck' | 'name'

export interface ProgressFilterState {
  period: ProgressPeriod
  search: string
  states: ProgressStateFilter[]
  areas: string[]
  sort: ProgressSortKey
}

export const DEFAULT_PROGRESS_FILTERS: ProgressFilterState = {
  period: DEFAULT_PERIOD,
  search: '',
  states: [],
  areas: [],
  sort: 'size',
}

export function hasActiveFilters(filters: ProgressFilterState): boolean {
  return (
    filters.search.trim().length > 0 ||
    filters.states.length > 0 ||
    filters.areas.length > 0
  )
}

export function matchesStateFilter(fig: PieceFigures, state: ProgressStateFilter): boolean {
  switch (state) {
    case 'stuck':
      return fig.counts.stuck > 0 || fig.stage === 'stuck'
    case 'active':
      return fig.hasActiveWork
    case 'notstarted':
      return fig.stage === 'notstarted'
    case 'closing':
      return fig.stage === 'closing'
    case 'writing':
      return fig.stage === 'writing'
  }
}

export function filterPieces(
  figures: readonly PieceFigures[],
  filters: ProgressFilterState,
): PieceFigures[] {
  const needle = filters.search.trim().toLowerCase()

  return figures.filter((fig) => {
    if (needle) {
      const hay = `${fig.piece.title} ${fig.piece.slug ?? ''}`.toLowerCase()
      if (!hay.includes(needle)) return false
    }
    if (filters.states.length > 0) {
      if (!filters.states.some((st) => matchesStateFilter(fig, st))) return false
    }
    if (filters.areas.length > 0) {
      if (!filters.areas.some((area) => fig.piece.areas.includes(area))) return false
    }
    return true
  })
}

export function sortPieces(
  figures: readonly PieceFigures[],
  sort: ProgressSortKey,
): PieceFigures[] {
  const out = [...figures]
  out.sort((a, b) => {
    switch (sort) {
      case 'size':
        return (
          b.unit.total - a.unit.total ||
          b.counts.active - a.counts.active ||
          a.piece.title.localeCompare(b.piece.title)
        )
      case 'active_first':
        return (
          Number(b.hasActiveWork) - Number(a.hasActiveWork) ||
          b.counts.active - a.counts.active ||
          b.unit.total - a.unit.total ||
          a.piece.title.localeCompare(b.piece.title)
        )
      case 'least_complete': {
        const aPct = a.basis === null ? 101 : a.pct
        const bPct = b.basis === null ? 101 : b.pct
        return aPct - bPct || b.unit.total - a.unit.total || a.piece.title.localeCompare(b.piece.title)
      }
      case 'most_stuck':
        return (
          b.counts.stuck - a.counts.stuck ||
          b.unit.total - a.unit.total ||
          a.piece.title.localeCompare(b.piece.title)
        )
      case 'name':
        return a.piece.title.localeCompare(b.piece.title)
    }
  })
  return out
}

export function collectAreas(figures: readonly PieceFigures[]): string[] {
  const set = new Set<string>()
  for (const fig of figures) {
    for (const area of fig.piece.areas) {
      set.add(area)
    }
  }
  return [...set].sort()
}
