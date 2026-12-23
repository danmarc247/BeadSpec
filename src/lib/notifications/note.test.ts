import { describe, expect, it } from 'vitest'
import type { FinishedItem, FinishedIssues } from './tracker'
import { MAX_NOTE_ITEMS, createNote, detailOf, headlineOf, mergeNotes } from './note'

const BERTHS = { slug: 'add-berth-reservations', title: 'Berth reservations' }
const issue = (n: number, over: Partial<FinishedItem> = {}): FinishedItem =>
  ({ kind: 'issue', id: `harbor-${n}`, title: `Issue ${n}`, how: 'finished', plan: BERTHS, ...over })
const plan = (title: string, how: FinishedItem['how'] = 'finished'): FinishedItem =>
  ({ kind: 'plan', id: title.toLowerCase(), title, how, plan: null })
const note = (items: FinishedItem[], over: Partial<FinishedIssues & { away: boolean }> = {}) =>
  createNote({ id: 'n1', at: 1_000, items, donePlans: [], away: false, ...over })
const issues = (count: number, over: Partial<FinishedItem> = {}) => Array.from({ length: count }, (_, i) => issue(i + 1, over))

describe('one finished thing', () => {
  it('leads with its title and says who closed it when known', () => {
    expect(headlineOf(note([issue(1)]))).toBe('Issue 1')
    expect(detailOf(note([issue(1)]))).toBe('Issue finished in Berth reservations')
    expect(detailOf(note([issue(1, { by: 'harbor/coder-1', plan: null })]))).toBe('Issue finished by harbor/coder-1')
  })

  it('tells a finished plan from a closed one', () => {
    expect(headlineOf(note([plan('Wind warnings')]))).toBe('Wind warnings')
    expect(detailOf(note([plan('Wind warnings')]))).toBe('Plan finished: all tasks are done')
    expect(detailOf(note([plan('Wind warnings', 'closed')]))).toBe('Plan closed')
  })
})

describe('several at once', () => {
  it('names the plan they share', () => {
    expect(headlineOf(note(issues(6)))).toBe('6 issues finished in Berth reservations')
    expect(detailOf(note(issues(6)))).toBe('Issue 1, Issue 2 and 4 more')
    expect(detailOf(note(issues(2)))).toBe('Issue 1 and Issue 2')
  })

  it('says when the plan has no unfinished issue left', () => {
    expect(detailOf(note(issues(6), { donePlans: [BERTHS.slug] }))).toBe('All issues of this plan are finished')
    expect(detailOf(note([issue(1)], { donePlans: [BERTHS.slug] }))).toBe('Last open issue finished in Berth reservations')
  })

  it('names no plan when they belong to different ones', () => {
    expect(headlineOf(note([issue(1), issue(2, { plan: null })]))).toBe('2 issues finished')
  })

  it('combines issues and plans', () => {
    expect(headlineOf(note([...issues(6), plan('Tides')]))).toBe('6 issues and 1 plan finished')
    expect(headlineOf(note([issue(1), plan('Tides', 'closed')]))).toBe('1 issue finished, 1 plan closed')
    expect(headlineOf(note([plan('Tides', 'closed'), plan('Wind', 'closed')]))).toBe('2 plans closed')
    // Plans are the bigger news, so they are named first.
    expect(detailOf(note([...issues(6), plan('Tides')]))).toBe('Tides, Issue 1 and 5 more')
  })

  it('says that it sums up a pause', () => {
    expect(detailOf(note(issues(6), { away: true }))).toBe('While you were away: Issue 1, Issue 2 and 4 more')
  })
})

describe('bounds', () => {
  it('counts everything but keeps only the first items, with short titles', () => {
    const big = note(issues(5_000, { title: 'x'.repeat(5_000) }))
    expect(headlineOf(big)).toBe('5,000 issues finished in Berth reservations')
    expect(big.items).toHaveLength(MAX_NOTE_ITEMS)
    expect(big.items[0].title.length).toBeLessThanOrEqual(200)
    expect(detailOf(note(issues(5_000)))).toBe('Issue 1, Issue 2 and 4,998 more')
  })

  it('keeps the plans when the list is cut', () => {
    expect(note([...issues(100), plan('Tides')]).items[0].title).toBe('Tides')
  })
})

describe('merging news that arrives while the message is still shown', () => {
  it('adds up and stays one unread message', () => {
    const merged = mergeNotes(note(issues(2)), createNote({ id: 'n2', at: 6_000, items: [issue(3)], donePlans: [BERTHS.slug], away: false }))
    expect(merged).toMatchObject({ id: 'n1', at: 6_000, read: false, issues: 3, scope: BERTHS, scopeDone: true })
    expect(headlineOf(merged)).toBe('3 issues finished in Berth reservations')
  })

  it('drops the plan name when the new news is from elsewhere', () => {
    const merged = mergeNotes(note(issues(2)), createNote({ id: 'n2', at: 6_000, items: [issue(3, { plan: null })], donePlans: [], away: true }))
    expect(headlineOf(merged)).toBe('3 issues finished')
    expect(merged.away).toBe(true)
  })
})
