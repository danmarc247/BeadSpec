import { describe, expect, it } from 'vitest'
import type { ChangeSummariesResponse, ChangeSummary, Task } from '../../bindings'
import { FLAP_WINDOW_MS, createFinishedTracker, plansFromSummaries } from './tracker'
import { createOwnActions } from './ownActions'

const PROJECT = '/projects/harbor'
const T0 = Date.parse('2026-12-23T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

const issue = (id: string, status: string, over: Partial<Task> = {}): Task => ({
  id, title: `Title of ${id}`, status, priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [],
  worker_provenance: null, is_system: false, run_id: null, created_at: iso(T0 - 86_400_000), updated_at: iso(T0), ...over,
})

function setup() {
  const own = createOwnActions()
  const tracker = createFinishedTracker(PROJECT, own)
  let clock = T0
  const see = (tasks: Task[], afterMs = 5_000) => tracker.observeIssues(tasks, clock += afterMs)
  return { own, tracker, see }
}
const ids = (found: { items: { id: string }[] }) => found.items.map(item => item.id)

const change = (slug: string, done: number, total: number, over: Partial<ChangeSummary['info']> = {}, beads?: ChangeSummary['beads']): ChangeSummary => ({
  info: { name: slug, slug, is_archived: false, has_proposal: true, has_design: false, has_tasks: true, task_files: ['tasks.md'], last_modified: null, specs: [], ...over },
  tasks: { state: 'counted', done, total },
  beads: beads ?? { state: 'not_imported' },
})
const summaries = (...changes: ChangeSummary[]) =>
  plansFromSummaries({ revision: 1, beads_error: null, changes } satisfies ChangeSummariesResponse)

describe('issues', () => {
  it('reports only what became closed between two snapshots', () => {
    const { see } = setup()
    expect(ids(see([issue('a', 'open'), issue('b', 'closed'), issue('c', 'in_progress')]))).toEqual([])
    const found = see([issue('a', 'closed'), issue('b', 'closed'), issue('c', 'blocked')])
    expect(found.items).toEqual([{ kind: 'issue', id: 'a', title: 'Title of a', how: 'finished', plan: null }])
    expect(ids(see([issue('a', 'closed'), issue('b', 'closed'), issue('c', 'closed')]))).toEqual(['c'])
  })

  it('is silent for the first load, also when it holds closed issues', () => {
    expect(ids(setup().see([issue('a', 'closed')]))).toEqual([])
  })

  it('ignores records Beads and Gas City keep for themselves', () => {
    const { see } = setup()
    see([issue('gate', 'open', { is_system: true })])
    expect(ids(see([issue('gate', 'closed', { is_system: true })]))).toEqual([])
  })

  it('reports an issue created and finished between two snapshots, but not an import of old ones', () => {
    const { see } = setup()
    see([])
    const found = see([
      issue('quick', 'closed', { created_at: iso(T0 + 7_000) }),
      issue('imported', 'closed'),
      issue('undated', 'closed', { created_at: '' }),
    ])
    expect(ids(found)).toEqual(['quick'])
  })

  it('stays quiet when an issue bounces, and reports it again when it was reopened for real', () => {
    const { see } = setup()
    see([issue('a', 'open')])
    expect(ids(see([issue('a', 'closed')]))).toEqual(['a'])
    see([issue('a', 'open')])
    expect(ids(see([issue('a', 'closed')]))).toEqual([])
    see([issue('a', 'open')])
    expect(ids(see([issue('a', 'closed')], FLAP_WINDOW_MS + 1))).toEqual(['a'])
  })

  it('stays quiet when an issue that was closed from the start bounces', () => {
    const { see } = setup()
    see([issue('a', 'closed')])
    see([issue('a', 'open')])
    expect(ids(see([issue('a', 'closed')]))).toEqual([])
  })

  it('does not lose or repeat anything when issues are missing from one snapshot', () => {
    const { see } = setup()
    see([issue('a', 'closed'), issue('b', 'open')])
    see([])
    expect(ids(see([issue('a', 'closed'), issue('b', 'open')]))).toEqual([])
  })

  it('names who closed it when that is known', () => {
    const { see, tracker } = setup()
    see([issue('a', 'open'), issue('b', 'open')])
    tracker.noteCloser('a', 'harbor/coder-1')
    const { items } = see([issue('a', 'closed'), issue('b', 'closed')])
    expect(items.map(item => item.by)).toEqual(['harbor/coder-1', undefined])
  })
})

describe('own actions', () => {
  it('leaves out what was closed in this window, and nothing else', async () => {
    const { see, own } = setup()
    see([issue('mine', 'open'), issue('theirs', 'open')])
    await own.during(PROJECT, 'issue', 'mine', async () => ({ status: 'ok' }))
    expect(ids(see([issue('mine', 'closed'), issue('theirs', 'closed')]))).toEqual(['theirs'])
  })

  it('knows about an own action before the command has answered', async () => {
    const { see, own } = setup()
    see([issue('mine', 'open')])
    let answer = (_: { status: 'ok' }) => {}
    const running = own.during(PROJECT, 'issue', 'mine', () => new Promise<{ status: 'ok' }>(resolve => { answer = resolve }))
    expect(ids(see([issue('mine', 'closed')]))).toEqual([])
    answer({ status: 'ok' })
    await running
  })

  it('forgets an own action that failed', async () => {
    const { see, own } = setup()
    see([issue('a', 'open'), issue('b', 'open')])
    await own.during(PROJECT, 'issue', 'a', async () => ({ status: 'error' }))
    await own.during(PROJECT, 'issue', 'b', async () => { throw new Error('gone') }).catch(() => {})
    expect(ids(see([issue('a', 'closed'), issue('b', 'closed')]))).toEqual(['a', 'b'])
  })

  it('counts an own action once, so a later finish by someone else is reported', async () => {
    const { see, own } = setup()
    see([issue('a', 'open')])
    await own.during(PROJECT, 'issue', 'a', async () => ({ status: 'ok' }))
    see([issue('a', 'closed')])
    see([issue('a', 'open')])
    expect(ids(see([issue('a', 'closed')], FLAP_WINDOW_MS + 1))).toEqual(['a'])
  })

  it('keeps projects apart and stays bounded', async () => {
    const { see, own } = setup()
    see([issue('a', 'open')])
    await own.during('/projects/other', 'issue', 'a', async () => ({ status: 'ok' }))
    expect(ids(see([issue('a', 'closed')]))).toEqual(['a'])
    for (let i = 0; i < 5_000; i++) await own.during(PROJECT, 'issue', `n${i}`, async () => ({ status: 'ok' }))
    expect(own.size()).toBeLessThanOrEqual(1_000)
  })
})

describe('the plan the issues belong to', () => {
  const inPlan = (id: string, status: string, over: Partial<Task> = {}) =>
    issue(id, status, { labels: ['branch:main', 'openspec:paused', 'openspec:add-berth-reservations'], ...over })

  it('names the plan by its epic, and says when nothing in it is left', () => {
    const { see } = setup()
    const epic = inPlan('e', 'open', { task_type: 'epic', title: 'Berth reservations' })
    see([epic, inPlan('a', 'open'), inPlan('b', 'open'), inPlan('c', 'open')])
    const some = see([epic, inPlan('a', 'closed'), inPlan('b', 'closed'), inPlan('c', 'open')])
    expect(some.items[0].plan).toEqual({ slug: 'add-berth-reservations', title: 'Berth reservations' })
    expect(some.donePlans).toEqual([])
    // The group itself may still be open: it only holds the others.
    const last = see([epic, inPlan('a', 'closed'), inPlan('b', 'closed'), inPlan('c', 'closed')])
    expect(last.donePlans).toEqual(['add-berth-reservations'])
  })

  it('makes a name from the change when there is no epic', () => {
    const { see } = setup()
    see([inPlan('a', 'open')])
    expect(see([inPlan('a', 'closed')]).items[0].plan?.title).toBe('Add berth reservations')
  })
})

describe('plans', () => {
  it('reports a plan when all its tasks are done, and when it is archived', () => {
    const { tracker } = setup()
    expect(tracker.observePlans('summaries', summaries(change('wind-warnings', 2, 4), change('tides', 4, 4)), T0)).toEqual([])
    expect(tracker.observePlans('summaries', summaries(change('wind-warnings', 4, 4), change('tides', 4, 4)), T0 + 1))
      .toEqual([{ kind: 'plan', id: 'wind-warnings', title: 'Wind warnings', how: 'finished', plan: null, folder: 'wind-warnings' }])
    expect(tracker.observePlans('summaries', summaries(change('wind-warnings', 4, 4, { is_archived: true, name: '2026-12-23-wind-warnings' }), change('tides', 4, 4)), T0 + 2))
      .toEqual([{ kind: 'plan', id: 'wind-warnings', title: 'Wind warnings', how: 'closed', plan: null, folder: '2026-12-23-wind-warnings' }])
  })

  it('reports one closing when a plan was completed and archived between two snapshots', () => {
    const { tracker } = setup()
    tracker.observePlans('summaries', summaries(change('tides', 1, 4)), T0)
    const found = tracker.observePlans('summaries', summaries(change('tides', 4, 4, { is_archived: true })), T0 + 1)
    expect(found.map(item => item.how)).toEqual(['closed'])
  })

  it('counts the lower figure, like the Progress view: open issues keep a ticked plan open', () => {
    const beads = (done: number): ChangeSummary['beads'] => ({ state: 'imported', done, total: 3, epic_id: null, upstream: [], downstream: [] })
    const { tracker } = setup()
    tracker.observePlans('summaries', summaries(change('tides', 3, 4, {}, beads(1))), T0)
    expect(tracker.observePlans('summaries', summaries(change('tides', 4, 4, {}, beads(2))), T0 + 1)).toEqual([])
    expect(tracker.observePlans('summaries', summaries(change('tides', 4, 4, {}, beads(3))), T0 + 2)).toHaveLength(1)
  })

  it('never calls a plan without tasks finished, and waits when a file could not be read', () => {
    const { tracker } = setup()
    tracker.observePlans('summaries', summaries(change('tides', 1, 2), change('empty', 1, 2)), T0)
    const unreadable = { ...change('tides', 2, 2), tasks: { state: 'unreadable' as const, error: 'locked' } }
    expect(tracker.observePlans('summaries', summaries(unreadable, change('empty', 0, 0)), T0 + 1)).toEqual([])
    expect(tracker.observePlans('summaries', summaries(change('tides', 2, 2), change('empty', 0, 0)), T0 + 2).map(item => item.id)).toEqual(['tides'])
  })

  it('reports a plan once when two lists show it, however late the second one is, and not when it bounces', () => {
    const { tracker } = setup()
    const see = (list: string, done: number, at: number) => tracker.observePlans(list, summaries(change('tides', done, 2)), T0 + at)
    const later = 2 * FLAP_WINDOW_MS
    see('summaries', 1, 0)
    see('progress', 1, 0)
    expect(see('summaries', 2, 1)).toHaveLength(1)
    expect(see('summaries', 1, 2)).toEqual([])
    expect(see('summaries', 2, 3)).toEqual([])
    // Progress was closed all this time.
    expect(see('progress', 2, later)).toEqual([])
    // Open again for long, and finished once more: that is news.
    see('summaries', 1, later + 1)
    expect(see('summaries', 2, 2 * later)).toHaveLength(1)
  })

  it('leaves out a plan archived in this window', async () => {
    const { tracker, own } = setup()
    tracker.observePlans('summaries', summaries(change('tides', 2, 2)), T0)
    await own.during(PROJECT, 'plan', 'tides', async () => ({ status: 'ok' }))
    expect(tracker.observePlans('summaries', summaries(change('tides', 2, 2, { is_archived: true })), T0 + 1)).toEqual([])
  })

  it('leaves out a plan that is finished because the last issue was closed in this window', async () => {
    const linked = (id: string, status: string) => issue(id, status, { labels: ['openspec:tides'] })
    const finish = (tracker: ReturnType<typeof setup>['tracker']) => {
      return tracker.observePlans('summaries', summaries(change('tides', 2, 2)), T0 + 60_000)
    }
    for (const plansFirst of [true, false]) {
      const { tracker, own, see } = setup()
      see([linked('a', 'open')])
      tracker.observePlans('summaries', summaries(change('tides', 1, 2)), T0)
      await own.during(PROJECT, 'issue', 'a', async () => ({ status: 'ok' }))
      if (!plansFirst) see([linked('a', 'closed')])
      expect(finish(tracker)).toEqual([])
    }
    // Someone else closed the last one afterwards.
    const { tracker, own, see } = setup()
    see([linked('a', 'open'), linked('b', 'open')])
    tracker.observePlans('summaries', summaries(change('tides', 0, 2)), T0)
    await own.during(PROJECT, 'issue', 'a', async () => ({ status: 'ok' }))
    see([linked('a', 'closed'), linked('b', 'open')])
    see([linked('a', 'closed'), linked('b', 'closed')])
    expect(finish(tracker)).toHaveLength(1)
  })
})

describe('10,000 issues', () => {
  it('compares snapshots without a noticeable pause', () => {
    const { see } = setup()
    const make = (closed: number) => Array.from({ length: 10_000 }, (_, i) =>
      issue(`n${i}`, i < closed ? 'closed' : 'open', { labels: ['branch:main', `openspec:plan-${i % 300}`] }))
    see(make(5_000))
    const times: number[] = []
    for (let round = 1; round <= 9; round++) {
      const next = make(5_000 + round * 100)
      const start = performance.now()
      expect(see(next).items).toHaveLength(100)
      times.push(performance.now() - start)
    }
    // Generous for a busy machine; a quadratic comparison takes seconds.
    expect(times.sort((a, b) => a - b)[4]).toBeLessThan(100)
  })
})
