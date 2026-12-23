import type { TaskSummary } from '../../bindings'
import { resolveStatus, type StatusSpec } from '../../lib/palettes'

// What the dependency graph and its list show, apart from how they draw it.

export type Side = 'before' | 'after'
export type Summaries = ReadonlyMap<string, TaskSummary>
export type Expanded = Record<Side, ReadonlySet<string>>
export type ItemState = Pick<StatusSpec, 'label' | 'glyph' | 'tone'>

export interface GraphItem {
  id: string
  /** 0 is the item itself, negative is needed before it, positive comes after it. */
  depth: number
  side: Side | null
  /** The item through which this one came into the graph. */
  via: string | null
  /** Neighbours further out that are not shown. */
  hidden: number
  expanded: boolean
}

export interface OtherLink {
  id: string
  relation: 'Part of' | 'Its parts' | 'Related'
}

export interface DependencyGraph {
  /** Column by column, from what is needed first to what comes last. */
  items: GraphItem[]
  arrows: Array<{ from: string; to: string }>
  /** Links that hold nothing up. */
  others: OtherLink[]
}

/** Edge types of Beads that make one issue wait for another. */
const ORDERING = new Set(['blocks', 'conditional-blocks', 'waits-for'])

function neighbours(id: string, side: Side, map: Summaries): string[] {
  const links = map.get(id)?.links ?? []
  return [...new Set(links.filter(link => ORDERING.has(link.kind) && link.outgoing === (side === 'before')).map(link => link.id))]
}

/** Items that have to be closed before this one. One that is not in this project counts as open. */
function openBlockers(id: string, map: Summaries): string[] {
  return neighbours(id, 'before', map).filter(other => map.get(other)?.status !== 'closed')
}

const notStarted = (status: string | undefined) => status === 'open' || status === 'blocked'

/** What an item that has not started waits for, or null if it waits for nothing known. */
export function describeWait(id: string, map: Summaries): string[] | null {
  if (!notStarted(map.get(id)?.status)) return null
  const blockers = openBlockers(id, map)
  return blockers.length > 0 ? blockers : null
}

export function stateOf(id: string, focus: string, map: Summaries): ItemState {
  const item = map.get(id)
  if (!item) return { label: 'Not in this project', glyph: 'CircleHelp', tone: 'neutral' }
  const wait = describeWait(id, map)
  if (wait) {
    const rest = wait.length > 1 ? ` +${wait.length - 1}` : ''
    return { label: `${wait.includes(focus) ? 'Waits for this' : 'Waits for another'}${rest}`, glyph: 'CircleDashed', tone: 'neutral' }
  }
  // Still "blocked" with nothing left to wait for: that needs a person.
  const { label, glyph, tone } = resolveStatus(item.status)
  return { label, glyph, tone }
}

export function buildGraph(focus: string, map: Summaries, expanded: Expanded): DependencyGraph {
  const placed = new Map<string, Omit<GraphItem, 'hidden' | 'expanded'>>([[focus, { id: focus, depth: 0, side: null, via: null }]])

  for (const side of ['before', 'after'] as const) {
    const step = side === 'before' ? -1 : 1
    const queue = [focus]
    for (const via of queue) {
      const depth = placed.get(via)!.depth + step
      for (const id of neighbours(via, side, map)) {
        if (placed.has(id)) continue
        placed.set(id, { id, depth, side, via })
        if (expanded[side].has(id)) queue.push(id)
      }
    }
  }

  const items = [...placed.values()]
    .sort((a, b) => a.depth - b.depth)
    .map(item => ({
      ...item,
      hidden: item.side ? neighbours(item.id, item.side, map).filter(id => !placed.has(id)).length : 0,
      expanded: item.side !== null && expanded[item.side].has(item.id),
    }))

  // Every known order between two shown items, as long as the arrow can point to the right.
  // A link can be known from one end only, when the other end is in another project.
  const arrows = new Map<string, { from: string; to: string }>()
  const connect = (from: string, to: string) => {
    const [left, right] = [placed.get(from), placed.get(to)]
    if (left && right && left.depth < right.depth) arrows.set(`${from}>${to}`, { from, to })
  }
  for (const { id } of items) {
    neighbours(id, 'before', map).forEach(from => connect(from, id))
    neighbours(id, 'after', map).forEach(to => connect(id, to))
  }

  return { items, arrows: [...arrows.values()], others: otherLinks(focus, map, placed) }
}

const RELATIONS: OtherLink['relation'][] = ['Part of', 'Its parts', 'Related']

function otherLinks(focus: string, map: Summaries, placed: ReadonlyMap<string, unknown>): OtherLink[] {
  const found = new Map<string, OtherLink>()
  for (const { id, kind, outgoing } of map.get(focus)?.links ?? []) {
    if (ORDERING.has(kind) || placed.has(id) || found.has(id)) continue
    found.set(id, { id, relation: kind !== 'parent-child' ? 'Related' : outgoing ? 'Part of' : 'Its parts' })
  }
  return [...found.values()].sort((a, b) => RELATIONS.indexOf(a.relation) - RELATIONS.indexOf(b.relation))
}

/** Fetch the shown items and what they wait for, in as few rounds as the expanded items allow. */
export async function loadGraph(
  focus: string,
  expanded: Expanded,
  fetch: (ids: string[]) => Promise<TaskSummary[]>,
): Promise<Map<string, TaskSummary>> {
  const map = new Map<string, TaskSummary>()
  const asked = new Set<string>()
  let wanted = [focus]
  while (wanted.length > 0) {
    wanted.forEach(id => asked.add(id))
    for (const item of await fetch(wanted)) map.set(item.id, item)
    const { items, others } = buildGraph(focus, map, expanded)
    const next = [...items.flatMap(({ id }) => [id, ...neighbours(id, 'before', map)]), ...others.map(link => link.id)]
    wanted = [...new Set(next)].filter(id => !asked.has(id))
  }
  return map
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const items = (count: number) => `${WORDS[count] ?? count} ${count === 1 ? 'item' : 'items'}`

/** The graph in words: what is in the way, and what closing the item sets free. */
export function sentence(focus: string, map: Summaries): string {
  const status = map.get(focus)?.status
  const after = neighbours(focus, 'after', map).filter(id => notStarted(map.get(id)?.status))

  if (status === 'closed') {
    const free = after.filter(id => openBlockers(id, map).length === 0).length
    return free > 0 ? `This item is closed. ${items(free)} after it can start now.` : 'This item is closed.'
  }

  const blockers = openBlockers(focus, map).length
  const before = blockers > 0
    ? `${items(blockers)} ${blockers === 1 ? 'has' : 'have'} to be closed first.`
    : status === 'blocked'
      ? 'It is marked as blocked, but no open item here holds it up.'
      : 'Nothing stands in its way.'

  const free = after.filter(id => openBlockers(id, map).every(other => other === focus)).length
  const held = after.length - free
  if (after.length === 0) return before
  if (free === 0) return `${before} ${items(held)} ${held === 1 ? 'waits' : 'wait'} for it and for something else.`
  const rest = held > 0 ? `, and ${(WORDS[held] ?? String(held)).toLowerCase()} more also ${held === 1 ? 'waits' : 'wait'} for something else` : ''
  return `${before} ${items(free)} can start when it is closed${rest}.`
}

export function groupBy<T, K>(values: readonly T[], keyOf: (value: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const value of values) {
    const key = keyOf(value)
    const group = groups.get(key)
    if (group) group.push(value)
    else groups.set(key, [value])
  }
  return groups
}
