import type { AgentRow } from '../../../bindings'

/** The name this agent has in the setup, when its own name does not show it. */
export function setUpAs({ name, pool }: Pick<AgentRow, 'name' | 'pool'>): string | null {
  return pool && !name.startsWith(pool) ? `Set up as ${pool}` : null
}

/** gc writes "scaled (min=0, max=2)". */
export function sizeText(scale: string | null): string | null {
  if (!scale) return null
  const max = /max=(\d+)/.exec(scale)?.[1]
  if (max) return max === '1' ? 'One session at most' : `Up to ${max} sessions at once`
  return /no maximum/.test(scale) ? 'As many sessions as the work needs' : null
}
