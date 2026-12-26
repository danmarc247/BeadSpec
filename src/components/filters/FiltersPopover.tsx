import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  countsPerDim,
  type ActiveFilters,
  type detectDimensionGroups,
  type FilterDimension,
} from '../../lib/filterParser'
import type { Task } from '../../bindings'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const LONG_DIM_THRESHOLD = 40
const DIM_ROW_HEIGHT = 28

function dimSortKey(dim: FilterDimension, active: string[], counts: Record<string, number>): number {
  if (active.length > 0) return 0
  if (dim.values.some(v => (counts[v] ?? 0) > 0)) return 1
  return 2
}

export function FiltersPopover({
  groups,
  activeFilters,
  allTasks,
  onToggle,
}: {
  groups: ReturnType<typeof detectDimensionGroups>
  activeFilters: ActiveFilters
  allTasks: Task[]
  onToggle: (dim: string, value: string) => void
}) {
  const countsByDim = useMemo(
    () => countsPerDim(allTasks, activeFilters, groups.flatMap(group => group.dimensions.map(dim => dim.key))),
    [groups, activeFilters, allTasks],
  )
  return (
    <div className="py-2 min-w-64 max-w-80 max-h-[70vh] overflow-y-auto">
      {groups.map((group, gi) => {
        const enriched = group.dimensions.map(dim => {
          const counts = countsByDim.get(dim.key) ?? {}
          const active = Array.isArray(activeFilters[dim.key]) ? (activeFilters[dim.key] as string[]) : []
          return { dim, counts, active }
        }).sort((a, b) => dimSortKey(a.dim, a.active, a.counts) - dimSortKey(b.dim, b.active, b.counts))

        return (
          <div key={group.name || `ungrouped-${gi}`}>
            {group.name && (
              <div className="px-3 pt-2 pb-1">
                <span className="text-2xs font-medium text-(--color-fg-subtle)">
                  {group.name}
                </span>
              </div>
            )}
            {enriched.map(({ dim, counts, active }) => (
              <DimSection
                key={dim.key}
                dim={dim}
                active={active}
                counts={counts}
                onToggle={v => onToggle(dim.key, v)}
              />
            ))}
            {gi < groups.length - 1 && group.name && (
              <div className="mx-3 my-1.5 border-t border-(--color-border)/60" />
            )}
          </div>
        )
      })}
    </div>
  )
}

function DimValueButton({
  val,
  count,
  isActive,
  onToggle,
}: {
  val: string
  count: number
  isActive: boolean
  onToggle: (v: string) => void
}) {
  const disabled = count === 0 && !isActive
  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={() => !disabled && onToggle(val)}
      disabled={disabled}
      className={[
        'h-auto w-full justify-start gap-2 rounded-none border-0 px-4 py-1 font-normal',
        disabled
          ? 'cursor-default text-(--color-fg-faint)'
          : isActive
            ? 'bg-(--color-accent-subtle) text-(--color-fg)'
            : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)',
      ].join(' ')}
    >
      <span className={[
        'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border transition-colors',
        isActive ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)',
      ].join(' ')}>
        {isActive && <Icon name="Check" size="sm" className="h-2.5 w-2.5" />}
      </span>
      <span className="flex-1 truncate text-left">{val}</span>
      <span className={`text-2xs tabular-nums ${count === 0 ? 'text-(--color-fg-faint)' : 'text-(--color-fg-subtle)'}`}>
        {count}
      </span>
    </Button>
  )
}

function VirtualDimValues({
  values,
  active,
  counts,
  onToggle,
}: {
  values: string[]
  active: string[]
  counts: Record<string, number>
  onToggle: (v: string) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: values.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => DIM_ROW_HEIGHT,
    initialRect: { width: 260, height: 240 },
    overscan: 6,
  })
  return (
    <div ref={scrollRef} className="max-h-60 overflow-y-auto">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map(row => {
          const val = values[row.index]
          return (
            <div
              key={val}
              style={{ position: 'absolute', top: row.start, left: 0, right: 0, height: row.size }}
            >
              <DimValueButton val={val} count={counts[val] ?? 0} isActive={active.includes(val)} onToggle={onToggle} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function DimSection({
  dim,
  active,
  counts,
  onToggle,
}: {
  dim: FilterDimension
  active: string[]
  counts: Record<string, number>
  onToggle: (v: string) => void
}) {
  const [expanded, setExpanded] = useState(active.length > 0)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (active.length > 0) setExpanded(true)
  }, [active.length])

  const totalCount = Object.values(counts).reduce((s, n) => s + n, 0)
  const allDisabled = dim.values.every(v => (counts[v] ?? 0) === 0 && !active.includes(v))

  const sortedValues = useMemo(() => {
    const activeSet = new Set(active)
    const needle = query.trim().toLowerCase()
    const matching = needle ? dim.values.filter(v => v.toLowerCase().includes(needle)) : dim.values
    return [
      ...matching.filter(v => activeSet.has(v)),
      ...matching.filter(v => !activeSet.has(v) && (counts[v] ?? 0) > 0),
      ...matching.filter(v => !activeSet.has(v) && (counts[v] ?? 0) === 0),
    ]
  }, [dim.values, active, counts, query])

  const isLong = dim.values.length > LONG_DIM_THRESHOLD

  return (
    <div>
      <Button
        variant="ghost"
        size="xs"
        onClick={() => !allDisabled && setExpanded(e => !e)}
        disabled={allDisabled}
        className={[
          'group h-auto w-full justify-between rounded-none border-0 px-3 py-1.5 font-normal',
          allDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-(--color-surface-hi)/40',
        ].join(' ')}
      >
        <div className="flex items-center gap-2">
          <span className={`text-xs font-medium capitalize ${allDisabled ? 'text-(--color-fg-faint)' : 'text-(--color-fg-muted)'}`}>
            {dim.key}
          </span>
          {active.length > 0 && (
            <span className="rounded-sm border border-(--color-accent-border) bg-(--color-accent-subtle) px-1.5 text-2xs leading-4 text-(--color-accent-text)">
              {active.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-2xs text-(--color-fg-subtle)">{totalCount}</span>
          <Icon
            name="ChevronDown"
            size="sm"
            className={`h-3 w-3 transition-all ${allDisabled ? 'text-(--color-fg-faint)' : 'text-(--color-fg-subtle) group-hover:text-(--color-fg-muted)'} ${expanded ? 'rotate-180' : ''}`}
          />
        </div>
      </Button>

      {expanded && !allDisabled && (
        <div className="pb-1">
          {isLong && (
            <div className="px-3 pb-1.5">
              <input
                type="search"
                aria-label={`Filter ${dim.key} values`}
                placeholder={`Filter ${dim.values.length} values…`}
                value={query}
                onChange={e => setQuery(e.target.value)}
                className="h-7 w-full rounded-sm border border-(--color-border-control) bg-(--color-bg) px-2 text-xs text-(--color-fg) placeholder:text-(--color-fg-subtle) outline-none focus:border-(--color-accent-text)"
              />
            </div>
          )}
          {sortedValues.length === 0 ? (
            <div className="px-4 py-1.5 text-xs text-(--color-fg-subtle)">No matching values</div>
          ) : sortedValues.length > LONG_DIM_THRESHOLD ? (
            <VirtualDimValues values={sortedValues} active={active} counts={counts} onToggle={onToggle} />
          ) : (
            sortedValues.map(val => (
              <DimValueButton key={val} val={val} count={counts[val] ?? 0} isActive={active.includes(val)} onToggle={onToggle} />
            ))
          )}
        </div>
      )}
    </div>
  )
}
