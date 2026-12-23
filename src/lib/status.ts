/** Statuses built into Beads, in the order lists show them. Projects can add their own. */
const BUILT_IN = ['open', 'in_progress', 'blocked', 'deferred', 'hooked', 'pinned', 'closed']

/** Offered even when no issue has them. */
export const CORE_STATUSES = ['open', 'in_progress', 'blocked', 'closed'] as const

export function isBuiltInStatus(status: string): boolean {
  return BUILT_IN.includes(status)
}

/** "in_progress" becomes "In Progress". */
export function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

/** Core statuses plus every other one in use: built-in order first, custom ones after. */
export function statusesInUse(present: Iterable<string>): string[] {
  const rank = (status: string) => {
    const index = BUILT_IN.indexOf(status)
    return index === -1 ? BUILT_IN.length : index
  }
  return [...new Set<string>([...CORE_STATUSES, ...present])]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}
