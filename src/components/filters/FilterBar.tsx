import { IconButton } from '../ui/IconButton'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Menu, MenuItem } from '../ui/Menu'
import { Popover } from '../ui/Popover'
import { Tooltip } from '../ui/Tooltip'
import { useState, useEffect, useMemo, useRef, useDeferredValue, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  parseFilterDimensions,
  detectDimensionGroups,
  countsExcludingDim,
  hasActiveFilters,
  DUE_FILTER,
  OWN_FILTERS,
  type ActiveFilters,
  serializeGroupConfig,
  deserializeGroupConfig,
  type GroupConfig,
  type FilterDimension,
} from '../../lib/filterParser'
import { useAppState, useSetAppState } from '../../contexts/HashStateContext'
import { useGroupConfig } from '../../hooks/useGroupConfig'
import { BOARD_BY, BOARD_BY_LABELS } from '../../lib/board'
import { useActiveProject, useWorkspaceContext } from '../../hooks/useProject'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { useMarkAllSeen } from '../../hooks/useUnseen'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { VIEW_ONLY_EXPLANATION } from '../../lib/projectGovernance'
import { isGitContextLabel, useGitViews } from '../../stores/moduleSettings'
import type { Task } from '../../bindings'
import { DUE_GROUP_LABELS, DUE_GROUPS } from '../../lib/dueDate'
import { PRIORITIES, priorityLabel } from '../../lib/priority'
import { statusLabel, statusesInUse } from '../../lib/status'
import { shortcutLabel } from '../../lib/shortcuts'
import { summarizeActiveFilters } from '../../lib/usability/helpers'
import { useBoard } from '../../stores/board'
import { openNewIssue } from '../../stores/newIssue'
import type { TaskView } from '../../lib/taskView'

// ─── Structural label prefixes excluded from grouping sub-menu ────────────────
const STRUCTURAL_PREFIXES = new Set(['worker'])

const PRIORITY_OPTIONS = PRIORITIES.map(p => ({ value: String(p.value), label: priorityLabel(p.value) }))

const DUE_OPTIONS = DUE_GROUPS.map(value => ({ value, label: DUE_GROUP_LABELS[value] }))

// All label chips use the same neutral high-contrast token surface.
const CLUSTER_CHIP_CLASS = 'bg-(--color-surface-hi) text-(--color-fg-muted) border-(--color-border)'

// ─── GroupByDropdown ─────────────────────────────────────────────────────────

const GROUP_BY_FIELD_OPTIONS = [
  { value: 'field:status',    label: 'Status' },
  { value: 'field:priority',  label: 'Priority' },
  { value: 'field:assignee',  label: 'Assignee' },
  { value: 'field:task_type', label: 'Type' },
] as const

function getGroupByLabel(config: GroupConfig): string {
  if (config === null) return 'Group'
  if (config.type === 'field') {
    const opt = GROUP_BY_FIELD_OPTIONS.find(o => o.value === `field:${config.field}`)
    return opt?.label ?? 'Group'
  }
  if (config.type === 'label-prefix') return config.prefix
  return 'Group'
}

interface GroupByDropdownProps {
  allTasks: Task[]
  visibleTasks: Task[]
}

function GroupByDropdown({ allTasks, visibleTasks }: GroupByDropdownProps) {
  const [open, setOpen] = useState(false)
  const config = useGroupConfig()
  const isActive = config !== null

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="xs"
          className={[
            'gap-1 rounded-md px-2 py-1',
            isActive
              ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
              : 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)',
          ].join(' ')}
        >
          <Icon name="Group" size="sm" className="h-3 w-3" />
          <span>Group</span>
          {isActive && (
            <span className="rounded-sm bg-(--color-accent) px-1.5 text-2xs font-semibold leading-4 text-(--color-accent-fg)">
              {getGroupByLabel(config)}
            </span>
          )}
          <Icon
            name="ChevronDown"
            size="sm"
            className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </Button>
      </Popover.Trigger>

      <Popover.Content align="start" className="min-w-44 p-0">
        <GroupByOptions allTasks={allTasks} visibleTasks={visibleTasks} config={config} close={() => setOpen(false)} />
      </Popover.Content>
    </Popover.Root>
  )
}

/** What can be grouped by. Reads the labels of every issue, so it exists only while the menu is open. */
function GroupByOptions({ allTasks, visibleTasks, config, close }: GroupByDropdownProps & { config: GroupConfig; close: () => void }) {
  const setState = useSetAppState()

  // Derive all label-prefix options from allTasks; eligibility from visibleTasks
  const enableGitCodeViews = useGitViews()
  const allLabels = useMemo(
    () => allTasks.flatMap(t => enableGitCodeViews ? t.labels : t.labels.filter(l => !isGitContextLabel(l))),
    [allTasks, enableGitCodeViews],
  )
  const { dimensions: allDimensions } = useMemo(() => parseFilterDimensions(allLabels), [allLabels])
  const allLabelPrefixes = useMemo(
    () => allDimensions
      .filter(d => d.isStructured && !STRUCTURAL_PREFIXES.has(d.key))
      .map(d => d.key)
      .sort(),
    [allDimensions],
  )
  const visibleLabels = useMemo(
    () => visibleTasks.flatMap(t => enableGitCodeViews ? t.labels : t.labels.filter(l => !isGitContextLabel(l))),
    [visibleTasks, enableGitCodeViews],
  )
  const { dimensions: visibleDimensions } = useMemo(() => parseFilterDimensions(visibleLabels), [visibleLabels])
  const visibleLabelPrefixSet = useMemo(
    () => new Set(visibleDimensions.filter(d => d.isStructured && !STRUCTURAL_PREFIXES.has(d.key)).map(d => d.key)),
    [visibleDimensions],
  )

  // Per-option eligibility for field groupings
  const fieldEligibility = useMemo(() => {
    const hasAssignee = visibleTasks.some(t => t.assignee != null && t.assignee !== '')
    const taskTypes = new Set(visibleTasks.map(t => t.task_type).filter(Boolean))
    return {
      'field:status':    true,
      'field:priority':  true,
      'field:assignee':  hasAssignee,
      'field:task_type': taskTypes.size > 1,
    } as Record<string, boolean>
  }, [visibleTasks])

  const selectConfig = (next: GroupConfig) => {
    setState({ groupBy: serializeGroupConfig(next) })
    close()
  }

  return (
    <div className="py-1.5">
      {/* None option */}
      <Button
        variant="ghost"
        size="xs"
        onClick={() => selectConfig(null)}
        className={[
          'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
          config === null
            ? 'bg-(--color-accent-subtle) text-(--color-fg)'
            : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)',
        ].join(' ')}
      >
        <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${config === null ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)'}`}>
          {config === null && (
            <Icon name="Check" size="sm" className="h-2.5 w-2.5" />
          )}
        </span>
        <span>None</span>
      </Button>

      {/* Divider: By field */}
      <div className="mx-3 my-1 border-t border-(--color-border)" />
      <div className="px-3 pb-1">
        <span className="text-2xs font-medium text-(--color-fg-subtle)">By field</span>
      </div>
      {[...GROUP_BY_FIELD_OPTIONS].sort((a, b) => {
        const selA = config?.type === 'field' && `field:${config.field}` === a.value
        const selB = config?.type === 'field' && `field:${config.field}` === b.value
        const ea = (fieldEligibility[a.value] || selA) ? 0 : 1
        const eb = (fieldEligibility[b.value] || selB) ? 0 : 1
        return ea - eb
      }).map(opt => {
        const isSelected = config?.type === 'field' && `field:${config.field}` === opt.value
        const eligible = fieldEligibility[opt.value]
        const isDisabled = !eligible && !isSelected
        return (
          <Button
            key={opt.value}
            variant="ghost"
            size="xs"
            disabled={isDisabled}
            onClick={() => {
              if (isDisabled) return
              if (isSelected) selectConfig(null)
              else selectConfig(deserializeGroupConfig(opt.value) as GroupConfig)
            }}
            className={[
              'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
              isSelected
                ? 'bg-(--color-accent-subtle) text-(--color-fg)'
                : eligible
                  ? 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)'
                  : 'cursor-default text-(--color-fg-faint)',
            ].join(' ')}
          >
            <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${isSelected ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)'}`}>
              {isSelected && (
                <Icon name="Check" size="sm" className="h-2.5 w-2.5" />
              )}
            </span>
            <span>{opt.label}</span>
          </Button>
        )
      })}

      {/* Divider: By label prefix */}
      <div className="mx-3 my-1 border-t border-(--color-border)" />
      <div className="px-3 pb-1">
        <span className="text-2xs font-medium text-(--color-fg-subtle)">By label prefix</span>
      </div>
      {allLabelPrefixes.length === 0 ? (
        <div className="px-3 py-1.5 text-xs text-(--color-fg-faint)">
          No label prefixes found
        </div>
      ) : (
        [...allLabelPrefixes].sort((a, b) => {
          const selA = config?.type === 'label-prefix' && config.prefix === a
          const selB = config?.type === 'label-prefix' && config.prefix === b
          const ea = (visibleLabelPrefixSet.has(a) || selA) ? 0 : 1
          const eb = (visibleLabelPrefixSet.has(b) || selB) ? 0 : 1
          return ea - eb || a.localeCompare(b)
        }).map(prefix => {
          const isSelected = config?.type === 'label-prefix' && config.prefix === prefix
          const eligible = visibleLabelPrefixSet.has(prefix)
          const isDisabled = !eligible && !isSelected
          return (
            <Button
              key={prefix}
              variant="ghost"
              size="xs"
              disabled={isDisabled}
              onClick={() => {
                if (isDisabled) return
                if (isSelected) selectConfig(null)
                else selectConfig({ type: 'label-prefix', prefix })
              }}
              className={[
                'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
                isSelected
                  ? 'bg-(--color-accent-subtle) text-(--color-fg)'
                  : eligible
                    ? 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)'
                    : 'cursor-default text-(--color-fg-faint)',
              ].join(' ')}
            >
              <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${isSelected ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)'}`}>
                {isSelected && (
                  <Icon name="Check" size="sm" className="h-2.5 w-2.5" />
                )}
              </span>
              <span className="font-mono">{prefix}</span>
            </Button>
          )
        })
      )}
    </div>
  )
}

/** What the columns of the board stand for. It takes the place of the grouping, which a board has in its columns. */
function ColumnsMenu() {
  const [open, setOpen] = useState(false)
  const by = useBoard(state => state.by)
  const setBy = useBoard(state => state.setBy)
  const openspec = useFeatureFlag('openspec')
  return (
    <Menu
      open={open} onOpenChange={setOpen} label="Columns"
      trigger={
        <Button
          variant="secondary" size="xs" data-tour="board-columns-by"
          className="gap-1 rounded-md border-(--color-border) bg-(--color-surface-hi) px-2 py-1 text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)"
        >
          <Icon name="Columns3" size="sm" className="h-3 w-3" />
          <span>Columns: {BOARD_BY_LABELS[by]}</span>
          <Icon name="ChevronDown" size="sm" className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </Button>
      }
    >
      {BOARD_BY.filter(value => value !== 'plan' || openspec || by === 'plan').map(value => (
        <MenuItem key={value} checked={value === by} onSelect={() => setBy(value)}>{BOARD_BY_LABELS[value]}</MenuItem>
      ))}
    </Menu>
  )
}

// ─── FilterBar ────────────────────────────────────────────────────────────────

interface FilterBarProps {
  view: TaskView
  layout?: 'list' | 'board'
}

/** Keeps fast local input state and defers heavy filter updates via useDeferredValue. */
function SearchInput({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState(value)
  const lastCommittedRef = useRef(value)
  const onCommitRef = useRef(onCommit)
  useEffect(() => { onCommitRef.current = onCommit })

  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value
      setDraft(value)
    }
  }, [value])

  const deferred = useDeferredValue(draft)
  useEffect(() => {
    if (deferred !== lastCommittedRef.current) {
      lastCommittedRef.current = deferred
      onCommitRef.current(deferred)
    }
  }, [deferred])

  return (
    <div className="flex min-w-0 flex-1 items-center gap-(--space-inline) rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 py-1 transition-colors focus-within:border-(--color-accent-text)">
      <Icon name="Search" size="sm" className="h-3 w-3 shrink-0 text-(--color-fg-subtle)" />
      <input
        id="filter-search"
        placeholder="Search…"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-xs text-(--color-fg) placeholder:text-(--color-fg-subtle) outline-none"
      />
    </div>
  )
}

export function FilterBar({ view, layout = 'list' }: FilterBarProps) {
  const project = useActiveProject()
  const { state, setState } = useAppState()
  const { filters: activeFilters, candidates, projectTasks, visible, facets } = view
  const [filtersOpen, setFiltersOpen] = useState(false)
  const workspaceContext = useWorkspaceContext()
  const rufloEnabled = useFeatureFlag('ruflo')
  const enableGitCodeViews = useGitViews()
  const isViewOnly = useIsViewOnly(project)

  const workspaceScope = view.scopeApplied ? 'on' : 'off'
  const toggleWorkspaceScope = () => {
    setState({ workspaceScope: workspaceScope === 'on' ? 'off' : undefined })
  }

  // All possible label-prefix dimensions, whatever the scope and filters are
  const allLabels = useMemo(
    () => projectTasks.flatMap(t => enableGitCodeViews ? t.labels : t.labels.filter(l => !isGitContextLabel(l))),
    [projectTasks, enableGitCodeViews],
  )
  const { dimensions: rawDimensions } = useMemo(() => parseFilterDimensions(allLabels), [allLabels])
  const dimensions = useMemo(
    () => rufloEnabled ? rawDimensions : rawDimensions.filter(d => !d.key.toLowerCase().includes('ruflo')),
    [rawDimensions, rufloEnabled],
  )
  const groups = useMemo(() => detectDimensionGroups(dimensions), [dimensions])
  const statusOptions = useMemo(
    () => statusesInUse(projectTasks.map(t => t.status)).map(value => ({ value, label: statusLabel(value) })),
    [projectTasks],
  )
  const statusCounts = facets.status
  const priorityCounts = facets.priority
  const dueCounts = facets.due
  const activeDue = Array.isArray(activeFilters[DUE_FILTER]) ? activeFilters[DUE_FILTER] : []
  const hasDueDates = useMemo(() => projectTasks.some(t => t.due_at && t.status !== 'closed'), [projectTasks])

  const toggle = (dim: string, value: string) => {
    const raw = activeFilters[dim]
    const current: string[] = Array.isArray(raw) ? raw : []
    const next = current.includes(value)
      ? current.filter(v => v !== value)
      : [...current, value]
    const updated = { ...state.filters }
    if (next.length) updated[dim] = next
    else delete updated[dim]
    setState({ filters: updated })
  }

  const removeChip = (dim: string, value: string) => toggle(dim, value)
  const clearAll = () => setState({ filters: {}, changedOnly: undefined, ...(layout === 'list' && { groupBy: null }) })
  const groupByConfig = useGroupConfig()
  const isGrouped = layout === 'list' && groupByConfig !== null

  const searchValue = typeof activeFilters.search === 'string' ? activeFilters.search : ''

  // Secondary (label) active filters — for chips strip
  const secondaryActive = useMemo(() => {
    const chips: Array<{ dim: string; value: string }> = []
    for (const [dim, vals] of Object.entries(activeFilters)) {
      if (OWN_FILTERS.has(dim)) continue
      if (Array.isArray(vals)) {
        for (const v of vals) {
          chips.push({ dim, value: v })
        }
      }
    }
    return chips
  }, [activeFilters])

  // Count of active secondary filter dimensions (not values)
  const activeSecondaryDimCount = useMemo(() => {
    return Object.keys(activeFilters).filter(
      k => !OWN_FILTERS.has(k) &&
           Array.isArray(activeFilters[k]) && (activeFilters[k] as string[]).length > 0
    ).length
  }, [activeFilters])

  return (
    <div className="flex-shrink-0 border-b border-(--color-border)">
      {/* Row A: Scope + Search */}
      <div className="flex items-center gap-(--space-inline) px-3 pt-2 pb-1">
        {/* Workspace scope chip — leftmost, only shown for git projects when Git views are enabled */}
        {enableGitCodeViews && workspaceContext !== null && view.scopeUsable && (
          <Tooltip
            label="Workspace scope"
            description={workspaceScope === 'on'
              ? `Active: ${workspaceContext.label_worktree}, ${workspaceContext.label_repo}`
              : 'Off: all tasks are shown'
            }
          >
            <Button
              variant="secondary"
              size="xs"
              onClick={toggleWorkspaceScope}
              aria-pressed={workspaceScope === 'on'}
              className={[
                'shrink-0 gap-1 rounded-md px-2 py-1',
                workspaceScope === 'on'
                  ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
                  : 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-subtle) hover:text-(--color-fg)',
              ].join(' ')}
            >
              <Icon name="Crosshair" size="sm" className="h-3 w-3 shrink-0" />
              <span className={workspaceScope === 'off' ? 'line-through' : ''}>
                Workspace scope
              </span>
            </Button>
          </Tooltip>
        )}

        {/* Search */}
        <SearchInput
          value={searchValue}
          onCommit={next => {
            const updated = { ...state.filters }
            if (next) updated.search = next
            else delete updated.search
            setState({ filters: updated })
          }}
        />
        <IconButton
          label="New issue"
          shortcut={shortcutLabel('newIssue')}
          data-tour="new-issue-button"
          disabled={isViewOnly}
          title={isViewOnly ? VIEW_ONLY_EXPLANATION : undefined}
          aria-description={isViewOnly ? VIEW_ONLY_EXPLANATION : undefined}
          onClick={() => openNewIssue(project)}
        >
          <Icon name="Plus" size="sm" />
        </IconButton>
      </div>

      {/* Row B: Compact filter controls */}
      <div className="flex flex-wrap items-center gap-1 px-3 pt-1 pb-2">
        {/* Status */}
        <FilterPill
          label="Status"
          options={statusOptions}
          active={Array.isArray(activeFilters.status) ? activeFilters.status as string[] : []}
          onToggle={v => toggle('status', v)}
          counts={statusCounts}
        />

        {/* Priority */}
        <FilterPill
          label="Priority"
          options={PRIORITY_OPTIONS}
          active={Array.isArray(activeFilters.priority) ? activeFilters.priority as string[] : []}
          onToggle={v => toggle('priority', v)}
          counts={priorityCounts}
        />

        {/* Only of use where somebody works with due dates */}
        {(hasDueDates || activeDue.length > 0) && (
          <FilterPill label="Due" options={DUE_OPTIONS} active={activeDue} onToggle={v => toggle(DUE_FILTER, v)} counts={dueCounts} />
        )}

        {/* More filters button */}
        {dimensions.length > 0 && (
          <Popover.Root open={filtersOpen} onOpenChange={setFiltersOpen}>
            <Popover.Trigger asChild>
              <Button
                variant="secondary"
                size="xs"
                className={[
                  'gap-1 rounded-md px-2 py-1',
                  filtersOpen || activeSecondaryDimCount > 0
                    ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
                    : 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)',
                ].join(' ')}
              >
                <Icon name="ListFilter" size="sm" className="h-3 w-3" />
                <span>Filters</span>
                {activeSecondaryDimCount > 0 && (
                  <span className="rounded-sm bg-(--color-accent) px-1.5 text-2xs font-semibold leading-4 text-(--color-accent-fg)">
                    {activeSecondaryDimCount}
                  </span>
                )}
                <Icon
                  name="ChevronDown"
                  size="sm"
                  className={`h-3 w-3 transition-transform ${filtersOpen ? 'rotate-180' : ''}`}
                />
              </Button>
            </Popover.Trigger>

            <Popover.Content align="start" className="p-0">
              <FiltersPopover
                groups={groups}
                activeFilters={activeFilters}
                allTasks={candidates}
                onToggle={toggle}
              />
            </Popover.Content>
          </Popover.Root>
        )}

        {layout === 'board' ? <ColumnsMenu /> : <GroupByDropdown allTasks={projectTasks} visibleTasks={visible} />}

        {/* Clear all — shown if any filter or group is active */}
        {(hasActiveFilters(activeFilters) || isGrouped || state.changedOnly === 'on') && (() => {
          const filterSummary = summarizeActiveFilters(activeFilters)
          return (
            <Button
              variant="ghost"
              size="xs"
              aria-label="Clear"
              title={filterSummary.summary || 'Reset filters and grouping'}
              onClick={clearAll}
              className="ml-auto h-auto border-0 bg-transparent px-0 py-0 font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
            >
              <Icon name="X" size="sm" className="h-3 w-3" />
              {filterSummary.count > 0 ? `Clear (${filterSummary.count})` : 'Clear'}
            </Button>
          )
        })()}
      </div>

      {/* Row 2: Active chips strip for secondary filters */}
      {secondaryActive.length > 0 && (
        <div data-scroll-row className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden px-3 pb-2 scrollbar-none">
          {secondaryActive.map(({ dim, value }) => (
            <span
              key={`${dim}:${value}`}
              className={`inline-flex shrink-0 items-center gap-1 rounded-sm border px-2 py-0.5 text-xs ${CLUSTER_CHIP_CLASS}`}
            >
              <span className="text-(--color-fg-subtle)">{dim}:</span>
              <span className="max-w-32 truncate text-(--color-fg)">{value}</span>
              <IconButton
                label={`Remove ${dim}:${value}`}
                size="sm"
                onClick={() => removeChip(dim, value)}
                className="ml-0.5 h-5 w-5 shrink-0"
              >
                <Icon name="X" size="sm" className="h-2.5 w-2.5" />
              </IconButton>
            </span>
          ))}
        </div>
      )}

      <ListNotices view={view} />
    </div>
  )
}

/** Says what is kept out of the list, with the control that brings it back. */
function ListNotices({ view }: { view: TaskView }) {
  const { state, setState } = useAppState()
  const { hiddenByScope, systemCount, inRuns, changedCount } = view
  const showSystem = state.systemItems === 'on'
  const foldSteps = state.workflowSteps !== 'separate'
  const changedOnly = state.changedOnly === 'on'
  const markAllSeen = useMarkAllSeen()
  if (hiddenByScope === 0 && systemCount === 0 && inRuns.issues === 0 && changedCount === 0 && !changedOnly) return null

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-xs text-(--color-fg-subtle)">
      {(changedCount > 0 || changedOnly) && (
        <span data-tour="changed-issues" className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span role="status">{changedOnly ? 'Only issues that changed' : `${changedCount} changed since you last looked`}</span>
          <Button variant="link" size="xs" onClick={() => setState({ changedOnly: changedOnly ? undefined : 'on' })} className="h-auto p-0">
            {changedOnly ? 'Show all' : 'Show'}
          </Button>
          {changedCount > 0 && (
            <Button
              variant="link" size="xs" className="h-auto p-0"
              onClick={() => { setState({ changedOnly: undefined }); void markAllSeen() }}
            >
              Mark all as seen
            </Button>
          )}
        </span>
      )}
      {hiddenByScope > 0 && (
        <span role="status" className="flex items-center gap-1.5">
          {hiddenByScope} {hiddenByScope === 1 ? 'issue' : 'issues'} hidden by Workspace scope
          <Button variant="link" size="xs" onClick={() => setState({ workspaceScope: 'off' })} className="h-auto p-0">
            Show all
          </Button>
        </span>
      )}
      {inRuns.issues > 0 && (
        <NoticeSwitch
          checked={foldSteps}
          title="Shows the issues of each workflow run as one row. All counts include them"
          onClick={() => setState({ workflowSteps: foldSteps ? 'separate' : undefined })}
        >
          Fold {inRuns.runs.toLocaleString()} workflow {inRuns.runs === 1 ? 'run' : 'runs'} ({inRuns.issues.toLocaleString()} {inRuns.issues === 1 ? 'issue' : 'issues'})
        </NoticeSwitch>
      )}
      {systemCount > 0 && (
        <NoticeSwitch
          checked={showSystem}
          title="Gates, molecules, wisps, templates and other records Beads keeps for itself"
          onClick={() => setState({ systemItems: showSystem ? undefined : 'on' })}
        >
          Show system items ({systemCount})
        </NoticeSwitch>
      )}
    </div>
  )
}

function NoticeSwitch({ checked, title, onClick, children }: { checked: boolean; title: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="xs"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={onClick}
      className="h-auto gap-1.5 border-0 px-0 py-0 font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg)"
    >
      <span
        aria-hidden
        className={`relative h-3 w-5 flex-shrink-0 rounded-full transition-colors ${checked ? 'bg-(--color-accent)' : 'bg-(--color-border-strong)'}`}
      >
        <span className={`absolute left-0.5 top-0.5 h-2 w-2 rounded-full bg-(--color-bg) transition-transform ${checked ? 'translate-x-2' : ''}`} />
      </span>
      {children}
    </Button>
  )
}

// ─── Filters Popover ──────────────────────────────────────────────────────────

function dimSortKey(dim: FilterDimension, active: string[], counts: Record<string, number>): number {
  if (active.length > 0) return 0
  if (dim.values.some(v => (counts[v] ?? 0) > 0)) return 1
  return 2
}

function FiltersPopover({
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
  return (
    <div className="py-2 min-w-64 max-w-80 max-h-[70vh] overflow-y-auto">
      {groups.map((group, gi) => {
        // Enrich dims with counts and active values, then bucket-sort within each group
        const enriched = group.dimensions.map(dim => {
          const counts = countsExcludingDim(allTasks, activeFilters, dim.key)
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

const LONG_DIM_THRESHOLD = 40
const DIM_ROW_HEIGHT = 28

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
        {isActive && (
          <Icon name="Check" size="sm" className="h-2.5 w-2.5" />
        )}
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

  // Three-bucket sort: active first, then available (count > 0), then disabled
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

// ─── Core Filter Pill ─────────────────────────────────────────────────────────

interface PillOption { value: string; label: string }

function FilterPill({
  label, options, active, onToggle, counts,
}: {
  label: string
  options: PillOption[]
  active: string[]
  onToggle: (v: string) => void
  counts: Record<string, number>
}) {
  const [open, setOpen] = useState(false)

  const activeCount = active.length

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="xs"
          className={[
            'gap-1 rounded-md px-2 py-1',
            activeCount
              ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
              : 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)',
          ].join(' ')}
        >
          <span>{label}</span>
          {activeCount > 0 && (
            <span className="rounded-sm bg-(--color-accent) px-1.5 text-2xs font-semibold leading-4 text-(--color-accent-fg)">
              {activeCount}
            </span>
          )}
          <Icon
            name="ChevronDown"
            size="sm"
            className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </Button>
      </Popover.Trigger>

      <Popover.Content align="start" className="min-w-40 p-0">
        <div className="py-1.5">
          {options.map(opt => {
            const count = counts[opt.value] ?? 0
            const isActive = active.includes(opt.value)
            return (
              <Button
                key={opt.value}
                variant="ghost"
                size="xs"
                role="checkbox"
                aria-checked={isActive}
                onClick={() => onToggle(opt.value)}
                className={[
                  'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
                  isActive
                    ? 'bg-(--color-accent-subtle) text-(--color-fg)'
                    : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)',
                ].join(' ')}
              >
                <span className={[
                  'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border',
                  isActive ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)',
                ].join(' ')}>
                  {isActive && (
                    <Icon name="Check" size="sm" className="h-2.5 w-2.5" />
                  )}
                </span>
                <span className="flex-1 text-left">{opt.label}</span>
                <span className={`text-2xs tabular-nums ${count === 0 ? 'text-(--color-fg-faint)' : 'text-(--color-fg-subtle)'}`}>
                  {count}
                </span>
              </Button>
            )
          })}
        </div>
      </Popover.Content>
    </Popover.Root>
  )
}
