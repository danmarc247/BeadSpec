import type { TaskLink } from '../bindings'

/** From this issue to the other one, and the other way round. */
const NAMES: Record<string, readonly [outgoing: string, incoming: string]> = {
  blocks: ['Waits for', 'Needed by'],
  'conditional-blocks': ['Waits for', 'Needed by'],
  'waits-for': ['Waits for', 'Needed by'],
  'parent-child': ['Part of', 'Its parts'],
  'discovered-from': ['Found during', 'Led to'],
  related: ['Related to', 'Related to'],
  'relates-to': ['Related to', 'Related to'],
  duplicates: ['Duplicate of', 'Has the duplicate'],
  supersedes: ['Replaced by', 'Replaces'],
  'caused-by': ['Caused by', 'Cause of'],
  tracks: ['Tracks', 'Tracked by'],
  validates: ['Validates', 'Validated by'],
}

/** "Waits for". A kind without a name of its own is shown as Beads writes it. */
export function linkName({ kind, outgoing }: Pick<TaskLink, 'kind' | 'outgoing'>): string {
  const names = NAMES[kind]
  if (names) return names[outgoing ? 0 : 1]
  const words = kind.replace(/-/g, ' ')
  const name = words.charAt(0).toUpperCase() + words.slice(1)
  return outgoing ? name : `${name} (from)`
}

export interface LinkGroup {
  name: string
  links: TaskLink[]
}

/** The links of an issue by their name, without its parent and its parts, which are shown elsewhere. */
export function linkGroups(links: readonly TaskLink[]): LinkGroup[] {
  const groups = new Map<string, TaskLink[]>()
  for (const link of links) {
    if (link.kind === 'parent-child') continue
    const name = linkName(link)
    const group = groups.get(name) ?? []
    // `relates-to` is stored in both directions, and is one link to the reader.
    if (!group.some(({ id }) => id === link.id)) group.push(link)
    groups.set(name, group)
  }
  const order = Object.values(NAMES).flat()
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  return [...groups].map(([name, group]) => ({ name, links: group })).sort((a, b) => rank(a.name) - rank(b.name))
}
