import { useEffect, useRef, useState } from 'react'
import type { ViewFiltersHandle } from '../../hooks/useViewFilters'
import {
  activeFilters, clearFilter, toggleChoice, withDateRange, withSearch, withSort, withYesNo,
  type DateFilter, type Filter,
} from '../../lib/view-filters'
import { loadSavedFilterViews } from '../../stores/viewFilterStore'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { countText } from './countText'
import { fieldClass } from './fieldClass'
import { FilterMenu, OptionList } from './FilterMenu'

/** Value of the option that switches a filter off. No real value starts with a null character. */
const ANY = '\0any'

/**
 * Search, filters, order and number of matches of a view. Put it above the list, and
 * NoMatches in place of the list when `view.rows` is empty but `view.total` is not.
 */
export function ViewFilterBar<T>({ view, className }: { view: ViewFiltersHandle<T>; className?: string }) {
  const { definition, state, total, update, searchRef } = view
  if (total === 0) return null
  const { noun, filters, sorts = [] } = definition

  return (
    <div data-tour="view-filters" className={cn('shrink-0 space-y-2 border-b border-(--color-border) px-5 py-2.5', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-0 max-w-md grow basis-48">
          <Icon name="Search" size="sm" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-(--color-fg-muted)" />
          <input
            ref={searchRef}
            type="text"
            aria-label={`Search ${noun[1]}`}
            placeholder={`Search ${noun[1]}…`}
            value={state.search}
            onChange={event => update(current => withSearch(current, event.target.value))}
            onKeyDown={event => {
              if (event.key !== 'Escape' || !state.search) return
              event.preventDefault()
              event.stopPropagation()
              update(current => withSearch(current, ''))
            }}
            className={cn(fieldClass, 'w-full pl-7')}
          />
        </div>
        {filters.map(filter => <FilterControl key={filter.id} view={view} filter={filter} />)}
        {sorts.length > 1 && <SortMenu view={view} />}
        <SavedViewsMenu view={view} />
      </div>
      <div className="flex min-h-6 flex-wrap items-center gap-1.5">
        <ResultCount view={view} />
        <Chips view={view} />
      </div>
    </div>
  )
}

function FilterControl<T>({ view, filter }: { view: ViewFiltersHandle<T>; filter: Filter<T> }) {
  const { state, total, options, update, searchRef } = view
  const { id, label } = filter
  const available = filter.kind === 'date' ? [] : options(id)
  const selected = filter.kind === 'choice'
    ? state.choices[id] ?? []
    : state.yesNo[id] === undefined ? [] : [state.yesNo[id] ? 'yes' : 'no']
  // A menu is only in the way when each of its options keeps every row, or none.
  const isShown = filter.kind === 'date' || selected.length > 0
    || available.some(({ count }) => count > 0 && count < total)

  // A menu can go away because of a choice in it, and the focus with it.
  const wasShown = useRef(isShown)
  useEffect(() => {
    if (wasShown.current && !isShown && document.activeElement === document.body) searchRef.current?.focus()
    wasShown.current = isShown
  }, [isShown, searchRef])

  if (!isShown) return null
  if (filter.kind === 'date') {
    return (
      <FilterMenu label={label} selected={state.dates[id] ? 1 : 0}>
        {close => <DateOptions view={view} filter={filter} close={close} />}
      </FilterMenu>
    )
  }

  if (filter.kind === 'choice' && !filter.single) {
    return (
      <FilterMenu label={label} selected={selected.length}>
        {() => (
          <OptionList
            multiple
            label={label}
            options={available}
            selected={selected}
            onSelect={value => update(current => toggleChoice(current, view.definition, id, value))}
          />
        )}
      </FilterMenu>
    )
  }

  const select = (value: string) => update(current => {
    if (value === ANY) return clearFilter(current, id)
    if (filter.kind === 'yes-no') return withYesNo(current, id, value === 'yes')
    return selected.includes(value) ? current : toggleChoice(current, view.definition, id, value)
  })
  return (
    <FilterMenu label={label} selected={selected.length}>
      {close => (
        <OptionList
          label={label}
          options={[{ value: ANY, label: 'Any' }, ...available]}
          selected={selected.length > 0 ? selected : [ANY]}
          onSelect={value => { select(value); close() }}
        />
      )}
    </FilterMenu>
  )
}

function DateOptions<T>({ view, filter, close }: { view: ViewFiltersHandle<T>; filter: DateFilter<T>; close: () => void }) {
  const { state, options, update } = view
  const { id, label, presets } = filter
  const range = state.dates[id]
  const { from, to } = range ?? {}
  const days = [
    { name: 'From', value: from, change: (day: string) => ({ from: day || undefined, to }) },
    { name: 'To', value: to, change: (day: string) => ({ from, to: day || undefined }) },
  ]

  return (
    <>
      <OptionList
        label={label}
        options={[{ value: ANY, label: 'Any time' }, ...options(id)]}
        selected={range ? [range.preset ?? ''] : [ANY]}
        onSelect={value => {
          const preset = presets.find(candidate => candidate === value)
          update(current => (preset ? withDateRange(current, id, { preset }) : clearFilter(current, id)))
          close()
        }}
      />
      <div className="mt-1 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 border-t border-(--color-border) p-2 text-xs text-(--color-fg)">
        {days.map(({ name, value, change }) => (
          <label key={name} className="col-span-2 grid grid-cols-subgrid items-center">
            {name}
            <input
              type="date"
              // Without it a fifth digit in the year empties the field.
              max="9999-12-31"
              value={value ?? ''}
              onChange={event => update(current => withDateRange(current, id, change(event.target.value)))}
              className={cn(fieldClass, 'min-w-0 scheme-dark in-data-[theme=light]:scheme-light')}
            />
          </label>
        ))}
      </div>
    </>
  )
}

function SortMenu<T>({ view }: { view: ViewFiltersHandle<T> }) {
  const sorts = view.definition.sorts ?? []
  const active = sorts.find(sort => sort.id === view.state.sort) ?? sorts[0]
  return (
    <FilterMenu label={`Sort: ${active.label}`} icon="ArrowUpDown">
      {close => (
        <OptionList
          label="Sort"
          options={sorts.map(({ id, label }) => ({ value: id, label }))}
          selected={[active.id]}
          onSelect={id => { view.update(current => withSort(current, id === sorts[0].id ? null : id)); close() }}
        />
      )}
    </FilterMenu>
  )
}

function SavedViewsMenu<T>({ view }: { view: ViewFiltersHandle<T> }) {
  const { savedViews, saveView, applyView, deleteView } = view
  const [name, setName] = useState('')

  const handleSave = (close: () => void) => {
    const trimmed = name.trim()
    if (!trimmed) return
    saveView(trimmed)
    setName('')
    close()
  }

  return (
    <FilterMenu label="Saved views" icon="Bookmark" selected={savedViews.length}>
      {close => <SavedViewsContent savedViews={savedViews} name={name} setName={setName} applyView={applyView} deleteView={deleteView} onSave={() => handleSave(close)} close={close} />}
    </FilterMenu>
  )
}

function SavedViewsContent({
  savedViews, name, setName, applyView, deleteView, onSave, close,
}: {
  savedViews: ViewFiltersHandle<unknown>['savedViews']
  name: string
  setName: (value: string) => void
  applyView: (id: string) => void
  deleteView: (id: string) => void
  onSave: () => void
  close: () => void
}) {
  useEffect(() => { void loadSavedFilterViews() }, [])
  return (
    <div className="w-60 space-y-2 p-2 text-xs text-(--color-fg)">
      {savedViews.length > 0 ? (
        <ul aria-label="Saved filter views" className="max-h-48 space-y-0.5 overflow-y-auto">
          {savedViews.map(saved => (
            <li key={saved.id} className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => { applyView(saved.id); close() }}
                className="h-7 min-w-0 flex-1 justify-start truncate px-2 font-normal text-(--color-fg)"
              >
                <span className="truncate">{saved.name}</span>
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={`Delete saved view ${saved.name}`}
                onClick={() => deleteView(saved.id)}
                className="h-7 w-7 shrink-0 p-0 text-(--color-fg-muted) hover:text-(--color-danger-fg)"
              >
                <Icon name="Trash2" size="sm" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 text-(--color-fg-muted)">No saved views yet.</p>
      )}
      <form
        className="flex items-center gap-1 border-t border-(--color-border) pt-2"
        onSubmit={event => { event.preventDefault(); onSave() }}
      >
        <input
          type="text"
          aria-label="Filter view name"
          placeholder="Save current view…"
          value={name}
          onChange={event => setName(event.target.value)}
          className={cn(fieldClass, 'min-w-0 flex-1')}
        />
        <Button type="submit" variant="primary" size="xs" disabled={!name.trim()}>Save</Button>
      </form>
    </div>
  )
}

/** Long enough that a screen reader is not interrupted by every key press. */
const ANNOUNCE_DELAY_MS = 500

function ResultCount<T>({ view }: { view: ViewFiltersHandle<T> }) {
  const { definition, state, rows, total, isFiltered } = view
  const text = countText(total, definition.noun, isFiltered ? rows.length : undefined)

  // Announce the result of the user's own changes, not every row that arrives by itself.
  const [announced, setAnnounced] = useState('')
  const latest = useRef(text)
  useEffect(() => { latest.current = text })
  const lastState = useRef(state)
  useEffect(() => {
    if (lastState.current === state) return
    const timer = setTimeout(() => {
      lastState.current = state
      setAnnounced(latest.current)
    }, ANNOUNCE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [state])

  return (
    <>
      <span aria-hidden className="mr-1 text-xs text-(--color-fg-muted) tabular-nums">{text}</span>
      <span role="status" className="sr-only">{announced}</span>
    </>
  )
}

function Chips<T>({ view }: { view: ViewFiltersHandle<T> }) {
  const { definition, state, isFiltered, update, clear, searchRef } = view
  const chips = activeFilters(definition, state)
  const listRef = useRef<HTMLUListElement>(null)

  // The button that had the focus is gone after a removal, so pass the focus on.
  const removedAt = useRef<number | null>(null)
  useEffect(() => {
    if (removedAt.current === null) return
    const buttons = listRef.current?.querySelectorAll('button') ?? []
    const next = buttons[Math.min(removedAt.current, buttons.length - 1)] ?? searchRef.current
    removedAt.current = null
    next?.focus()
  }, [state, searchRef])

  return (
    <>
      {chips.length > 0 && (
        <ul ref={listRef} aria-label="Active filters" className="contents">
          {chips.map(({ filterId, value, label, text }, i) => (
            <li key={`${filterId}:${value}`} className="min-w-0 max-w-full">
              <Button
                variant="secondary"
                size="xs"
                aria-label={`Remove filter ${label}: ${text}`}
                trailingIcon={<Icon name="X" size="sm" className="shrink-0" />}
                onClick={() => { removedAt.current = i; update(current => clearFilter(current, filterId, value)) }}
                className="h-6 max-w-full gap-1 rounded-full border-(--color-border-strong) pl-2.5 pr-1.5 font-normal hover:border-(--color-fg-muted)"
              >
                <span className="truncate"><span className="text-(--color-fg-muted)">{label}:</span> {text}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {isFiltered && (
        <Button variant="ghost" size="xs" onClick={clear} className="h-6 underline-offset-2 hover:underline">Clear all</Button>
      )}
    </>
  )
}
