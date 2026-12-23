/** The one table for Beads priorities: 0 is most urgent, 4 is the backlog. */
export interface PriorityInfo {
  value: number
  name: string
  /** Severity word used for worker findings. */
  severity: 'critical' | 'high' | 'medium' | 'low' | 'backlog'
  dotClass: string
  textClass: string
  /** For places that need a plain colour, such as graph nodes. */
  color: string
}

export const PRIORITIES: readonly PriorityInfo[] = [
  { value: 0, name: 'Critical', severity: 'critical', dotClass: 'bg-red-500', textClass: 'text-red-500', color: '#ef4444' },
  { value: 1, name: 'High', severity: 'high', dotClass: 'bg-orange-500', textClass: 'text-orange-500', color: '#f97316' },
  { value: 2, name: 'Medium', severity: 'medium', dotClass: 'bg-amber-500', textClass: 'text-amber-500', color: '#f59e0b' },
  { value: 3, name: 'Low', severity: 'low', dotClass: 'bg-neutral-400', textClass: 'text-(--color-fg-muted)', color: '#a3a3a3' },
  { value: 4, name: 'Backlog', severity: 'backlog', dotClass: 'bg-neutral-600', textClass: 'text-(--color-fg-subtle)', color: '#737373' },
]

export const DEFAULT_PRIORITY = 2

export function findPriority(value: number): PriorityInfo | undefined {
  return PRIORITIES.find(p => p.value === value)
}

/** "Critical", or "P7" for a value Beads does not define. */
export function priorityName(value: number): string {
  return findPriority(value)?.name ?? `P${value}`
}

/** "P0 Critical", for menus and group headings. */
export function priorityLabel(value: number): string {
  const info = findPriority(value)
  return info ? `P${info.value} ${info.name}` : `P${value}`
}
