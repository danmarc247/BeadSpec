import { describe, expect, it } from 'vitest'
import { countFor, isMet, type Goal, type SampleState } from './sample'

const state = (more: Partial<SampleState> = {}): SampleState => ({
  hash: { view: 'all' }, activeTab: null, issueTab: 'details', sees: () => false, status: () => 'open',
  comments: () => 0, issues: 3, accepted: () => 0, reviewComments: () => 0, ...more,
})
const met = (goal: Goal, now: SampleState, before = state()) => isMet(goal, now, countFor(goal, before))

describe('goals', () => {
  it('compare only the named parts of the address', () => {
    const goal: Goal = { type: 'view', state: { view: 'changes', openspec: { tab: 'specs' } } }
    expect(met(goal, state({ hash: { view: 'changes' } }))).toBe(false)
    expect(met(goal, state({ hash: { view: 'changes', openspec: { tab: 'specs', spec: 'webhooks' } } }))).toBe(true)
    expect(met({ type: 'view', state: { processId: '*' } }, state({ hash: { processId: '' } }))).toBe(false)
  })

  it('need the issue on screen, on the wanted tab and in the wanted view', () => {
    const open = (more: Partial<SampleState>) => state({ activeTab: 'a-1', ...more })
    expect(met({ type: 'open', issue: 'a-1' }, open({}))).toBe(true)
    // The tab stays open below another view.
    expect(met({ type: 'open', issue: 'a-1' }, open({ hash: { view: 'gascity' } }))).toBe(false)
    expect(met({ type: 'open', issue: 'a-1', tab: 'dependencies' }, open({}))).toBe(false)
    expect(met({ type: 'open', issue: 'a-1', view: 'ready' }, open({}))).toBe(false)
    expect(met({ type: 'open', issue: 'a-1', view: 'ready' }, open({ hash: { view: 'ready' } }))).toBe(true)
  })

  it('count what the reader added since the step began', () => {
    const before = state({ comments: () => 2 })
    expect(met({ type: 'comment', id: 'a-1' }, before, before)).toBe(false)
    expect(met({ type: 'comment', id: 'a-1' }, state({ comments: () => 3 }), before)).toBe(true)
    expect(met({ type: 'review-comment', change: 'c' }, state({ reviewComments: () => 1 }))).toBe(true)
    expect(met({ type: 'accepted', change: 'c' }, state())).toBe(false)
    expect(met({ type: 'created' }, state({ issues: 4 }))).toBe(true)
  })
})
