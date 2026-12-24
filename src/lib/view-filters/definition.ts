import type { DatePreset } from './dates'
import type { SavedFilterState } from './state'

/** A date as the app gets it: ISO text, or milliseconds since 1970. */
export type DateValue = string | number | null | undefined

interface FilterBase {
  /** Name in saved filters. Renaming it drops what people saved. */
  id: string
  label: string
}

export interface ChoiceFilter<T> extends FilterBase {
  kind: 'choice'
  /** The row's value, or all its values. Use '' and `optionLabel` to offer rows without a value. */
  value: (row: T) => string | readonly string[] | null | undefined
  /** Only one value at a time. By default several can be selected, and any of them matches. */
  single?: boolean
  /** Known values, shown first and in this order. Other values in the data follow by name. */
  options?: ReadonlyArray<{ value: string; label: string }>
  /** Text for values that are not in `options`. */
  optionLabel?: (value: string) => string
}

export interface YesNoFilter<T> extends FilterBase {
  kind: 'yes-no'
  value: (row: T) => boolean
  yes: string
  no: string
}

export interface DateFilter<T> extends FilterBase {
  kind: 'date'
  value: (row: T) => DateValue
  /** Quick ranges to offer next to a range of days. */
  presets: readonly DatePreset[]
}

export type Filter<T> = ChoiceFilter<T> | YesNoFilter<T> | DateFilter<T>

type SortKey = string | number | null | undefined

export interface SortOption<T> {
  id: string
  /** Includes the direction, such as "Newest first". */
  label: string
  /**
   * Rows without a value go last. Several values decide in turn: the second counts for rows with
   * the same first one. Leave out to keep the order of the data.
   */
  by?: (row: T) => SortKey | readonly SortKey[]
  descending?: boolean
}

/** One and several, such as ['event', 'events']. */
export type Noun = readonly [one: string, several: string]

/** What a view offers. Create it once, outside the component, with `defineFilters`. */
export interface ViewFilters<T> {
  /** What the rows are called. */
  noun: Noun
  /** Texts to search. */
  text: (row: T) => ReadonlyArray<string | null | undefined>
  filters: ReadonlyArray<Filter<T>>
  /** The first is the default. */
  sorts?: ReadonlyArray<SortOption<T>>
  /** Filters that are on until the user changes them. */
  start?: SavedFilterState
}

export function defineFilters<T>(definition: ViewFilters<T>): ViewFilters<T> {
  const ids = definition.filters.map(filter => filter.id)
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i)
  if (repeated !== undefined) throw new Error(`Two filters have the id "${repeated}"`)
  return definition
}

export function choiceLabel<T>(filter: ChoiceFilter<T>, value: string): string {
  return filter.options?.find(option => option.value === value)?.label ?? filter.optionLabel?.(value) ?? value
}
