import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import type {
  ProgressFilterState,
  ProgressSortKey,
  ProgressStateFilter,
} from '../../lib/progress/filterPieces'
import { hasActiveFilters } from '../../lib/progress/filterPieces'
import type { ProgressPeriod } from '../../lib/progress/measures'

interface ProgressFiltersProps {
  filters: ProgressFilterState
  onChange: (next: ProgressFilterState) => void
  onClearAll: () => void
  availableAreas: readonly string[]
  shownCount: number
  totalCount: number
  noun: string
}

const PERIODS: readonly ProgressPeriod[] = [7, 30, 90]

const STATE_OPTIONS: ReadonlyArray<{ id: ProgressStateFilter; label: string }> = [
  { id: 'active', label: 'In progress' },
  { id: 'stuck', label: 'Stuck' },
  { id: 'notstarted', label: 'Not started' },
  { id: 'closing', label: 'Ready to close' },
  { id: 'writing', label: 'Still being written' },
]

const SORT_OPTIONS: ReadonlyArray<{ id: ProgressSortKey; label: string }> = [
  { id: 'size', label: 'Size' },
  { id: 'active_first', label: 'Active first' },
  { id: 'least_complete', label: 'Least complete' },
  { id: 'most_stuck', label: 'Most stuck' },
  { id: 'name', label: 'Name' },
]

export function ProgressFilters({
  filters,
  onChange,
  onClearAll,
  availableAreas,
  shownCount,
  totalCount,
  noun,
}: ProgressFiltersProps) {
  const toggleState = (stateId: ProgressStateFilter) => {
    const next = filters.states.includes(stateId)
      ? filters.states.filter((s) => s !== stateId)
      : [...filters.states, stateId]
    onChange({ ...filters, states: next })
  }

  const toggleArea = (area: string) => {
    const next = filters.areas.includes(area)
      ? filters.areas.filter((a) => a !== area)
      : [...filters.areas, area]
    onChange({ ...filters, areas: next })
  }

  const filtered = hasActiveFilters(filters)
  const currentSortLabel = SORT_OPTIONS.find((o) => o.id === filters.sort)?.label ?? 'Size'

  return (
    <div
      className="flex flex-col gap-2 progress-print-hide"
      data-tour="progress-filters"
      role="search"
      aria-label="Filter progress"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Period segmented control */}
        <div
          role="group"
          aria-label="Movement period"
          className="inline-flex rounded-md border border-(--color-border-control) bg-(--color-bg) p-0.5"
        >
          {PERIODS.map((p) => {
            const active = filters.period === p
            return (
              <Button
                key={p}
                variant="ghost"
                size="xs"
                aria-pressed={active}
                onClick={() => onChange({ ...filters, period: p })}
                className={[
                  'h-auto rounded-sm border-0 px-2.5 py-1 text-xs font-medium',
                  active
                    ? 'bg-(--color-surface-hi) text-(--color-fg)'
                    : 'text-(--color-fg-muted) hover:text-(--color-fg)',
                ].join(' ')}
              >
                {p} days
              </Button>
            )
          })}
        </div>

        {/* Search input */}
        <div className="relative min-w-44 flex-1 @regular:max-w-56">
          <Icon
            name="Search"
            size="sm"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-(--color-fg-subtle)"
          />
          <input
            type="search"
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            placeholder="Find a plan"
            aria-label="Find a plan"
            className="h-(--control-h) w-full rounded-md border border-(--color-border-control) bg-(--color-bg) pl-8 pr-2.5 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) focus:border-(--color-accent)"
          />
        </div>

        {/* State picker */}
        <Popover.Root>
          <Popover.Trigger asChild>
            <Button
              variant="secondary"
              size="md"
              aria-pressed={filters.states.length > 0}
              trailingIcon={<Icon name="ChevronDown" size="sm" />}
            >
              State{filters.states.length > 0 ? ` (${filters.states.length})` : ''}
            </Button>
          </Popover.Trigger>
          <Popover.Content align="start" className="w-52 p-1.5">
            <div className="space-y-0.5" role="group" aria-label="Filter by state">
              {STATE_OPTIONS.map((opt) => {
                const checked = filters.states.includes(opt.id)
                return (
                  <label
                    key={opt.id}
                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-(--color-fg) hover:bg-(--color-surface-hi)"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleState(opt.id)}
                      className="rounded-sm accent-(--color-accent)"
                    />
                    <span>{opt.label}</span>
                  </label>
                )
              })}
            </div>
          </Popover.Content>
        </Popover.Root>

        {/* Area picker (hidden when no area: labels exist) */}
        {availableAreas.length > 0 && (
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button
                variant="secondary"
                size="md"
                aria-pressed={filters.areas.length > 0}
                trailingIcon={<Icon name="ChevronDown" size="sm" />}
              >
                Area{filters.areas.length > 0 ? ` (${filters.areas.length})` : ''}
              </Button>
            </Popover.Trigger>
            <Popover.Content align="start" className="max-h-60 w-52 overflow-y-auto p-1.5">
              <div className="space-y-0.5" role="group" aria-label="Filter by area">
                {availableAreas.map((area) => {
                  const checked = filters.areas.includes(area)
                  return (
                    <label
                      key={area}
                      className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-(--color-fg) hover:bg-(--color-surface-hi)"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleArea(area)}
                        className="rounded-sm accent-(--color-accent)"
                      />
                      <span className="truncate">{area}</span>
                    </label>
                  )
                })}
              </div>
            </Popover.Content>
          </Popover.Root>
        )}

        {/* Sort picker */}
        <Popover.Root>
          <Popover.Trigger asChild>
            <Button
              variant="secondary"
              size="md"
              trailingIcon={<Icon name="ChevronDown" size="sm" />}
            >
              Sort: {currentSortLabel}
            </Button>
          </Popover.Trigger>
          <Popover.Content align="start" className="w-44 p-1">
            {SORT_OPTIONS.map((opt) => (
              <Button
                key={opt.id}
                variant="ghost"
                size="sm"
                aria-pressed={filters.sort === opt.id}
                onClick={() => onChange({ ...filters, sort: opt.id })}
                className={[
                  'h-auto w-full justify-between rounded-sm px-2.5 py-1.5 text-left text-xs',
                  filters.sort === opt.id
                    ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg)'
                    : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
                ].join(' ')}
              >
                <span>{opt.label}</span>
                {filters.sort === opt.id && <Icon name="Check" size="sm" className="text-(--color-accent-text)" />}
              </Button>
            ))}
          </Popover.Content>
        </Popover.Root>

        <span className="ml-auto text-xs text-(--color-fg-subtle) tabular-nums">
          {shownCount} of {totalCount} {noun}
        </span>
      </div>

      {/* Removable active filter chips */}
      {filtered && (
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.search.trim() && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onChange({ ...filters, search: '' })}
              className="h-auto rounded-sm border-(--color-accent-border) bg-(--color-accent-subtle) px-2 py-0.5 text-xs text-(--color-fg)"
              trailingIcon={<Icon name="X" size="sm" />}
            >
              Name: {filters.search.trim()}
            </Button>
          )}
          {filters.states.map((st) => {
            const label = STATE_OPTIONS.find((o) => o.id === st)?.label ?? st
            return (
              <Button
                key={st}
                variant="secondary"
                size="xs"
                onClick={() => toggleState(st)}
                className="h-auto rounded-sm border-(--color-accent-border) bg-(--color-accent-subtle) px-2 py-0.5 text-xs text-(--color-fg)"
                trailingIcon={<Icon name="X" size="sm" />}
              >
                State: {label}
              </Button>
            )
          })}
          {filters.areas.map((area) => (
            <Button
              key={area}
              variant="secondary"
              size="xs"
              onClick={() => toggleArea(area)}
              className="h-auto rounded-sm border-(--color-accent-border) bg-(--color-accent-subtle) px-2 py-0.5 text-xs text-(--color-fg)"
              trailingIcon={<Icon name="X" size="sm" />}
            >
              Area: {area}
            </Button>
          ))}
          <Button variant="link" size="xs" onClick={onClearAll} className="ml-1 text-xs">
            Clear all
          </Button>
        </div>
      )}
    </div>
  )
}
