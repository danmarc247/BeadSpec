import type { Task, TaskFilters_Deserialize } from '../bindings'

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const time = (a: string, b: string) => Date.parse(a) - Date.parse(b)

/**
 * The rules of filter_tasks() in src-tauri/src/commands/read.rs, with the same arguments.
 * test-data/list-tasks-cases.json is checked against both; add a case when a rule changes.
 */
export function filterTasks<T extends Pick<Task, 'id' | 'title' | 'status' | 'priority' | 'labels' | 'created_at'>>(
  tasks: Iterable<T>,
  filters: TaskFilters_Deserialize | null = null,
  statusFilter: string[] | null = null,
  labelFilter: string[] | null = null,
  sortCol: string | null = null,
  sortDir: string | null = null,
): T[] {
  const statuses = [...(statusFilter ?? []), ...(filters?.status ?? [])]
  const labels = [...(labelFilter ?? []), ...(filters?.labels ?? [])]
  const priorities = filters?.priority ?? []
  const search = filters?.search?.toLowerCase() ?? ''

  const matches = [...tasks].filter(task =>
    task.status !== 'deleted' &&
    (statuses.length === 0 || statuses.includes(task.status)) &&
    labels.every(label => task.labels.includes(label)) &&
    (priorities.length === 0 || priorities.includes(task.priority)) &&
    (task.id.toLowerCase().includes(search) || task.title.toLowerCase().includes(search)))

  const direction = sortDir?.toLowerCase() === 'asc' ? 1 : -1
  const primary = (a: T, b: T) => {
    if (sortCol === 'status' || sortCol === 'title') return text(a[sortCol].toLowerCase(), b[sortCol].toLowerCase())
    if (sortCol === 'created_at') return time(a.created_at, b.created_at)
    return a.priority - b.priority
  }
  return matches.sort((a, b) => primary(a, b) * direction || time(b.created_at, a.created_at) || text(a.id, b.id))
}
