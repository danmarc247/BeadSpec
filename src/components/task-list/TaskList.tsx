import { memo, useRef, useState, useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Task } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useTasks } from '../../hooks/useTasks'
import { useWorkCosts } from '../../hooks/useWorkCosts'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import type { WorkCost } from '../../lib/workCosts'
import { useUnseenIssues } from '../../hooks/useUnseen'
import type { IssueNews } from '../../lib/unseen'
import { statusChange } from '../../lib/actions/issueActions'
import { activeTabId, areTabsAlone, useWorkspaceStore } from '../../stores/workspace'
import { useSelectedIds, useSelection } from '../../stores/selection'
import { ActionMenu } from '../actions/ActionMenu'
import { useCurrentIssue } from '../actions/uiState'
import { useShortcut } from '../shortcuts/useShortcut'
import { TaskListItem } from './TaskListItem'
import { RunRow } from './RunRow'
import { SelectBox } from './SelectBox'
import { StatusPill } from '../ui/StatusPill'
import { useGroupConfig } from '../../hooks/useGroupConfig'
import { groupTasks, type GroupedSection } from '../../lib/filterParser'
import { foldRuns, type RunMap, type WorkflowRun } from '../../lib/workflowRuns'
import { CORE_STATUSES } from '../../lib/status'
import type { ReadyNote } from '../../lib/taskView'
import { TaskLinkChip } from '../common/TaskLinkChip'
import { useDensity } from '../../contexts/DensityContext'
import type { Density } from '../../contexts/DensityContext'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'

const DENSITY_ROW_HEIGHT: Record<Density, number> = {
  compact:     54,
  default:     60,
  comfortable: 68,
}
/** The line under each row is part of its height. */
const ROW_BORDER = 1
const DENSITY_READY_HEIGHT: Record<Density, number> = {
  compact:     92,
  default:     100,
  comfortable: 112,
}

type SortField = 'priority' | 'status' | 'title' | 'updated_at'
type SortDir = 'asc' | 'desc'

// ─── VirtualListItem discriminated union ─────────────────────────────────────

export type VirtualListItem =
  | { type: 'header'; sectionKey: string; label: string; count: number; collapsed: boolean }
  | { type: 'run'; sectionKey: string; run: WorkflowRun; tasks: Task[]; isOpen: boolean; flatIndex: number }
  | { type: 'task'; sectionKey: string; task: Task; isStep: boolean; flatIndex: number }

/** An issue with several labels can be in several sections, so its id alone is not unique. */
function rowKey(item: VirtualListItem): string {
  if (item.type === 'header') return `header:${item.sectionKey}`
  return item.type === 'run' ? runKey(item.sectionKey, item.run.id) : `task:${item.sectionKey}:${item.task.id}`
}

/** A run has a row in every section that has one of its issues, and each opens on its own. */
const runKey = (sectionKey: string, runId: string) => `run:${sectionKey}:${runId}`

export function buildVirtualItems(
  sections: GroupedSection[],
  collapsed: Set<string>,
  runs: RunMap,
  isRunOpen: (key: string) => boolean,
): VirtualListItem[] {
  const items: VirtualListItem[] = []
  let flatIdx = 0
  for (const section of sections) {
    // Only emit header when there are multiple sections (i.e., grouping is active — label != '')
    // For the flat __all__ section, skip the header entirely.
    if (section.key !== '__all__') {
      items.push({
        type: 'header',
        sectionKey: section.key,
        label: section.label,
        count: section.tasks.length,
        collapsed: collapsed.has(section.key),
      })
    }
    if (!collapsed.has(section.key)) {
      const push = (task: Task, isStep: boolean) => items.push({ type: 'task', sectionKey: section.key, task, isStep, flatIndex: flatIdx++ })
      for (const row of foldRuns(section.tasks, runs)) {
        if ('task' in row) { push(row.task, false); continue }
        const isOpen = isRunOpen(runKey(section.key, row.run.id))
        items.push({ type: 'run', sectionKey: section.key, ...row, isOpen, flatIndex: flatIdx++ })
        if (isOpen) for (const task of row.tasks) push(task, true)
      }
    }
  }
  // For the flat __all__ case (no headers pushed), flatIdx is just linear
  return items
}

// ─── GroupHeaderRow component ─────────────────────────────────────────────────

interface GroupHeaderRowProps {
  label: string
  count: number
  collapsed: boolean
  onToggle: () => void
}

export function GroupHeaderRow({ label, count, collapsed, onToggle }: GroupHeaderRowProps) {
  return (
    <Button
      variant="ghost"
      size="md"
      onClick={onToggle}
      className="group h-full w-full justify-start gap-2 rounded-none border-0 border-b border-l-2 border-(--color-border)/80 border-l-neutral-700/60 bg-(--color-surface)/60 px-3 font-normal hover:bg-(--color-surface-hi)/60"
    >
      <Icon
        name="ChevronDown"
        size="sm"
        className={`h-3 w-3 text-(--color-fg-subtle) group-hover:text-(--color-fg-muted) flex-shrink-0 transition-transform ${collapsed ? '-rotate-90' : ''}`}
      />

      {/* Label */}
      <span className="text-xs font-semibold text-(--color-fg-muted) capitalize flex-1 text-left truncate">
        {label}
      </span>

      {/* Count badge */}
      <span className="text-2xs bg-(--color-surface-hi) text-(--color-fg-subtle) border border-(--color-border-strong)/50 rounded-full px-1.5 leading-4 flex-shrink-0 tabular-nums">
        {count}
      </span>

      {/* Hidden indicator */}
      {collapsed && count > 0 && (
        <span className="text-2xs text-(--color-fg-subtle) flex-shrink-0">
          ({count} hidden)
        </span>
      )}
    </Button>
  )
}

// ─── Reason shown under each row of the Ready view ───────────────────────────

function ReadyNoteRow({ taskId, note }: { taskId: string; note: ReadyNote }) {
  const [expanded, setExpanded] = useState(false)
  const { text, unblockedBy, unblocks } = note
  if (!text && unblockedBy.length === 0 && unblocks.length === 0) return null

  return (
    <div className="flex flex-col gap-1 bg-(--color-surface)/30 px-4 pb-2 pt-0.5 text-2xs leading-4 text-(--color-fg-subtle)">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {text && <span>{text}</span>}
        {unblockedBy.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5">
            Unblocked by:
            {unblockedBy.map(dep => (
              <TaskLinkChip key={dep.id} id={dep.id} title={dep.title} fromTaskId={taskId} />
            ))}
          </span>
        )}
        {unblocks.length > 0 && (
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            onClick={() => setExpanded(x => !x)}
            className="h-auto w-fit border-0 bg-transparent px-0 py-0 text-2xs font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
          >
            Unblocks {unblocks.length} {unblocks.length === 1 ? 'issue' : 'issues'}
            <Icon
              name="ChevronRight"
              size="sm"
              className={`h-2.5 w-2.5 transition-transform ${expanded ? 'rotate-90' : ''}`}
            />
          </Button>
        )}
      </div>
      {expanded && (
        <div className="flex flex-wrap items-start gap-1.5">
          {unblocks.map(dep => (
            <TaskLinkChip key={dep.id} id={dep.id} title={dep.title} fromTaskId={taskId} />
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Quick status menu (Space) ───────────────────────────────────────────────

function QuickStatusMenu({ onPick, onClose }: { onPick: (status: string) => void; onClose: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const menu = menuRef.current
    menu?.querySelector('button')?.focus()
    // Space opened the menu; while it is still held down it must not press the first button.
    const ignoreRepeat = (event: KeyboardEvent) => { if (event.repeat && event.key === ' ') event.preventDefault() }
    menu?.addEventListener('keydown', ignoreRepeat)
    return () => menu?.removeEventListener('keydown', ignoreRepeat)
  }, [])

  return (
    <div
      ref={menuRef}
      role="group"
      aria-label="Change status"
      className="absolute inset-0 bg-(--color-bg)/96 flex items-center gap-1.5 px-3 z-10"
    >
      {CORE_STATUSES.map(s => (
        <Button
          key={s}
          variant="ghost"
          size="xs"
          onClick={() => onPick(s)}
          className="h-auto border-0 p-0 hover:opacity-90 transition-opacity"
        >
          <StatusPill status={s} />
        </Button>
      ))}
      <Button
        variant="ghost"
        size="xs"
        onClick={onClose}
        className="ml-auto h-auto border-0 bg-transparent px-0 py-0 text-2xs font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
      >
        esc
      </Button>
    </div>
  )
}

// ─── One issue ───────────────────────────────────────────────────────────────

interface RowActions {
  click: (flatIndex: number, event: React.MouseEvent) => void
  pin: (task: Task) => void
  highlight: (row: { key: string; index: number }) => void
  openMenu: (taskId: string, point: { x: number; y: number }) => void
  toggleSelected: (issues: readonly Task[], key: string) => void
  toggleRun: (key: string) => void
  changeStatus: (task: Task, status: string) => void
  closeStatusMenu: () => void
}

interface TaskRowProps {
  task: Task
  itemKey: string
  flatIndex: number
  height: number
  /** Under the row of its workflow run. */
  isStep: boolean
  note?: ReadyNote
  cost?: WorkCost
  news?: IssueNews
  isActive: boolean
  isFocused: boolean
  isSelected: boolean
  hasStatusMenu: boolean
  actions: RowActions
}

/** Where the menu of a row opens. */
function menuPoint(event: React.MouseEvent) {
  event.preventDefault()
  // The menu key of a keyboard reports no useful place.
  const { left, bottom } = event.currentTarget.getBoundingClientRect()
  return event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: left + 24, y: bottom }
}

const TaskRow = memo(function TaskRow({ task, itemKey, flatIndex, height, isStep, note, cost, news, isActive, isFocused, isSelected, hasStatusMenu, actions }: TaskRowProps) {
  const highlight = () => actions.highlight({ key: itemKey, index: flatIndex })
  return (
    <div
      className={`group relative border-b border-(--color-border)/40 ${isStep ? 'ml-5 border-l border-l-(--color-border-strong)' : ''}`}
      onContextMenu={event => {
        highlight()
        actions.openMenu(task.id, menuPoint(event))
      }}
    >
      <div style={{ height }}>
        <TaskListItem
          task={task}
          provenance={task.worker_provenance
            ? { worker: task.worker_provenance.worker, firstLine: task.worker_provenance.notes_first_line }
            : null}
          cost={cost}
          news={news}
          isActive={isActive}
          isFocused={isFocused}
          isSelected={isSelected}
          onClick={event => actions.click(flatIndex, event)}
          onDoubleClick={() => actions.pin(task)}
          onFocus={highlight}
        />
        <SelectBox label={`Select ${task.id}`} checked={isSelected} onToggle={() => actions.toggleSelected([task], itemKey)} />
      </div>

      {note && <ReadyNoteRow taskId={task.id} note={note} />}

      {hasStatusMenu && (
        <QuickStatusMenu onPick={status => actions.changeStatus(task, status)} onClose={actions.closeStatusMenu} />
      )}
    </div>
  )
})

// ─── TaskList component ───────────────────────────────────────────────────────

interface TaskListProps {
  tasks: Task[]
  /** Workflow runs to show as one row each. */
  runs: RunMap
  /** Runs are open while the user searches or lists only changed issues, so that every match can be seen. */
  isSearching: boolean
  /** Why each issue is ready, by id; only in the Ready view. */
  readyNotes?: ReadonlyMap<string, ReadyNote>
}

export function TaskList({ tasks, runs, isSearching, readyNotes }: TaskListProps) {
  const hasNotes = readyNotes !== undefined
  const { openTask } = useOpenTask()
  const activeTaskId = useWorkspaceStore(activeTabId)
  // A narrow window shows the open issue in place of this list. The keys are about that issue then.
  const tabsAlone = useWorkspaceStore(areTabsAlone)
  const project = useActiveProject()
  const selectedIds = useSelectedIds()
  const { allTasks } = useTasks()
  const { byId: unseen } = useUnseenIssues()
  const { apply } = useIssueChanges()
  const density = useDensity()

  const [sortField, setSortField] = useState<SortField>('priority')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const workCosts = useWorkCosts(project, tasks)
  // Rows are remembered by key, because a refresh can move them while they are in use.
  const [lastClickedKey, setLastClickedKey] = useState<string | null>(null)
  const [focusedRow, setFocusedRow] = useState<{ key: string; index: number } | null>(null)
  const [quickStatusKey, setQuickStatusKey] = useState<string | null>(null)

  // Collapse state: Set of collapsed section keys (local, not persisted to URL)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  /** Runs that were opened, and those that were closed during a search. */
  const [toggledRuns, setToggledRuns] = useState<ReadonlySet<string>>(new Set())
  const parentRef = useRef<HTMLDivElement>(null)

  // ── Sort ─────────────────────────────────────────────────────────────────────
  const sorted = useMemo(() => [...tasks].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1
    if (sortField === 'priority') return (a.priority - b.priority) * dir
    if (sortField === 'title') return a.title.localeCompare(b.title) * dir
    if (sortField === 'status') return a.status.localeCompare(b.status) * dir
    return a.updated_at.localeCompare(b.updated_at) * dir
  }), [tasks, sortField, sortDir])

  // ── Grouping ─────────────────────────────────────────────────────────────────
  const groupConfig = useGroupConfig()

  const sections = useMemo(
    () => groupTasks(sorted, groupConfig),
    [sorted, groupConfig],
  )

  // Apply sort within each section independently (sections already have tasks from sorted array
  // so they're already sorted — groupTasks preserves input order)
  const virtualItems = useMemo(
    () => buildVirtualItems(sections, collapsed, runs, key => toggledRuns.has(toggleKey(key, isSearching)) !== isSearching),
    [sections, collapsed, runs, toggledRuns, isSearching],
  )

  // Issues and runs in expanded sections, with their row; index = flatIndex (used for keyboard navigation).
  // A closed run stands for its issues. An open one stands for none: they have rows of their own.
  const visibleRows = useMemo(
    () => virtualItems.flatMap((item, row): VisibleRow[] => {
      if (item.type === 'header') return []
      const key = rowKey(item)
      return item.type === 'task'
        ? [{ row, key, id: item.task.id, task: item.task, issues: [item.task] }]
        : [{ row, key, id: item.run.id, issues: item.isOpen ? NO_TASKS : item.tasks }]
    }),
    [virtualItems],
  )

  const toggleRun = (key: string) => setToggledRuns(previous => {
    const next = new Set(previous)
    const entry = toggleKey(key, isSearching)
    if (!next.delete(entry)) next.add(entry)
    return next
  })

  const rowIssues = (row: number): readonly Task[] => {
    const item = virtualItems[row]
    return item.type === 'header' ? NO_TASKS : item.type === 'run' ? item.tasks : [item.task]
  }

  // ── Collapse toggle ───────────────────────────────────────────────────────────
  const toggleCollapse = useCallback((key: string) => {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const sectionKeys = useMemo(
    () => sections.filter(s => s.key !== '__all__').map(s => s.key),
    [sections],
  )
  const hasCollapsed = sectionKeys.some(k => collapsed.has(k))

  const toggleExpandCollapseAll = useCallback(() => {
    if (hasCollapsed) {
      setCollapsed(new Set())
    } else {
      setCollapsed(new Set(sectionKeys))
    }
  }, [hasCollapsed, sectionKeys])

  // ── Virtualizer ───────────────────────────────────────────────────────────────
  const rowVirtualizer = useVirtualizer({
    count: virtualItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => {
      const item = virtualItems[index]
      if (item?.type === 'header') return 36
      return hasNotes ? DENSITY_READY_HEIGHT[density] : DENSITY_ROW_HEIGHT[density]
    },
    measureElement: hasNotes ? (el) => el.getBoundingClientRect().height : undefined,
    getItemKey: useCallback((index: number) => rowKey(virtualItems[index]), [virtualItems]),
    overscan: 5,
  })

  useEffect(() => { rowVirtualizer.measure() }, [density, hasNotes]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Keyboard navigation (skips headers) ──────────────────────────────────────
  const quickStatusRow = visibleRows.find(v => v.key === quickStatusKey)?.row

  const closeQuickStatus = () => {
    setQuickStatusKey(null)
    // The menu had the keyboard focus; give it back to its row.
    parentRef.current?.querySelector<HTMLElement>(`[data-index="${quickStatusRow}"] [data-issue-row]`)?.focus()
  }

  // When the highlighted issue leaves the list, the one that took its place is next.
  const focusedFlatIdx = useMemo(() => {
    if (tabsAlone && visibleRows[focusedRow?.index ?? -1]?.id !== activeTaskId) {
      // A step of a closed run has no row of its own. The run stands for it.
      const index = visibleRows.findIndex(v => v.id === activeTaskId || v.issues.some(({ id }) => id === activeTaskId))
      return index === -1 ? null : index
    }
    if (focusedRow === null || visibleRows.length === 0) return null
    const index = visibleRows.findIndex(v => v.key === focusedRow.key)
    return index === -1 ? Math.min(focusedRow.index, visibleRows.length - 1) : index
  }, [focusedRow, visibleRows, tabsAlone, activeTaskId])

  const moveFocus = (step: 1 | -1, preview: boolean) => {
    if (visibleRows.length === 0 || (tabsAlone && focusedFlatIdx === null)) return
    const next = focusedFlatIdx === null
      ? 0
      : Math.max(0, Math.min(focusedFlatIdx + step, visibleRows.length - 1))
    setQuickStatusKey(null)
    highlight({ key: visibleRows[next].key, index: next })
    rowVirtualizer.scrollToIndex(visibleRows[next].row)
    // A narrow window has no place for a preview next to the list, and next to an open issue no highlight to see.
    if (tabsAlone || (preview && !useWorkspaceStore.getState().isNarrow)) openTask(visibleRows[next].id)
  }

  const focused = focusedFlatIdx === null ? undefined : visibleRows[focusedFlatIdx]
  const focusedTask = focused?.task
  // Next to an open issue that a closed run stands for, the keys are about the issue.
  const focusedId = tabsAlone && focused ? activeTaskId ?? focused.id : focused?.id

  // The way back leads to the row of the open issue, also when a link or the palette opened it.
  const openRow = tabsAlone && focused && focused.key !== focusedRow?.key ? focused : null
  useEffect(() => {
    if (openRow) rowVirtualizer.scrollToIndex(openRow.row)
  }, [openRow, rowVirtualizer])

  // The keys of the action list are about the highlighted row, until the user opens another issue.
  // When the row leaves the list, they follow the highlight, but never away from the open issue.
  useEffect(() => {
    if (focusedId && useCurrentIssue.getState().from === 'list') useCurrentIssue.setState({ project, id: focusedId })
  }, [project, focusedId])

  const highlight = (row: { key: string; index: number }) => {
    setFocusedRow(row)
    useCurrentIssue.setState({ project, id: visibleRows[row.index].id, from: 'list' })
  }

  // ── Selection and the menu of a row ──────────────────────────────────────────
  const [hasKeyboardFocus, setHasKeyboardFocus] = useState(false)
  const [menu, setMenu] = useState<{ issues: Task[]; point: { x: number; y: number } } | null>(null)
  const menuOpenerRef = useRef<HTMLElement | null>(null)

  const closeMenu = () => {
    setMenu(null)
    const opener = menuOpenerRef.current
    menuOpenerRef.current = null
    // Restore focus to the row when ActionMenu unmounts, unless an action opened a dialog.
    setTimeout(() => {
      if (document.activeElement === document.body) opener?.focus()
    })
  }

  /** Ticks all of them, or clears them when all are ticked. */
  const toggleSelected = (issues: readonly Task[], key: string) => {
    if (!project) return
    const ids = issues.map(({ id }) => id)
    if (ids.every(id => selectedIds.has(id))) useSelection.getState().drop(project, ids)
    else useSelection.getState().select(project, [...selectedIds, ...ids])
    setLastClickedKey(key)
  }

  /** A row that is ticked stands for all ticked ones. */
  const openMenu = (taskId: string, point: { x: number; y: number }) => {
    menuOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setMenu({
      point,
      issues: allTasks.filter(({ id }) => selectedIds.has(taskId) ? selectedIds.has(id) : id === taskId),
    })
  }

  const openMenuAtFocus = () => {
    const id = tabsAlone ? activeTaskId : focused?.id ?? allTasks.find(task => selectedIds.has(task.id))?.id
    if (!id) return
    menuOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const row = parentRef.current?.querySelector(`[data-index="${focused?.row}"]`) ?? parentRef.current
    const { left, top, height } = row!.getBoundingClientRect()
    const point = { x: left + 24, y: top + Math.min(height, 48) }
    // Issues that are ticked in the hidden list are not meant.
    if (tabsAlone) setMenu({ point, issues: allTasks.filter(task => task.id === id) })
    else openMenu(id, point)
  }

  useShortcut('focusNext', () => moveFocus(1, false))
  useShortcut('focusPrevious', () => moveFocus(-1, false))
  useShortcut('previewNext', () => moveFocus(1, true))
  useShortcut('previewPrevious', () => moveFocus(-1, true))
  useShortcut('pinFocused', () => {
    if (tabsAlone && focusedId) openTask(focusedId, { pin: true })
    else if (focusedTask) openTask(focusedTask.id, { pin: true })
    else if (focused) toggleRun(focused.key)
  }, focused !== undefined)
  useShortcut('quickStatus', () => setQuickStatusKey(focused?.key ?? null), focusedTask !== undefined && !tabsAlone)
  useShortcut('dismiss', closeQuickStatus, quickStatusRow !== undefined)
  useShortcut('toggleSelected', () => { if (focused) toggleSelected(rowIssues(focused.row), focused.key) }, focused !== undefined && !tabsAlone)
  useShortcut('selectAll', () => { if (project) useSelection.getState().select(project, tasks.map(task => task.id)) }, hasKeyboardFocus && !tabsAlone)
  useShortcut('issueMenu', openMenuAtFocus, focused !== undefined || selectedIds.size > 0 || tabsAlone)

  const changeStatus = (task: Task, status: string) => {
    closeQuickStatus()
    void apply(project, [task], statusChange(status))
  }

  // ── Sort handler ──────────────────────────────────────────────────────────────
  const handleSort = (field: SortField) => {
    if (field === sortField) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('asc') }
  }

  // ── Row click: uses flatIndex for shift-click (task 4.6) ──────────────────────
  const handleRowClick = (flatIndex: number, e: React.MouseEvent) => {
    const { id, key, row, task } = visibleRows[flatIndex]
    const anchor = visibleRows.findIndex(v => v.key === lastClickedKey)
    if (project && (e.ctrlKey || e.metaKey)) {
      toggleSelected(rowIssues(row), key)
    } else if (project && e.shiftKey && anchor !== -1) {
      const lo = Math.min(flatIndex, anchor)
      const hi = Math.max(flatIndex, anchor)
      const rangeIds = visibleRows.slice(lo, hi + 1).flatMap(v => v.issues.map(issue => issue.id))
      useSelection.getState().select(project, [...selectedIds, ...rangeIds])
    } else {
      if (task) openTask(id)
      else toggleRun(key)
      setLastClickedKey(key)
      highlight({ key, index: flatIndex })
    }
  }

  const latestActions = useRef<RowActions>(null!)
  useLayoutEffect(() => {
    latestActions.current = {
      click: handleRowClick,
      pin: task => openTask(task.id, { pin: true }),
      highlight,
      openMenu,
      toggleSelected,
      toggleRun,
      changeStatus,
      closeStatusMenu: closeQuickStatus,
    }
  })
  // Never changes, so that scrolling renders only the rows that come into view.
  const [rowActions] = useState<RowActions>(() => ({
    click: (...args) => latestActions.current.click(...args),
    pin: (...args) => latestActions.current.pin(...args),
    highlight: (...args) => latestActions.current.highlight(...args),
    openMenu: (...args) => latestActions.current.openMenu(...args),
    toggleSelected: (...args) => latestActions.current.toggleSelected(...args),
    toggleRun: (...args) => latestActions.current.toggleRun(...args),
    changeStatus: (...args) => latestActions.current.changeStatus(...args),
    closeStatusMenu: () => latestActions.current.closeStatusMenu(),
  }))

  const sortLabel = (field: SortField) => {
    const labels: Record<SortField, string> = {
      title: 'Title',
      status: 'Status',
      priority: 'Priority',
      updated_at: 'Updated',
    }
    const direction = sortField === field && sortDir === 'asc' ? 'descending' : 'ascending'
    return `Sort ${labels[field]} ${direction}`
  }

  const SortIcon = ({ field }: { field: SortField }) =>
    sortField === field ? (
      <Icon
        name={sortDir === 'asc' ? 'ArrowUp' : 'ArrowDown'}
        size="sm"
        className="ml-1 inline h-2.5 w-2.5 text-(--color-accent-text)"
      />
    ) : (
      <Icon name="ArrowUpDown" size="sm" className="ml-1 inline h-2.5 w-2.5 text-(--color-fg-faint)" />
    )

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Sort header */}
      <div className="flex items-center px-3 py-2 border-b border-(--color-border)/60 bg-(--color-surface)/40 flex-shrink-0">
        {groupConfig !== null ? (
          <IconButton
            label={hasCollapsed ? 'Expand all' : 'Collapse all'}
            onClick={toggleExpandCollapseAll}
            className="mr-2 h-auto w-4 flex-shrink-0 border-0 bg-transparent px-0 py-0 text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
          >
            <Icon
              name={hasCollapsed ? 'ChevronsUpDown' : 'ChevronsDownUp'}
              size="sm"
              className="h-3.5 w-3.5"
            />
          </IconButton>
        ) : (
          <div className="w-4 mr-2 flex-shrink-0" />
        )}
        <Button
          variant="ghost"
          size="xs"
          aria-label={sortLabel('title')}
          onClick={() => handleSort('title')}
          className="h-auto flex-1 justify-start rounded-none border-0 bg-transparent px-0 py-0 text-left text-xs font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
        >
          Title <SortIcon field="title" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label={sortLabel('status')}
          onClick={() => handleSort('status')}
          className="h-auto w-20 justify-start rounded-none border-0 bg-transparent px-0 py-0 text-left text-xs font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
        >
          Status <SortIcon field="status" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label={sortLabel('priority')}
          onClick={() => handleSort('priority')}
          className="h-auto w-8 justify-end rounded-none border-0 bg-transparent px-0 py-0 text-right text-xs font-normal text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg-muted)"
        >
          P <SortIcon field="priority" />
        </Button>
      </div>

      {/* Virtualized list */}
      <div
        ref={parentRef}
        className="flex-1 overflow-y-auto"
        onFocus={() => setHasKeyboardFocus(true)}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHasKeyboardFocus(false) }}
      >
        <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
          {rowVirtualizer.getVirtualItems().map(virtualRow => {
            const item = virtualItems[virtualRow.index]

            return (
              <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={hasNotes ? rowVirtualizer.measureElement : undefined}
                style={{
                  position: 'absolute',
                  top: virtualRow.start,
                  left: 0, right: 0,
                  ...(hasNotes ? {} : { height: virtualRow.size }),
                }}
              >
                {item.type === 'header' ? (
                  <GroupHeaderRow
                    label={item.label}
                    count={item.count}
                    collapsed={item.collapsed}
                    onToggle={() => toggleCollapse(item.sectionKey)}
                  />
                ) : item.type === 'run' ? (
                  <RunRow
                    run={item.run}
                    issues={item.tasks}
                    isOpen={item.isOpen}
                    height={DENSITY_ROW_HEIGHT[density] - ROW_BORDER}
                    isFocused={focusedFlatIdx === item.flatIndex}
                    hasActive={activeTaskId === item.run.id || (!item.isOpen && item.tasks.some(({ id }) => id === activeTaskId))}
                    selected={item.tasks.reduce((count, { id }) => count + Number(selectedIds.has(id)), 0)}
                    changed={item.isOpen ? 0 : item.tasks.reduce((count, { id }) => count + Number(unseen.has(id)), 0)}
                    onClick={event => rowActions.click(item.flatIndex, event)}
                    onFocus={() => rowActions.highlight({ key: rowKey(item), index: item.flatIndex })}
                    onToggleSelected={() => rowActions.toggleSelected(item.tasks, rowKey(item))}
                    onOpen={() => openTask(item.run.id)}
                    onContextMenu={event => {
                      rowActions.highlight({ key: rowKey(item), index: item.flatIndex })
                      rowActions.openMenu(item.run.id, menuPoint(event))
                    }}
                  />
                ) : (
                  <TaskRow
                    task={item.task}
                    itemKey={rowKey(item)}
                    flatIndex={item.flatIndex}
                    height={DENSITY_ROW_HEIGHT[density] - ROW_BORDER}
                    isStep={item.isStep}
                    note={readyNotes?.get(item.task.id)}
                    cost={workCosts.byIssue.get(item.task.id)}
                    news={unseen.get(item.task.id)}
                    isActive={activeTaskId === item.task.id}
                    isFocused={focusedFlatIdx === item.flatIndex}
                    isSelected={selectedIds.has(item.task.id)}
                    hasStatusMenu={quickStatusRow === virtualRow.index}
                    actions={rowActions}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
      {menu !== null && (
        <ActionMenu open onOpenChange={open => { if (!open) closeMenu() }} point={menu.point} issues={menu.issues} />
      )}
    </div>
  )
}

const NO_TASKS: Task[] = []

interface VisibleRow {
  row: number
  key: string
  /** The issue that the row opens. For a workflow run, the one it started with. */
  id: string
  /** Missing on the row of a workflow run. */
  task?: Task
  /** What a selection across this row takes in. */
  issues: Task[]
}

/** Opening a run while searching says nothing about the list without the search. */
const toggleKey = (key: string, isSearching: boolean) => `${isSearching ? 'search' : 'list'}:${key}`
