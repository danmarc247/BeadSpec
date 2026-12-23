import { isGitContextLabel } from '../../stores/moduleSettings'

export interface MemoryFacets {
  raw: string
  branch?: string
  worktree?: string
  repo?: string
  openspec?: string
  issue?: string
  type?: string
  outcome?: string
  ts?: number
  rest: Record<string, string>
}

/** The parts of a key such as `branch:main,type:note`, or of an older one with `|`. */
export const keyParts = (key: string) => key.split(key.includes('|') ? '|' : ',')

/** Ruflo refuses the older `|` in new keys. */
export const KEY_SEPARATOR = ','

export function parseMemoryKey(key: string): MemoryFacets {
  const facets: MemoryFacets = { raw: key, rest: {} }
  for (const segment of keyParts(key)) {
    const idx = segment.indexOf(':')
    if (idx <= 0) continue
    const name = segment.slice(0, idx)
    const value = segment.slice(idx + 1)
    if (name === 'ts') {
      const n = Number(value)
      if (Number.isFinite(n)) facets.ts = n
      else facets.rest[name] = value
      continue
    }
    if (['branch', 'worktree', 'repo', 'openspec', 'issue', 'type', 'outcome'].includes(name)) {
      ;(facets as unknown as Record<string, string>)[name] = value
    } else {
      facets.rest[name] = value
    }
  }
  return facets
}

/** A memory key as it is shown when Git details are hidden: without its branch, worktree and repo parts. */
export function keyWithoutGit(key: string): string {
  return keyParts(key).filter(part => !isGitContextLabel(part)).join(KEY_SEPARATOR) || 'other'
}
