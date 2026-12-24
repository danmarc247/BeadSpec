import { describe, expect, it } from 'vitest'
import type { ChangeInfo, ChangeSummary, Task } from '../../bindings'
import { archivedBefore, explainForgotten, finishedChanges, forgottenIssues } from './cleanup'

const NOW = Date.parse('2026-12-24T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

const info = (name: string, values: Partial<ChangeInfo> = {}): ChangeInfo => ({
  name, slug: name, is_archived: false, has_proposal: true, has_design: false, has_tasks: true, task_files: ['tasks.md'], last_modified: '100', specs: [], ...values,
})
const issue = (id: string, values: Partial<Task> = {}): Task => ({
  id, title: `Issue ${id}`, status: 'open', priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [], worker_provenance: null, is_system: false, run_id: null,
  created_at: daysAgo(200), updated_at: daysAgo(1), ...values,
})
const counted = (done: number, total: number): ChangeSummary['tasks'] => ({ state: 'counted', done, total })
const imported = (done: number, total: number, epic_id: string | null = null): ChangeSummary['beads'] =>
  ({ state: 'imported', done, total, epic_id, upstream: [], downstream: [] })
const none: ChangeSummary['beads'] = { state: 'not_imported' }

describe('finishedChanges', () => {
  it('lists changes whose tasks and issues are done, the oldest first', () => {
    const { finished, nearly } = finishedChanges([
      { info: info('young', { last_modified: '300' }), tasks: counted(2, 2), beads: imported(2, 2) },
      { info: info('old', { last_modified: '200' }), tasks: counted(3, 3), beads: none },
      { info: info('running'), tasks: counted(1, 3), beads: imported(1, 3) },
      { info: info('archived', { is_archived: true }), tasks: counted(1, 1), beads: none },
      { info: info('empty'), tasks: counted(0, 0), beads: none },
      { info: info('draft'), tasks: { state: 'missing' }, beads: none },
    ], [])
    expect(finished.map(change => [change.info.name, change.tasks, change.issues])).toEqual([['old', 3, 0], ['young', 2, 2]])
    expect(nearly).toEqual([])
  })

  it('names an epic that is still open', () => {
    const changes: ChangeSummary[] = [
      { info: info('a'), tasks: counted(1, 1), beads: imported(1, 1, 'E-1') }, { info: info('b'), tasks: counted(1, 1), beads: imported(1, 1, 'E-2') },
    ]
    const { finished } = finishedChanges(changes, [issue('E-1', { task_type: 'epic' }), issue('E-2', { status: 'closed' })])
    expect(finished.map(change => change.openEpic?.id ?? null)).toEqual(['E-1', null])
  })

  it('says what is missing when only the tasks or only the issues are done', () => {
    const { finished, nearly } = finishedChanges([
      { info: info('open-issues'), tasks: counted(4, 4), beads: imported(3, 5) },
      { info: info('one-issue'), tasks: counted(4, 4), beads: imported(0, 1) },
      { info: info('open-tasks'), tasks: counted(3, 4), beads: imported(5, 5) },
      { info: info('unknown'), tasks: counted(4, 4), beads: { state: 'unknown', error: 'locked' } },
    ], [])
    expect(finished).toEqual([])
    expect(nearly.map(change => change.missing)).toEqual([
      'All tasks are ticked, but 2 of 5 issues are open.',
      'All tasks are ticked, but 1 of 1 issue is open.',
      'All issues are closed, but 1 of 4 tasks is not ticked.',
      'All tasks are ticked. Its issues could not be read.',
    ])
  })
})

describe('archivedBefore', () => {
  const archived = (name: string) => info(name, { is_archived: true })
  const changes = [archived('2026-12-01-new'), archived('2026-09-25-limit'), archived('2025-01-02-old'), archived('without-date'), info('active')]
  const names = (days: number) => archivedBefore(changes, days, NOW).map(change => change.name)

  it('lists the archive only, the oldest first', () => {
    expect(names(0)).toEqual(['2025-01-02-old', '2026-09-25-limit', '2026-12-01-new', 'without-date'])
  })

  it('goes by the date in the name', () => {
    expect(names(90)).toEqual(['2025-01-02-old', '2026-09-25-limit'])
    expect(names(365)).toEqual(['2025-01-02-old'])
  })
})

describe('forgottenIssues', () => {
  const changes = [info('berths'), info('2026-10-02-tides', { slug: 'tides', is_archived: true })]
  const found = (...issues: Task[]) => forgottenIssues(issues, changes, NOW).map(({ issue: { id }, reason }) => `${id}: ${explainForgotten(reason)}`)

  it('gives the reason, and the oldest of each kind first', () => {
    expect(found(
      issue('w', { updated_at: daysAgo(120) }),
      issue('s1', { status: 'in_progress', assignee: 'maya', updated_at: daysAgo(15) }),
      issue('s2', { status: 'in_progress', updated_at: daysAgo(40) }),
      issue('g', { labels: ['openspec:lost'] }),
      issue('a', { labels: ['openspec:tides'] }),
    )).toEqual([
      'a: Its change tides is archived.',
      'g: Its change lost is not in openspec/changes.',
      's2: Started, but not changed for 40 days.',
      's1: Started, but not changed for 15 days.',
      'w: Not changed for 120 days, and it has no assignee.',
    ])
  })

  it('leaves out what is new, assigned, put aside, closed, internal, a workflow step or part of an active change', () => {
    expect(found(
      issue('new', { updated_at: daysAgo(89) }),
      issue('fresh', { status: 'in_progress', updated_at: daysAgo(13) }),
      issue('assigned', { assignee: 'maya', updated_at: daysAgo(200) }),
      issue('deferred', { status: 'deferred', updated_at: daysAgo(200) }),
      issue('paused', { status: 'in_progress', labels: ['openspec:paused'], updated_at: daysAgo(200) }),
      issue('closed', { status: 'closed', labels: ['openspec:tides'] }),
      issue('gate', { is_system: true, updated_at: daysAgo(200) }),
      issue('step', { run_id: 'run', updated_at: daysAgo(200) }),
      issue('both', { labels: ['openspec:tides', 'openspec:berths'] }),
    )).toEqual([])
  })

  it('does not blame a change when the changes could not be read', () => {
    expect(forgottenIssues([issue('a', { labels: ['openspec:lost'] })], null, NOW)).toEqual([])
  })

  it('asks again only when there is a new reason', () => {
    const stamp = (value: Task) => forgottenIssues([value], changes, NOW)[0].stamp
    expect(stamp(issue('a', { labels: ['openspec:tides'], updated_at: daysAgo(1) }))).toBe(stamp(issue('a', { labels: ['openspec:tides'], updated_at: daysAgo(9) })))
    expect(stamp(issue('w', { updated_at: daysAgo(100) }))).not.toBe(stamp(issue('w', { updated_at: daysAgo(200) })))
  })
})
