import { presetLabel, rangeBounds, toTime, type DateRange } from './dates'
import {
  choiceLabel, type ChoiceFilter, type DateFilter, type Filter, type SortOption, type ViewFilters, type YesNoFilter,
} from './definition'
import type { FilterState } from './state'

export interface CountedOption {
  value: string
  label: string
  /** Rows with this value, whatever else is selected. */
  count: number
}

export interface RowIndex<T> {
  /** Matching rows in the selected order. */
  filter: (state: FilterState, now: number) => T[]
  /** Everything a filter offers, plus selected values that are no longer in the data. */
  options: (filterId: string, state: FilterState, now: number) => CountedOption[]
}

type RowTest = (row: number) => boolean

/** The values of one filter for all rows. */
interface Column {
  /** Null when the filter is off. */
  test: (state: FilterState, now: number) => RowTest | null
  options: (state: FilterState, now: number) => CountedOption[]
}

/** Lower case and without accents, so that "Zoe" finds "Zoë". */
export const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function lazy<V>(create: () => V): () => V {
  let made: { value: V } | undefined
  return () => (made ??= { value: create() }).value
}

function choiceColumn<T>(rows: readonly T[], filter: ChoiceFilter<T>): Column {
  const { id } = filter
  const values = lazy(() => rows.map((row): readonly string[] => {
    const own = filter.value(row) ?? []
    return typeof own === 'string' ? [own] : own.length > 1 ? [...new Set(own)] : own
  }))
  const available = lazy(() => {
    const counts = new Map<string, number>()
    for (const own of values()) for (const value of own) counts.set(value, (counts.get(value) ?? 0) + 1)
    const option = (value: string) => ({ value, label: choiceLabel(filter, value), count: counts.get(value) ?? 0 })
    const listed = new Set(filter.options?.map(({ value }) => value))
    const others = [...counts.keys()].filter(value => !listed.has(value)).map(option)
    return [...[...listed].map(option), ...others.sort((a, b) => collator.compare(a.label, b.label))]
  })
  const offered = lazy(() => new Set(available().map(({ value }) => value)))

  return {
    test(state) {
      const selected = state.choices[id]
      if (!selected) return null
      const wanted = new Set(selected)
      const own = values()
      return row => own[row].some(value => wanted.has(value))
    },
    options(state) {
      const gone = (state.choices[id] ?? []).filter(value => !offered().has(value))
      if (gone.length === 0) return available()
      return [...available(), ...gone.map(value => ({ value, label: choiceLabel(filter, value), count: 0 }))]
    },
  }
}

function yesNoColumn<T>(rows: readonly T[], { id, value, yes, no }: YesNoFilter<T>): Column {
  const values = lazy(() => rows.map(value))
  const options = lazy(() => {
    const count = values().filter(Boolean).length
    return [{ value: 'yes', label: yes, count }, { value: 'no', label: no, count: rows.length - count }]
  })
  return {
    test(state) {
      const wanted = state.yesNo[id]
      if (wanted === undefined) return null
      const own = values()
      return row => own[row] === wanted
    },
    options,
  }
}

function dateColumn<T>(rows: readonly T[], { id, value, presets }: DateFilter<T>): Column {
  const times = lazy(() => rows.map(row => toTime(value(row))))
  const inRange = (range: DateRange, now: number) => {
    const [start, end] = rangeBounds(range, now)
    return (time: number) => time >= start && time < end
  }
  return {
    test(state, now) {
      const range = state.dates[id]
      if (!range) return null
      const [own, matches] = [times(), inRange(range, now)]
      return row => matches(own[row])
    },
    options: (_state, now) => presets.map(preset => ({
      value: preset, label: presetLabel(preset), count: times().filter(inRange({ preset }, now)).length,
    })),
  }
}

function createColumn<T>(rows: readonly T[], filter: Filter<T>): Column {
  switch (filter.kind) {
    case 'choice': return choiceColumn(rows, filter)
    case 'yes-no': return yesNoColumn(rows, filter)
    case 'date': return dateColumn(rows, filter)
  }
}

/** Row numbers in the order of a sort option. */
function sortedOrder<T>(rows: readonly T[], option: SortOption<T> | undefined): number[] {
  const order = rows.map((_, i) => i)
  if (!option?.by) return order
  const { by } = option
  const keys = rows.map(row => [by(row)].flat())
  const direction = option.descending ? -1 : 1
  const isMissing = (key: unknown) => key === null || key === undefined || Number.isNaN(key)
  const compare = (x: unknown, y: unknown) => {
    if (isMissing(x) || isMissing(y)) return Number(isMissing(x)) - Number(isMissing(y))
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * direction
    return collator.compare(String(x), String(y)) * direction
  }
  return order.sort((a, b) => {
    for (let i = 0; i < keys[a].length; i++) {
      const result = compare(keys[a][i], keys[b][i])
      if (result !== 0) return result
    }
    return 0
  })
}

/**
 * Prepare rows for filtering. Each field is read, lowercased and sorted at most once per
 * index, when it is first needed. After that a key press costs one pass over the rows.
 */
export function createRowIndex<T>(rows: readonly T[], { text, filters, sorts = [] }: ViewFilters<T>): RowIndex<T> {
  const columns = new Map(filters.map(filter => [filter.id, createColumn(rows, filter)]))
  const texts = lazy(() => rows.map(row => text(row).filter(Boolean).join('\n')).map(fold))
  const orders = new Map<SortOption<T> | undefined, number[]>()

  return {
    filter(state, now) {
      const tests = [...columns.values()].flatMap(column => column.test(state, now) ?? [])
      const words = fold(state.search).split(/\s+/).filter(Boolean)
      if (words.length > 0) {
        const own = texts()
        tests.push(row => words.every(word => own[row].includes(word)))
      }

      const sort = sorts.find(option => option.id === state.sort) ?? sorts[0]
      const order = orders.get(sort) ?? sortedOrder(rows, sort)
      orders.set(sort, order)

      const matching: T[] = []
      for (const row of order) if (tests.every(test => test(row))) matching.push(rows[row])
      return matching
    },
    options: (filterId, state, now) => columns.get(filterId)?.options(state, now) ?? [],
  }
}
