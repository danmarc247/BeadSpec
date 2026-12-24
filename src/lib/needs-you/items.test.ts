import { describe, expect, it } from 'vitest'
import running from '../../components/gas-city/fixtures/running.json'
import type { ChangeSummary, CityNeeds, NeedKind, NeedsYouItem, ReplyItem } from '../../bindings'
import { fromCity, fromIssue, fromMentioned, fromPlans, fromReply, mergeNeeds, parseMentioned } from './items'
import { reasonOf } from './words'

function issue(id: string, kind: NeedKind, more: Partial<NeedsYouItem> = {}): NeedsYouItem {
  return {
    kind, id, title: id, issue_type: 'task', status: 'open', assignee: null, priority: 2, due_at: null, since: '2026-01-01T00:00:00Z',
    holds: 0, text: null, reason: null, circle: [], finished_children: 0, ...more,
  }
}
const reply = (id: string): ReplyItem => ({
  id, title: id, issue_type: 'task', status: 'open', priority: 2, author: 'agent', text: 'Yes', at: '2026-01-01T00:00:00Z', your_text: 'Done?',
})
const plan = (slug: string, done: number, total: number, beads: ChangeSummary['beads'] = { state: 'not_imported' }): ChangeSummary => ({
  info: { name: slug, slug, is_archived: false, has_proposal: true, has_design: true, has_tasks: true, task_files: ['tasks.md'], last_modified: null, specs: [] },
  tasks: { state: 'counted', done, total }, beads,
})

describe('order', () => {
  it('goes by action, then by what waits for it, then by age', () => {
    const items = mergeNeeds([
      fromIssue(issue('finished', 'finished', { holds: 9 })),
      fromIssue(issue('young', 'question', { since: '2026-01-03T00:00:00Z' })),
      fromIssue(issue('old', 'question', { since: '2026-01-02T00:00:00Z' })),
      fromIssue(issue('holding', 'question', { since: '2026-01-04T00:00:00Z', holds: 2 })),
      fromIssue(issue('blocked', 'blocked')),
      fromIssue(issue('decision', 'question', { issue_type: 'decision', holds: 5 })),
      ...fromMentioned([{ issue_id: 'undated', title: 'x', status: 'open' }]),
    ])
    expect(items.map(item => item.issueId)).toEqual(['holding', 'old', 'young', 'decision', 'blocked', 'finished', 'undated'])
  })

  it('lists an issue once, under what comes first', () => {
    const items = mergeNeeds([fromIssue(issue('a', 'quiet')), fromReply(reply('a')), ...fromMentioned([{ issue_id: 'a', title: 'a', status: 'open' }])])
    expect(items.map(item => item.kind)).toEqual(['reply'])
  })

  it('never hides a question behind a reply to it, because only the question can be settled', () => {
    for (const issue_type of ['task', 'decision']) {
      const question = fromIssue(issue('a', 'question', { issue_type, since: '2026-02-01T00:00:00Z' }))
      expect(mergeNeeds([fromReply(reply('a')), question]).map(item => item.kind)).toEqual(['question'])
    }
  })
})

describe('a question', () => {
  it('is a decision when it is one or lists its options', () => {
    expect(fromIssue(issue('a', 'question')).action).toBe('answer')
    expect(fromIssue(issue('a', 'question', { issue_type: 'decision' })).action).toBe('decide')
    expect(fromIssue(issue('a', 'question', { text: 'Options:\n- A\n- B' })).action).toBe('decide')
  })
})

describe('a city', () => {
  const needs = running.get_city_needs as CityNeeds
  it('shows its own project and what belongs to none', () => {
    const { items, elsewhere } = fromCity(needs, 'alpha')
    expect(items.map(item => item.title)).toEqual(['Second', 'Need a decision', 'alpha/worker-1 is not getting started'])
    expect(items[2].issueId).toBe('al-di9')
    expect(elsewhere).toBe(1)
  })
  it('shows everything in the folder of the city, without mixing up issues', () => {
    const { items, elsewhere } = fromCity(needs, null)
    expect(items).toHaveLength(4)
    expect(items.every(item => item.issueId === null)).toBe(true)
    expect(elsewhere).toBe(0)
  })
})

describe('mail that an agent sends again and again', () => {
  const message = (id: string, minute: number) => ({ id, rig: null, from: 'codex', subject: 'BLOCKED', body: id, at: `2026-12-23T07:${minute}:00Z` })
  const items = (mail: CityNeeds['mail']) => fromCity({ ...(running.get_city_needs as CityNeeds), mail, stuck: [] }, null).items
  it('is one item that keeps every text', () => {
    const [item, ...others] = items([message('b', 20), message('c', 30), message('a', 10)])
    expect(others).toEqual([])
    expect(item).toMatchObject({ message: { id: 'c' }, earlier: [{ id: 'b' }, { id: 'a' }] })
    expect(reasonOf(item)).toBe('Message from codex, sent 3 times')
  })
  it('stays the same item, but is new again with the next one', () => {
    const [before] = items([message('a', 10)])
    const [after] = items([message('a', 10), message('b', 20)])
    expect(after.key).toBe(before.key)
    expect(after.stamp).not.toBe(before.stamp)
    expect(reasonOf(before)).toBe('Message from codex')
  })
})

describe('finished work', () => {
  it('lists plans whose tasks and issues are all done', () => {
    const imported = (done: number) => ({ state: 'imported' as const, done, total: 2, epic_id: 'e', upstream: [], downstream: [] })
    const plans = fromPlans([plan('new-berths', 3, 3), plan('half', 1, 3), plan('empty', 0, 0), plan('open-issues', 2, 2, imported(1)), plan('all', 2, 2, imported(2))])
    expect(plans.map(item => item.title)).toEqual(['New berths', 'All'])
    // The epic of the plan is the same work.
    expect(mergeNeeds([...plans, fromIssue(issue('e', 'finished'))])).toHaveLength(2)
  })
  it('knows since when a plan is done', () => {
    const done = plan('new-berths', 3, 3)
    // Whole seconds, the way list_changes returns them.
    done.info.last_modified = '1766480000'
    expect(fromPlans([done])[0].since).toBe('2025-12-23T08:53:20.000Z')
  })
  it('reads what bd says about commits', () => {
    expect(parseMentioned('null')).toEqual([])
    const rows = parseMentioned('[{"issue_id":"a","title":"A","status":"open","latest_commit":"420ca74"},{"issue_id":"b","title":"B","status":"in_progress"},{"odd":1}]')
    expect(fromMentioned(rows).map(item => item.issueId)).toEqual(['a'])
  })
})
