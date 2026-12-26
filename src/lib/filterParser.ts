import type { Task } from '../bindings'
import { dueGroup } from './dueDate'
import { PRIORITIES, priorityLabel } from './priority'
import { isBuiltInStatus, statusLabel, statusesInUse } from './status'

// ─── Grouping Types ───────────────────────────────────────────────────────────

/** Discriminated union representing all valid grouping configurations. null = flat list. */
export type GroupConfig =
  | { type: 'field'; field: 'status' | 'priority' | 'assignee' | 'task_type' }
  | { type: 'label-prefix'; prefix: string }
  | null

/** A single section of grouped tasks. */
export interface GroupedSection {
  key: string    // unique stable key for React and collapse state
  label: string  // display name for section header
  tasks: Task[]
}

/** Heading for issues whose value has no section of its own, so grouping never drops one. */
const OTHER = 'Other'

/** Partition in one pass, keeping the input order within each bucket. */
function bucketBy(tasks: Task[], keyOf: (task: Task) => string): Map<string, Task[]> {
  const buckets = new Map<string, Task[]>()
  for (const task of tasks) {
    const key = keyOf(task)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(task)
    else buckets.set(key, [task])
  }
  return buckets
}

/** The listed sections, empty ones included, plus "Other" for whatever is left. */
function fixedSections(
  tasks: Task[],
  sections: Array<{ key: string; label: string }>,
  keyOf: (task: Task) => string,
): GroupedSection[] {
  const known = new Set(sections.map(s => s.key))
  const buckets = bucketBy(tasks, task => {
    const key = keyOf(task)
    return known.has(key) ? key : OTHER
  })
  const result = sections.map(s => ({ ...s, tasks: buckets.get(s.key) ?? [] }))
  const other = buckets.get(OTHER)
  if (other) result.push({ key: OTHER, label: OTHER, tasks: other })
  return result
}

/** One section per value found, alphabetical, with the "no value" section last. */
function valueSections(tasks: Task[], keyOf: (task: Task) => string | null, none: string): GroupedSection[] {
  return [...bucketBy(tasks, task => keyOf(task) || none).entries()]
    .sort(([a], [b]) => Number(a === none) - Number(b === none) || a.localeCompare(b))
    .map(([key, sectionTasks]) => ({ key, label: key, tasks: sectionTasks }))
}

/**
 * Group a task array into ordered GroupedSection[].
 * - null config: single unlabeled '__all__' section (flat mode)
 * - field: partition by task field value; status and priority include empty sections
 * - label-prefix: group by suffix after prefix:, multi-section for multi-match tasks
 */
export function groupTasks(tasks: Task[], config: GroupConfig): GroupedSection[] {
  if (config === null) {
    return [{ key: '__all__', label: '', tasks }]
  }

  if (config.type === 'field') {
    switch (config.field) {
      case 'status': {
        const present = tasks.map(t => t.status).filter(isBuiltInStatus)
        return fixedSections(
          tasks,
          statusesInUse(present).map(status => ({ key: status, label: statusLabel(status) })),
          t => t.status,
        )
      }
      case 'priority':
        return fixedSections(
          tasks,
          PRIORITIES.map(p => ({ key: String(p.value), label: priorityLabel(p.value) })),
          t => String(t.priority),
        )
      case 'assignee':
        return valueSections(tasks, t => t.assignee, '(unassigned)')
      case 'task_type':
        return valueSections(tasks, t => t.task_type, '(no type)')
    }
  }

  const prefix = config.prefix + ':'
  const prefixLen = prefix.length
  const none: Task[] = []
  const bySuffix = new Map<string, Task[]>()
  for (const task of tasks) {
    let firstSuffix: string | null = null
    let seenMulti: Set<string> | null = null
    for (const label of task.labels) {
      if (!label.startsWith(prefix)) continue
      const suffix = label.slice(prefixLen)
      if (firstSuffix === null) {
        firstSuffix = suffix
      } else if (suffix === firstSuffix) {
        continue
      } else {
        if (seenMulti === null) seenMulti = new Set([firstSuffix])
        if (seenMulti.has(suffix)) continue
        seenMulti.add(suffix)
      }
      const bucket = bySuffix.get(suffix)
      if (bucket) bucket.push(task)
      else bySuffix.set(suffix, [task])
    }
    if (firstSuffix === null) none.push(task)
  }
  const sections: GroupedSection[] = [...bySuffix.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([suffix, sectionTasks]) => ({ key: suffix, label: suffix, tasks: sectionTasks }))
  if (none.length > 0) sections.push({ key: '(none)', label: '(none)', tasks: none })
  return sections
}

/** Serialize a GroupConfig to a string for URL hash / Tauri store. null → null */
export function serializeGroupConfig(config: GroupConfig): string | null {
  if (config === null) return null
  if (config.type === 'field') return `field:${config.field}`
  if (config.type === 'label-prefix') return `label:${config.prefix}`
  return null
}

/** Deserialize a string back to GroupConfig. Unknown values gracefully degrade to null. */
export function deserializeGroupConfig(s: string | null | undefined): GroupConfig {
  if (!s) return null
  if (s.startsWith('field:')) {
    const field = s.slice('field:'.length)
    if (field === 'status' || field === 'priority' || field === 'assignee' || field === 'task_type') {
      return { type: 'field', field }
    }
    return null
  }
  if (s.startsWith('label:')) {
    const prefix = s.slice('label:'.length)
    if (prefix) return { type: 'label-prefix', prefix }
    return null
  }
  return null
}

// ─── Filter Types ─────────────────────────────────────────────────────────────

export interface FilterDimension {
  key: string           // e.g. "branch", "status", "priority", "tags"
  values: string[]      // sorted unique values
  isStructured: boolean // true = parsed from prefix:value, false = flat label
}

export interface ParsedFilters {
  dimensions: FilterDimension[]
}

export interface DimensionGroup {
  name: string
  dimensions: FilterDimension[]
}

/**
 * Scan all task labels and auto-detect prefix:value structure.
 * Split on FIRST colon only: "url:https://x.com" → prefix="url", value="https://x.com"
 * Unstructured labels (no colon) → "tags" dimension.
 */
export function parseFilterDimensions(allLabels: string[]): ParsedFilters {
  const structured = new Map<string, Set<string>>()
  const tags = new Set<string>()

  for (const label of allLabels) {
    const colonIdx = label.indexOf(':')
    if (colonIdx > 0) {
      const prefix = label.slice(0, colonIdx)
      const value = label.slice(colonIdx + 1)
      if (!structured.has(prefix)) structured.set(prefix, new Set())
      structured.get(prefix)!.add(value)
    } else {
      tags.add(label)
    }
  }

  const dimensions: FilterDimension[] = []

  for (const [key, vals] of [...structured.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    dimensions.push({
      key,
      values: [...vals].sort(),
      isStructured: true,
    })
  }

  if (tags.size > 0) {
    dimensions.push({
      key: 'tags',
      values: [...tags].sort(),
      isStructured: false,
    })
  }

  return { dimensions }
}

// Semantic clusters for auto-grouping — keyword partial-match, case-insensitive.
// First match wins; clusters with only 1 dimension are folded into ungrouped.
const SEMANTIC_CLUSTERS: Array<{ name: string; keywords: string[] }> = [
  { name: 'Git',      keywords: ['branch', 'repo', 'worktree', 'remote', 'commit', 'tag'] },
  { name: 'Workflow', keywords: ['openspec', 'area', 'audit', 'sprint', 'milestone', 'phase'] },
  { name: 'People',   keywords: ['worker', 'assignee', 'team', 'owner', 'ruflo'] },
  { name: 'Triage',   keywords: ['duplicate', 'followup', 'wontfix', 'invalid'] },
]

export function detectDimensionGroups(dimensions: FilterDimension[]): DimensionGroup[] {
  const clusterBuckets = new Map<string, FilterDimension[]>()
  const ungrouped: FilterDimension[] = []

  for (const dim of dimensions) {
    const key = dim.key.toLowerCase()
    let matched = false
    for (const cluster of SEMANTIC_CLUSTERS) {
      if (cluster.keywords.some(kw => key.includes(kw))) {
        if (!clusterBuckets.has(cluster.name)) clusterBuckets.set(cluster.name, [])
        clusterBuckets.get(cluster.name)!.push(dim)
        matched = true
        break
      }
    }
    if (!matched) ungrouped.push(dim)
  }

  const groups: DimensionGroup[] = []

  // Clusters with 2+ dimensions get their own group; singletons go to ungrouped
  for (const [name, dims] of clusterBuckets.entries()) {
    if (dims.length >= 2) {
      groups.push({ name, dimensions: dims })
    } else {
      ungrouped.push(...dims)
    }
  }

  // Sort groups by order they appear in SEMANTIC_CLUSTERS
  groups.sort((a, b) => {
    const ai = SEMANTIC_CLUSTERS.findIndex(c => c.name === a.name)
    const bi = SEMANTIC_CLUSTERS.findIndex(c => c.name === b.name)
    return ai - bi
  })

  if (ungrouped.length > 0) {
    groups.push({ name: '', dimensions: ungrouped.sort((a, b) => a.key.localeCompare(b.key)) })
  }

  return groups
}

/**
 * Compute how many tasks have each value for a given dimension,
 * based on the provided task set (use filteredTasks for contextual counts).
 */
export function computeDimensionCounts(
  tasks: Array<{ status: string; priority: number; labels: string[]; due_at?: string | null }>,
  dimensionKey: string,
): Record<string, number> {
  const counts: Record<string, number> = {}
  const now = new Date()
  for (const task of tasks) {
    if (dimensionKey === 'status') {
      counts[task.status] = (counts[task.status] ?? 0) + 1
    } else if (dimensionKey === 'priority') {
      const k = String(task.priority)
      counts[k] = (counts[k] ?? 0) + 1
    } else if (dimensionKey === DUE_FILTER) {
      const group = dueGroup(task, now)
      if (group) counts[group] = (counts[group] ?? 0) + 1
    } else if (dimensionKey === 'tags') {
      for (const label of task.labels) {
        if (!label.includes(':')) counts[label] = (counts[label] ?? 0) + 1
      }
    } else {
      const prefix = dimensionKey + ':'
      for (const label of task.labels) {
        if (label.startsWith(prefix)) {
          const val = label.slice(prefix.length)
          counts[val] = (counts[val] ?? 0) + 1
        }
      }
    }
  }
  return counts
}

/** Workspace scope filter parameters. When enabled, all labels must be present on the task. */
export interface WorkspaceFilter {
  labels: string[]
  enabled: boolean
}

/** Not "due", which a label such as `due:friday` already uses. */
export const DUE_FILTER = 'due_at'
/** Filters with a menu of their own. All others are labels. */
export const OWN_FILTERS: ReadonlySet<string> = new Set(['search', 'status', 'priority', DUE_FILTER])

export type ActiveFilters = Record<string, string[] | string | undefined>

/** True when at least one filter narrows the list. */
export function hasActiveFilters(filters: ActiveFilters): boolean {
  return Object.values(filters).some(value => !!value?.length)
}

/**
 * Apply active filters to a task list. AND across dimensions, OR within.
 * If workspaceFilter is provided and enabled, an AND-filter requiring all
 * workspaceFilter.labels to be present is applied as a pre-pass before user filters.
 */
export function applyFilters<T extends Filterable>(
  tasks: T[],
  activeFilters: ActiveFilters,
  workspaceFilter?: WorkspaceFilter,
): T[] {
  // Pre-pass: workspace AND-filter (all labels must match)
  let filtered = tasks
  if (workspaceFilter && workspaceFilter.enabled && workspaceFilter.labels.length > 0) {
    filtered = tasks.filter(task =>
      workspaceFilter.labels.every(label => task.labels.includes(label))
    )
  }

  const tests = Object.entries(activeFilters).flatMap(([dimension, selected]) => testFor(dimension, selected) ?? [])
  return tests.length === 0 ? [...filtered] : filtered.filter(task => tests.every(test => test(task)))
}

type Filterable = { id: string; title: string; status: string; priority: number; labels: string[]; due_at?: string | null }

/** Lower case title and id. Kept per issue, because each letter in the search compares every issue several times. */
const searchTexts = new WeakMap<object, readonly [title: string, id: string]>()

function searchTextOf(task: Filterable) {
  let texts = searchTexts.get(task)
  if (!texts) searchTexts.set(task, texts = [task.title.toLowerCase(), task.id.toLowerCase()])
  return texts
}

/** The test of one filter, worked out once for the whole list. Null when the filter is empty. */
function testFor(dimension: string, selected: string[] | string | undefined, now = new Date()): ((task: Filterable) => boolean) | null {
  if (!selected?.length) return null
  if (dimension === 'search') {
    const query = (selected as string).toLowerCase()
    return task => searchTextOf(task).some(text => text.includes(query))
  }
  const values = selected as string[]
  if (dimension === 'status') return task => values.includes(task.status)
  if (dimension === 'priority') return task => values.includes(String(task.priority))
  if (dimension === DUE_FILTER) {
    return task => values.includes(dueGroup(task, now) ?? '')
  }
  if (dimension === 'tags') return task => task.labels.some(label => !label.includes(':') && values.includes(label))
  const wanted = new Set(values.map(value => `${dimension}:${value}`))
  return task => task.labels.some(label => wanted.has(label))
}

/**
 * Count dimension values for tasks after applying all active filters except the given dimension.
 * Standard faceted-search pattern: excludes dim's own filter so all its values stay selectable
 * (OR-within), while every other active filter still narrows the counts.
 */
export function countsExcludingDim(
  tasks: Filterable[],
  activeFilters: ActiveFilters,
  dim: string,
): Record<string, number> {
  const { [dim]: _omit, ...rest } = activeFilters
  return computeDimensionCounts(applyFilters(tasks, rest), dim)
}

/** `countsExcludingDim` for several dimensions. Those without a filter of their own share one filtered list. */
export function countsPerDim(tasks: Filterable[], activeFilters: ActiveFilters, dims: readonly string[]): Map<string, Record<string, number>> {
  const matching = applyFilters(tasks, activeFilters)
  return new Map(dims.map(dim => [
    dim,
    activeFilters[dim]?.length ? countsExcludingDim(tasks, activeFilters, dim) : computeDimensionCounts(matching, dim),
  ]))
}

export interface CoreFacetCounts {
  status: Record<string, number>
  priority: Record<string, number>
  due: Record<string, number>
  paused: number
}

/**
 * Filter tasks and compute core facet counts (status, priority, due, openspec:paused)
 * in a single pass over `tasks`, replacing 5+ redundant full-list filter/count passes.
 */
export function filterAndCountCoreFacets<T extends Filterable>(
  tasks: T[],
  activeFilters: ActiveFilters,
): { visible: T[]; facets: CoreFacetCounts } {
  const now = new Date()
  let statusTest: ((task: Filterable) => boolean) | null = null
  let priorityTest: ((task: Filterable) => boolean) | null = null
  let dueTest: ((task: Filterable) => boolean) | null = null
  let openspecTest: ((task: Filterable) => boolean) | null = null
  const otherTests: Array<(task: Filterable) => boolean> = []

  for (const [dimension, selected] of Object.entries(activeFilters)) {
    const test = testFor(dimension, selected, now)
    if (!test) continue
    if (dimension === 'status') statusTest = test
    else if (dimension === 'priority') priorityTest = test
    else if (dimension === DUE_FILTER) dueTest = test
    else if (dimension === 'openspec') openspecTest = test
    else otherTests.push(test)
  }

  const visible: T[] = []
  const status: Record<string, number> = {}
  const priority: Record<string, number> = {}
  const due: Record<string, number> = {}
  let paused = 0

  for (const task of tasks) {
    let otherOk = true
    for (let i = 0; i < otherTests.length; i++) {
      if (!otherTests[i](task)) { otherOk = false; break }
    }
    if (!otherOk) continue

    const mStatus = !statusTest || statusTest(task)
    const mPriority = !priorityTest || priorityTest(task)
    const mDue = !dueTest || dueTest(task)
    const mOpenspec = !openspecTest || openspecTest(task)

    if (mStatus && mPriority && mDue && mOpenspec) visible.push(task)
    if (mPriority && mDue && mOpenspec) {
      status[task.status] = (status[task.status] ?? 0) + 1
    }
    if (mStatus && mDue && mOpenspec) {
      const k = String(task.priority)
      priority[k] = (priority[k] ?? 0) + 1
    }
    if (mStatus && mPriority && mOpenspec) {
      const group = dueGroup(task, now)
      if (group) due[group] = (due[group] ?? 0) + 1
    }
    if (mStatus && mPriority && mDue) {
      for (let i = 0; i < task.labels.length; i++) {
        if (task.labels[i] === 'openspec:paused') paused += 1
      }
    }
  }

  return { visible, facets: { status, priority, due, paused } }
}

/** Core facet counts (status, priority, due, paused) computed in one pass. */
export function computeCoreFacetCounts(
  tasks: Filterable[],
  activeFilters: ActiveFilters,
): CoreFacetCounts {
  return filterAndCountCoreFacets(tasks, activeFilters).facets
}
