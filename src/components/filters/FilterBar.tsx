import { IconButton } from '../ui/IconButton'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { Tooltip } from '../ui/Tooltip'
import { onDemand } from '../onDemand'
import { useState, useEffect, useMemo, useRef, useDeferredValue, type ReactNode } from 'react'
import {
  parseFilterDimensions,
  detectDimensionGroups,
  hasActiveFilters,
  DUE_FILTER,
  OWN_FILTERS,
} from '../../lib/filterParser'
import { useAppState } from '../../contexts/HashStateContext'
import { useGroupConfig } from '../../hooks/useGroupConfig'
import { useActiveProject, useWorkspaceContext } from '../../hooks/useProject'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { useMarkAllSeen } from '../../hooks/useUnseen'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { isGitContextLabel, useGitViews } from '../../stores/moduleSettings'
import { PRIORITIES, priorityLabel } from '../../lib/priority'
import { DUE_GROUPS, DUE_GROUP_LABELS } from '../../lib/dueDate'
import { shortcutLabel } from '../../lib/shortcuts'
import { statusesInUse, statusLabel } from '../../lib/status'
import { summarizeActiveFilters } from '../../lib/usability/helpers'
import { openNewIssue } from '../../stores/newIssue'
import type { useTaskView } from '../../hooks/useTasks'
import { ColumnsMenu, FilterPill } from './FilterPill'
import { GroupByDropdown } from './GroupByDropdown'

const FiltersPopover = onDemand(async () => (await import('./FiltersPopover')).FiltersPopover)

type TaskView = ReturnType<typeof useTaskView>

const PRIORITY_OPTIONS = PRIORITIES.map(p => ({ value: String(p.value), label: priorityLabel(p.value) }))
const DUE_OPTIONS = DUE_GROUPS.map(value => ({ value, label: DUE_GROUP_LABELS[value] }))
const CLUSTER_CHIP_CLASS = 'bg-(--color-surface-hi) text-(--color-fg-muted) border-(--color-border)'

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
  const isViewOnly = useIsIssueViewOnly(project)

  const workspaceScope = view.scopeApplied ? 'on' : 'off'
  const toggleWorkspaceScope = () => {
    setState({ workspaceScope: workspaceScope === 'on' ? 'off' : undefined })
  }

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

  const activeSecondaryDimCount = useMemo(() => {
    return Object.keys(activeFilters).filter(
      k => !OWN_FILTERS.has(k) &&
           Array.isArray(activeFilters[k]) && (activeFilters[k] as string[]).length > 0,
    ).length
  }, [activeFilters])

  return (
    <div className="flex-shrink-0 border-b border-(--color-border)">
      {/* Row A: Scope + Search + New issue (uniform --control-h height) */}
      <div className="flex items-center gap-(--space-inline) px-3 pt-2 pb-1">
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
              size="md"
              onClick={toggleWorkspaceScope}
              aria-pressed={workspaceScope === 'on'}
              className={[
                'shrink-0 gap-1.5 rounded-md px-2.5 text-xs',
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
          title={isViewOnly ? viewOnlyExplanation() : undefined}
          aria-description={isViewOnly ? viewOnlyExplanation() : undefined}
          onClick={() => openNewIssue(project)}
        >
          <Icon name="Plus" size="sm" />
        </IconButton>
      </div>

      {/* Row B: Compact filter controls */}
      <div className="flex flex-wrap items-center gap-1 px-3 pt-1 pb-2">
        <FilterPill
          label="Status"
          options={statusOptions}
          active={Array.isArray(activeFilters.status) ? activeFilters.status as string[] : []}
          onToggle={v => toggle('status', v)}
          counts={statusCounts}
        />

        <FilterPill
          label="Priority"
          options={PRIORITY_OPTIONS}
          active={Array.isArray(activeFilters.priority) ? activeFilters.priority as string[] : []}
          onToggle={v => toggle('priority', v)}
          counts={priorityCounts}
        />

        {(hasDueDates || activeDue.length > 0) && (
          <FilterPill label="Due" options={DUE_OPTIONS} active={activeDue} onToggle={v => toggle(DUE_FILTER, v)} counts={dueCounts} />
        )}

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

            {filtersOpen && (
              <Popover.Content align="start" className="p-0">
                <FiltersPopover
                  groups={groups}
                  activeFilters={activeFilters}
                  allTasks={candidates}
                  onToggle={toggle}
                />
              </Popover.Content>
            )}
          </Popover.Root>
        )}

        {layout === 'board' ? <ColumnsMenu /> : <GroupByDropdown allTasks={projectTasks} visibleTasks={visible} />}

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
