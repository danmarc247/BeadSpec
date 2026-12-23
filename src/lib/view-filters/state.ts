import { isDay, rangeText, type DatePreset, type DateRange } from './dates'
import { choiceLabel, type ViewFilters } from './definition'

/** What the user selected in one view. Filters that are off have no entry. */
export interface FilterState {
  search: string
  choices: Record<string, string[]>
  yesNo: Record<string, boolean>
  dates: Record<string, DateRange>
  /** Null is the first sort option of the view. */
  sort: string | null
}

/** Plain JSON with only what is set. */
export interface SavedFilterState {
  search?: string
  choices?: Record<string, string[]>
  yesNo?: Record<string, boolean>
  dates?: Record<string, DateRange>
  sort?: string
}

export const DEFAULT_STATE: FilterState = { search: '', choices: {}, yesNo: {}, dates: {}, sort: null }

function without<V>(record: Record<string, V>, id: string): Record<string, V> {
  const { [id]: _removed, ...rest } = record
  return rest
}

// ── Changing ──────────────────────────────────────────────────────────────────

export const withSearch = (state: FilterState, search: string): FilterState => ({ ...state, search })

export const withSort = (state: FilterState, sort: string | null): FilterState => ({ ...state, sort })

export function toggleChoice<T>(state: FilterState, { filters }: ViewFilters<T>, id: string, value: string): FilterState {
  const selected = state.choices[id] ?? []
  if (selected.includes(value)) return clearFilter(state, id, value)
  const single = filters.some(filter => filter.id === id && filter.kind === 'choice' && filter.single)
  return { ...state, choices: { ...state.choices, [id]: single ? [value] : [...selected, value] } }
}

/** Null means "any". */
export function withYesNo(state: FilterState, id: string, value: boolean | null): FilterState {
  return value === null ? clearFilter(state, id) : { ...state, yesNo: { ...state.yesNo, [id]: value } }
}

export function withDateRange(state: FilterState, id: string, range: DateRange): FilterState {
  const isSet = range.preset ?? range.from ?? range.to
  return isSet ? { ...state, dates: { ...state.dates, [id]: range } } : clearFilter(state, id)
}

/** Switch off one filter, or only one of its values. */
export function clearFilter(state: FilterState, id: string, value?: string): FilterState {
  const kept = value === undefined ? [] : (state.choices[id] ?? []).filter(selected => selected !== value)
  return {
    ...state,
    choices: kept.length > 0 ? { ...state.choices, [id]: kept } : without(state.choices, id),
    yesNo: without(state.yesNo, id),
    dates: without(state.dates, id),
  }
}

/** Switch off the search and every filter. The order of the list stays. */
export const clearAll = (state: FilterState): FilterState => ({ ...DEFAULT_STATE, sort: state.sort })

// ── Reading ───────────────────────────────────────────────────────────────────

/** Whether the search or a filter can hide rows. */
export function isFiltered({ search, choices, yesNo, dates }: FilterState): boolean {
  return search.trim() !== '' || [choices, yesNo, dates].some(record => Object.keys(record).length > 0)
}

export interface ActiveFilter {
  filterId: string
  /** The value to pass to `clearFilter`. */
  value: string
  label: string
  text: string
}

/** One entry per selected value, in the order of the view's filters. */
export function activeFilters<T>({ filters }: ViewFilters<T>, state: FilterState): ActiveFilter[] {
  return filters.flatMap((filter): ActiveFilter[] => {
    const { id: filterId, label } = filter
    if (filter.kind === 'choice') {
      return (state.choices[filterId] ?? []).map(value => ({ filterId, value, label, text: choiceLabel(filter, value) }))
    }
    if (filter.kind === 'yes-no') {
      const value = state.yesNo[filterId]
      return value === undefined ? [] : [{ filterId, value: value ? 'yes' : 'no', label, text: value ? filter.yes : filter.no }]
    }
    const range = state.dates[filterId]
    return range ? [{ filterId, value: range.preset ?? 'range', label, text: rangeText(range) }] : []
  })
}

// ── Saving ────────────────────────────────────────────────────────────────────

export function serializeFilterState(state: FilterState): SavedFilterState {
  const { search, choices, yesNo, dates, sort } = state
  const filled = (record: object) => Object.keys(record).length > 0
  return {
    ...(search && { search }),
    ...(filled(choices) && { choices }),
    ...(filled(yesNo) && { yesNo }),
    ...(filled(dates) && { dates }),
    ...(sort !== null && { sort }),
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

function parseRange(raw: unknown, presets: readonly DatePreset[]): DateRange {
  const { preset, from, to } = record(raw)
  const known = presets.find(candidate => candidate === preset)
  if (known) return { preset: known }
  return { ...(isDay(from) && { from }), ...(isDay(to) && { to }) }
}

/**
 * Read saved filters. They can be from an older version of the view or damaged, so
 * whatever does not fit the view is dropped. Without saved filters the view starts
 * with its own.
 */
export function parseFilterState<T>(definition: ViewFilters<T>, raw: unknown): FilterState {
  if (!isRecord(raw)) return startState(definition)
  const [choices, yesNo, dates] = [record(raw.choices), record(raw.yesNo), record(raw.dates)]

  let state = withSearch(DEFAULT_STATE, typeof raw.search === 'string' ? raw.search : '')
  if (definition.sorts?.some(sort => sort.id === raw.sort)) state = withSort(state, raw.sort as string)
  for (const filter of definition.filters) {
    const { id } = filter
    if (filter.kind === 'choice') {
      const saved = Array.isArray(choices[id]) ? choices[id] : []
      const values = [...new Set(saved.filter((value): value is string => typeof value === 'string'))]
      const allowed = filter.single ? values.slice(0, 1) : values
      if (allowed.length > 0) state = { ...state, choices: { ...state.choices, [id]: allowed } }
    } else if (filter.kind === 'yes-no') {
      const value = yesNo[id]
      if (typeof value === 'boolean') state = withYesNo(state, id, value)
    } else {
      state = withDateRange(state, id, parseRange(dates[id], filter.presets))
    }
  }
  return state
}

/** The filters of a view that the user has not changed yet. */
export function startState<T>(definition: ViewFilters<T>): FilterState {
  return definition.start ? parseFilterState(definition, definition.start) : DEFAULT_STATE
}
