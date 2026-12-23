import { describe, expect, it } from 'vitest'
import type { TaskSummary } from '../../bindings'
import { buildGraph, describeWait, loadGraph, sentence, stateOf, type Expanded } from './dependencyGraph'

type Links = { needs?: string[]; parent?: string; related?: string[] }
const NONE: Expanded = { before: new Set(), after: new Set() }

/** Summaries with the edges in both directions, like the backend returns them. */
function project(items: Record<string, [status: string, links?: Links]>): Map<string, TaskSummary> {
  const map = new Map<string, TaskSummary>()
  for (const [id, [status]] of Object.entries(items)) {
    map.set(id, { id, title: `Title of ${id}`, status, priority: 2, task_type: 'task', dependencies: [], dependents: [], links: [] })
  }
  const connect = (from: string, to: string, kind: string) => {
    map.get(from)!.links.push({ id: to, kind, outgoing: true })
    map.get(to)?.links.push({ id: from, kind, outgoing: false })
  }
  for (const [id, [, links = {}]] of Object.entries(items)) {
    for (const other of links.needs ?? []) connect(id, other, 'blocks')
    if (links.parent) connect(id, links.parent, 'parent-child')
    for (const other of links.related ?? []) connect(id, other, 'related')
  }
  return map
}

const label = (map: Map<string, TaskSummary>, id: string, focus = 'me') => stateOf(id, focus, map).label
const text = (map: Map<string, TaskSummary>) => sentence('me', map)

describe('what is drawn', () => {
  const map = project({
    root: ['closed'], first: ['closed', { needs: ['root'] }],
    me: ['in_progress', { needs: ['first'], parent: 'epic', related: ['other'] }],
    next: ['open', { needs: ['me'] }], later: ['open', { needs: ['next'] }],
    epic: ['in_progress'], other: ['open'], part: ['open', { parent: 'me' }],
  })

  it('puts what is needed first on the left and what can start after on the right', () => {
    const graph = buildGraph('me', map, NONE)
    expect(graph.items.map(item => [item.id, item.depth])).toEqual([['first', -1], ['me', 0], ['next', 1]])
    expect(graph.arrows).toEqual([{ from: 'first', to: 'me' }, { from: 'me', to: 'next' }])
  })

  it('keeps links that hold nothing up out of the order', () => {
    const { others } = buildGraph('me', map, NONE)
    expect(others).toEqual([
      { id: 'epic', relation: 'Part of' }, { id: 'part', relation: 'Its parts' }, { id: 'other', relation: 'Related' },
    ])
  })

  it('counts what is hidden and shows it when expanded, in its own direction only', () => {
    const closed = buildGraph('me', map, NONE)
    expect(closed.items.find(item => item.id === 'first')).toMatchObject({ hidden: 1, expanded: false })
    const open = buildGraph('me', map, { before: new Set(['first']), after: new Set() })
    expect(open.items.map(item => [item.id, item.depth])).toEqual([['root', -2], ['first', -1], ['me', 0], ['next', 1]])
    expect(open.items.find(item => item.id === 'first')).toMatchObject({ hidden: 0, expanded: true })
  })

  it('ends on circles', () => {
    const circle = project({ me: ['open', { needs: ['a'] }], a: ['open', { needs: ['b'] }], b: ['open', { needs: ['me'] }] })
    const graph = buildGraph('me', circle, { before: new Set(['a', 'b']), after: new Set(['a', 'b']) })
    expect(graph.items.map(item => item.id).sort()).toEqual(['a', 'b', 'me'])
  })
})

describe('the state of an item', () => {
  it('calls waiting waiting, and keeps amber for what is really stuck', () => {
    const map = project({
      me: ['in_progress'], next: ['blocked', { needs: ['me'] }], both: ['open', { needs: ['me', 'x'] }],
      x: ['open'], far: ['blocked', { needs: ['x'] }], done: ['closed'], stuck: ['blocked', { needs: ['done'] }], free: ['open', { needs: ['done'] }],
    })
    expect(stateOf('next', 'me', map)).toEqual({ label: 'Waits for this', glyph: 'CircleDashed', tone: 'neutral' })
    expect(label(map, 'both')).toBe('Waits for this +1')
    expect(stateOf('far', 'me', map)).toMatchObject({ label: 'Waits for another', tone: 'neutral' })
    expect(stateOf('stuck', 'me', map)).toMatchObject({ label: 'Blocked', tone: 'warning' })
    expect(label(map, 'free')).toBe('Open')
    expect(stateOf('done', 'me', map)).toMatchObject({ label: 'Closed', tone: 'success' })
  })

  it('does not make up a state for an item it could not find', () => {
    const map = project({ me: ['open', { needs: ['external:other-1'] }] })
    expect(label(map, 'external:other-1')).toBe('Not in this project')
    expect(describeWait('external:other-1', map)).toBeNull()
  })
})

describe('the sentence above the graph', () => {
  it('says that nothing is in the way and how many can start after it', () => {
    expect(text(project({ a: ['closed'], me: ['in_progress', { needs: ['a'] }], b: ['open', { needs: ['me'] }], c: ['blocked', { needs: ['me'] }] })))
      .toBe('Nothing stands in its way. Two items can start when it is closed.')
  })

  it('counts what has to be closed first', () => {
    expect(text(project({ a: ['open'], me: ['open', { needs: ['a'] }] }))).toBe('One item has to be closed first.')
    expect(text(project({ a: ['open'], b: ['blocked'], me: ['open', { needs: ['a', 'b'] }] }))).toBe('Two items have to be closed first.')
  })

  it('does not promise a start to an item that also waits for something else', () => {
    expect(text(project({ x: ['open'], me: ['open'], b: ['open', { needs: ['me'] }], c: ['open', { needs: ['me', 'x'] }] })))
      .toBe('Nothing stands in its way. One item can start when it is closed, and one more also waits for something else.')
    expect(text(project({ x: ['open'], me: ['open'], c: ['open', { needs: ['me', 'x'] }] })))
      .toBe('Nothing stands in its way. One item waits for it and for something else.')
  })

  it('does not call a parent or a related item a blocker', () => {
    expect(text(project({ epic: ['open'], o: ['open'], me: ['open', { parent: 'epic', related: ['o'] }] }))).toBe('Nothing stands in its way.')
  })

  it('is honest about items marked as blocked and about closed ones', () => {
    expect(text(project({ me: ['blocked'] }))).toBe('It is marked as blocked, but no open item here holds it up.')
    expect(text(project({ me: ['closed'], b: ['open', { needs: ['me'] }] }))).toBe('This item is closed. One item after it can start now.')
    expect(text(project({ me: ['closed'] }))).toBe('This item is closed.')
  })
})

describe('loading', () => {
  it('fetches the neighbours, what is expanded, and what the shown items wait for', async () => {
    const all = project({
      me: ['open', { needs: ['a'] }], a: ['open', { needs: ['b'] }], b: ['open', { needs: ['c'] }], c: ['open', { needs: ['d'] }], d: ['open'],
      next: ['open', { needs: ['me', 'x'] }], x: ['closed'],
    })
    const asked: string[][] = []
    const map = await loadGraph('me', { before: new Set(['a']), after: new Set() }, async ids => {
      asked.push(ids)
      return ids.flatMap(id => all.get(id) ?? [])
    })
    expect([...map.keys()].sort()).toEqual(['a', 'b', 'c', 'me', 'next', 'x'])
    expect(asked.flat()).toHaveLength(new Set(asked.flat()).size)
  })
})
