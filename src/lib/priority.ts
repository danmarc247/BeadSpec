export interface PrioritySpec {
  value: number
  code: string
  word: string
  ariaLabel: string
  textClass: string
}

export const PRIORITY_SPECS: Record<number, PrioritySpec> = {
  0: {
    value: 0,
    code: 'P0',
    word: 'critical',
    ariaLabel: 'Priority 0, critical',
    textClass: 'text-(--color-danger-fg) font-semibold',
  },
  1: {
    value: 1,
    code: 'P1',
    word: 'high',
    ariaLabel: 'Priority 1, high',
    textClass: 'text-(--color-fg) font-semibold',
  },
  2: {
    value: 2,
    code: 'P2',
    word: 'medium',
    ariaLabel: 'Priority 2, medium',
    textClass: 'text-(--color-fg-muted)',
  },
  3: {
    value: 3,
    code: 'P3',
    word: 'low',
    ariaLabel: 'Priority 3, low',
    textClass: 'text-(--color-fg-subtle)',
  },
  4: {
    value: 4,
    code: 'P4',
    word: 'backlog',
    ariaLabel: 'Priority 4, backlog',
    textClass: 'text-(--color-fg-subtle)',
  },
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
