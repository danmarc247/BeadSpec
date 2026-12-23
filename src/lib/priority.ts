/** The one table for Beads priorities: 0 is most urgent, 4 is the backlog. */
export interface PrioritySpec {
  value: number
  code: string
  word: string
  ariaLabel: string
  textClass: string
}

export interface PriorityInfo extends PrioritySpec {
  name: string
  /** Severity word used for worker findings. */
  severity: 'critical' | 'high' | 'medium' | 'low' | 'backlog'
  dotClass: string
  /** For places that need a plain colour, such as graph nodes. */
  color: string
}

export const PRIORITIES: readonly PriorityInfo[] = [
  {
    value: 0,
    code: 'P0',
    name: 'Critical',
    word: 'critical',
    severity: 'critical',
    ariaLabel: 'Priority 0, critical',
    dotClass: 'bg-(--color-danger)',
    textClass: 'text-(--color-danger-fg) font-semibold',
    color: '#ef4444',
  },
  {
    value: 1,
    code: 'P1',
    name: 'High',
    word: 'high',
    severity: 'high',
    ariaLabel: 'Priority 1, high',
    dotClass: 'bg-(--color-fg)',
    textClass: 'text-(--color-fg) font-semibold',
    color: '#f97316',
  },
  {
    value: 2,
    code: 'P2',
    name: 'Medium',
    word: 'medium',
    severity: 'medium',
    ariaLabel: 'Priority 2, medium',
    dotClass: 'bg-(--color-fg-muted)',
    textClass: 'text-(--color-fg-muted)',
    color: '#f59e0b',
  },
  {
    value: 3,
    code: 'P3',
    name: 'Low',
    word: 'low',
    severity: 'low',
    ariaLabel: 'Priority 3, low',
    dotClass: 'bg-(--color-fg-subtle)',
    textClass: 'text-(--color-fg-subtle)',
    color: '#a3a3a3',
  },
  {
    value: 4,
    code: 'P4',
    name: 'Backlog',
    word: 'backlog',
    severity: 'backlog',
    ariaLabel: 'Priority 4, backlog',
    dotClass: 'bg-(--color-border-strong)',
    textClass: 'text-(--color-fg-subtle)',
    color: '#737373',
  },
]

export const PRIORITY_SPECS: Record<number, PrioritySpec> = Object.fromEntries(
  PRIORITIES.map(({ value, code, word, ariaLabel, textClass }) => [
    value,
    { value, code, word, ariaLabel, textClass },
  ]),
)

export const DEFAULT_PRIORITY = 2

export function findPriority(value: number): PriorityInfo | undefined {
  return PRIORITIES.find(p => p.value === value)
}

export function getPrioritySpec(value: number): PrioritySpec {
  return (
    PRIORITY_SPECS[value] ?? {
      value,
      code: `P${value}`,
      word: `p${value}`,
      ariaLabel: `Priority ${value}`,
      textClass: 'text-(--color-fg-subtle)',
    }
  )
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
